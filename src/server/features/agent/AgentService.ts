import { checkUsageCreditsDepleted } from "@/server/billing/subscription";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import { env, waitUntil } from "cloudflare:workers";
import { pick } from "remeda";
import { AppError, asAppError } from "@/server/lib/errors";
import { captureServerError, captureServerEvent } from "@/server/lib/posthog";
import {
  TurnStatus,
  initialActivity,
  type AgentRating,
  type HistoryOptions,
  type SendInput,
  type Turn,
} from "@/types/schemas/agent";
import { AgentRepository } from "./AgentRepository";
import { ReportRunService } from "@/server/features/reports/services/ReportRunService";
import { ReportTemplateService } from "@/server/features/reports/services/ReportTemplateService";
import {
  reportPrompt,
  type ReportChoice,
  type ReportSkill,
} from "@/types/schemas/reportRuns";
import { requireAgent, type AgentOwner as Owner } from "./access";
import type { AgentContext } from "./runAgent";

const TURN_TIMEOUT_MS = 60 * 60 * 1000;

function record(
  user: Owner,
  event: string,
  properties: Record<string, unknown>,
) {
  return captureServerEvent({
    distinctId: user.userId,
    organizationId: user.organizationId,
    event,
    properties: { project_id: user.projectId, ...properties },
  });
}

async function read(
  user: Owner,
  options: Parameters<typeof AgentRepository.read>[1],
) {
  await requireAgent(user);
  const result = await AgentRepository.read(user, options);
  // Only the reader that claimed the stale checkpoint reports the lost Worker.
  if (result.recovered && result.latest)
    waitUntil(
      record(user, "agent:turn", {
        turn_id: result.latest.id,
        status: TurnStatus.Interrupted,
        recovered: true,
      }),
    );
  return result;
}

async function history(user: Owner, options: HistoryOptions = {}) {
  const { turns, older, newer } = await read(user, options);
  return { turns, older, newer };
}

// Only the Reports entry point can opt into an independent run. The chat
// validator never accepts this field or a client-provided report prompt.
type TurnInput = SendInput &
  (
    | { reportOnly?: false }
    | { reportOnly: true; skill: ReportSkill; choice: ReportChoice }
  );

export async function streamTurn(
  user: AgentContext,
  input: TurnInput,
  request: Request,
) {
  const { parentId, id, text } = input;
  const { latest, turns } = input.reportOnly
    ? { latest: undefined, turns: [] }
    : await read(user, { count: 8 });
  if (
    (latest?.id ?? null) !== parentId ||
    latest?.status === TurnStatus.Running
  )
    throw new AppError("CONFLICT");
  const replyTo = input.replyToId
    ? (turns.find((prior) => prior.id === input.replyToId) ??
      (await AgentRepository.read(user, { ids: [input.replyToId] })).turns[0])
    : undefined;
  if (input.replyToId && !replyTo) throw new AppError("NOT_FOUND");
  // A stale tab can still send. Refuse before saving a turn so the draft
  // is restored. Each generation still takes its own credit hold.
  if (
    (await isHostedServerAuthMode()) &&
    (await checkUsageCreditsDepleted(user)).depleted
  )
    throw new AppError("INSUFFICIENT_CREDITS");
  const startedAt = new Date().toISOString();
  const turn: Turn = {
    id,
    question: text,
    position: latest ? latest.position + 1 : 0,
    startedAt,
    updatedAt: startedAt,
    status: TurnStatus.Running,
    activity: initialActivity(input.skill, replyTo),
    answer: "",
    rating: null,
    error: null,
  };
  const threadId = input.reportOnly
    ? null
    : await AgentRepository.start(user, latest, turn);
  if (input.reportOnly) await ReportRunService.start(user, input.skill, id);
  const persist = () =>
    threadId === null
      ? ReportRunService.checkpoint(turn)
      : AgentRepository.checkpoint(threadId, turn);
  // A terminated Worker may never send its final event or see another visit.
  waitUntil(
    record(user, "agent:turn_started", {
      turn_id: id,
      starter_skill: input.skill,
      report_only: input.reportOnly,
    }),
  );
  const controller = new AbortController();
  async function checkpoint() {
    turn.updatedAt = new Date().toISOString();
    if (!(await persist())) {
      controller.abort();
      throw new Error("Turn stopped");
    }
  }

  let connected = true;
  const body = new ReadableStream<Uint8Array>({
    start(stream) {
      const encoder = new TextEncoder();
      let lastSent = 0;
      let sentLength = 0;
      function update(flush = false) {
        if (
          !connected ||
          (!flush &&
            turn.status === TurnStatus.Running &&
            Date.now() - lastSent < 60)
        )
          return;
        // The Reports page reads status from the workspace, never a transcript.
        if (input.reportOnly) {
          stream.enqueue(encoder.encode("\n"));
          return;
        }
        const answer = turn.answer.slice(sentLength);
        stream.enqueue(
          encoder.encode(JSON.stringify({ ...turn, answer }) + "\n"),
        );
        sentLength = turn.answer.length;
        lastSent = Date.now();
      }
      const started = Date.now();
      const metrics = { model: "", steps: 0, cost: 0 };
      async function work() {
        update();
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const deadline = new Promise<void>((resolve) => {
          timeout = setTimeout(() => {
            controller.abort();
            resolve();
          }, TURN_TIMEOUT_MS);
        });
        const heartbeat = setInterval(() => {
          void checkpoint().catch(() => controller.abort());
        }, 3000);
        try {
          const { runAgent } = await import("./runAgent");
          await Promise.race([
            deadline,
            runAgent({
              user,
              turn,
              skill: input.skill,
              previous: turns.filter((prior) => prior !== replyTo),
              reportChoice: input.reportOnly ? input.choice : undefined,
              replyTo,
              request,
              signal: controller.signal,
              checkpoint,
              update: (flush) => {
                if (!controller.signal.aborted) update(flush);
              },
              metrics,
            }),
          ]);
          controller.signal.throwIfAborted();
          // A text-only answer can explain a failure, but it isn't a report.
          turn.status =
            input.reportOnly && !turn.activity.some((item) => item.report)
              ? TurnStatus.Failed
              : TurnStatus.Complete;
        } catch (error) {
          if (controller.signal.aborted) turn.status = TurnStatus.Interrupted;
          else {
            turn.status = TurnStatus.Failed;
            turn.error = asAppError(error)?.code ?? "INTERNAL_ERROR";
            if (turn.error === "INTERNAL_ERROR") {
              console.error("Agent turn failed", { id, model: metrics.model });
              waitUntil(captureServerError(error, { turnId: id }, user.userId));
            }
          }
        } finally {
          clearTimeout(timeout);
          clearInterval(heartbeat);
        }
        turn.updatedAt = new Date().toISOString();
        if (!(await persist())) {
          turn.status = TurnStatus.Stopped;
        }
        update();
        if (connected) stream.close();
        await record(user, "agent:turn", {
          turn_id: id,
          starter_skill: input.skill,
          report_only: input.reportOnly,
          skills: [
            ...new Set(
              turn.activity.flatMap((a) => a.starter ?? a.loadedSkill ?? []),
            ),
          ],
          disconnected: !connected,
          status: turn.status,
          model: metrics.model,
          steps: metrics.steps,
          duration_ms: Date.now() - started,
          cost_usd: metrics.cost,
          tool_failures: turn.activity.filter((a) => a.failed).length,
          error_code: turn.error,
        });
      }
      // The hosted turn runs in its own Durable Object. Only the reader
      // disconnects. A runtime reset still leaves a checkpoint, never a retry.
      waitUntil(
        work().catch((error) => {
          if (connected) stream.error(new Error("Reply interrupted"));
          return captureServerError(error, { turnId: id }, user.userId);
        }),
      );
    },
    cancel() {
      connected = false;
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-store",
    },
  });
}

async function send(user: AgentContext, input: TurnInput, request: Request) {
  if (!(await isHostedServerAuthMode()))
    return streamTurn(user, input, request);
  // Forward session headers for per-step authorization, never the consumed
  // server function body or the browser's cancellation signal.
  const turn = env.AGENT_TURN.get(env.AGENT_TURN.newUniqueId());
  return turn.start(
    pick(user, [
      "userId",
      "userEmail",
      "emailVerified",
      "organizationId",
      "role",
      "projectId",
      "project",
    ]),
    input,
    new Request(request.url, { headers: request.headers }),
  );
}

export const AgentService = {
  send,
  async generateReport(
    user: AgentContext,
    choice: ReportChoice,
    request: Request,
  ) {
    const { domain } = user.project;
    if (!domain) throw new AppError("VALIDATION_ERROR");
    if ("templateId" in choice && choice.templateId) {
      await ReportTemplateService.getReportTemplate(
        user.projectId,
        choice.templateId,
      );
    }
    return send(
      user,
      {
        projectId: user.projectId,
        parentId: null,
        id: crypto.randomUUID(),
        skill: choice.skill,
        choice,
        text: reportPrompt(choice, domain),
        reportOnly: true,
      },
      request,
    );
  },
  history,
  async rate(user: Owner, id: string, rating: AgentRating | null) {
    await requireAgent(user);
    await AgentRepository.rate(user, id, rating);
    waitUntil(
      record(user, "agent:feedback", {
        turn_id: id,
        rating: rating ?? "cleared",
      }),
    );
  },
  async updates(user: Owner, ids: string[]) {
    return (await read(user, { ids })).turns;
  },
  async suggestQuestion(user: AgentContext, parentId: string | null) {
    await requireAgent(user);
    const { suggestQuestion } = await import("./suggestQuestion");
    const work = suggestQuestion(user, parentId);
    // A quick navigation away should still leave the question cached.
    waitUntil(work.catch(() => undefined));
    return work;
  },
  stop: AgentRepository.stop,
};
