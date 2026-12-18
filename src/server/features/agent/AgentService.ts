import { waitUntil } from "cloudflare:workers";
import { AppError, asAppError } from "@/server/lib/errors";
import { captureServerError, captureServerEvent } from "@/server/lib/posthog";
import {
  AGENT_TURN_TIMEOUT_MS,
  TurnStatus,
  type SendInput,
  type Turn,
} from "@/types/schemas/agent";
import {
  AgentRepository,
  type Owner,
  type PendingAction,
} from "./AgentRepository";
import type { AgentContext } from "./runAgent";

async function history(owner: Owner, threadId: string) {
  return (await AgentRepository.read(owner, threadId)).turns;
}

async function send(user: AgentContext, input: SendInput, request: Request) {
  const { threadId, parentId, id, message } = input;
  const prior = parentId ? await AgentRepository.read(user, threadId) : null;
  if (
    prior &&
    (prior.latest.id !== parentId || prior.latest.status === TurnStatus.Running)
  ) {
    throw new AppError("CONFLICT");
  }
  const pending = prior?.pending;
  if ("approve" in message && !pending) throw new AppError("CONFLICT");

  const turn: Turn = {
    id,
    question:
      "text" in message
        ? message.text
        : `${message.approve ? "Approved" : "Declined"} — ${pending?.preview.title}`,
    status: TurnStatus.Running,
    activity: [],
    answer: "",
    approval: null,
    error: null,
  };
  await AgentRepository.start(
    user,
    threadId,
    prior ? prior.latest.position + 1 : 0,
    turn,
  );

  const controller = new AbortController();
  async function checkpoint() {
    if (!(await AgentRepository.checkpoint(threadId, turn))) {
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
      function update() {
        if (
          !connected ||
          (turn.status === TurnStatus.Running && Date.now() - lastSent < 60)
        )
          return;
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
        const timeout = setTimeout(
          () => controller.abort(),
          AGENT_TURN_TIMEOUT_MS,
        );
        const heartbeat = setInterval(() => {
          void checkpoint().catch(() => controller.abort());
        }, 3000);
        let action: PendingAction | null = null;
        try {
          if ("approve" in message && !message.approve) {
            turn.answer = "I skipped that action.";
          } else {
            const { runAgent } = await import("./runAgent");
            const approved =
              "approve" in message && message.approve && pending
                ? pending
                : null;

            const proposal = await runAgent({
              user,
              turn,
              previous: prior?.turns ?? [],
              request,
              approved,
              signal: controller.signal,
              checkpoint,
              update,
              metrics,
            });
            action = proposal?.action ?? null;
            turn.approval = proposal?.preview ?? null;
          }
          controller.signal.throwIfAborted();
          turn.status = action ? TurnStatus.Approval : TurnStatus.Complete;
        } catch (error) {
          action = null;
          turn.approval = null;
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
        if (!(await AgentRepository.checkpoint(threadId, turn, action))) {
          turn.status = TurnStatus.Stopped;
          turn.approval = null;
        }
        update();
        if (connected) stream.close();
        await captureServerEvent({
          distinctId: user.userId,
          organizationId: user.organizationId,
          event: "agent:turn",
          properties: {
            project_id: user.projectId,
            turn_id: id,
            status: turn.status,
            model: metrics.model,
            steps: metrics.steps,
            duration_ms: Date.now() - started,
            cost_usd: metrics.cost,
            tool_failures: turn.activity.filter((a) => a.failed).length,
            error_code: turn.error,
          },
        });
      }
      // A disconnected reader can rejoin through history. An evicted Worker
      // leaves a stale checkpoint, never an automatically retried paid task.
      waitUntil(
        work().catch((error) => {
          if (connected) stream.error(new Error("Task interrupted"));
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

export const AgentService = {
  send,
  history,
  list: AgentRepository.list,
  stop: AgentRepository.stop,
};
