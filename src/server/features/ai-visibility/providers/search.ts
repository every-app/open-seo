import type { BillingCustomerContext } from "@/server/billing/subscription";
import { cloroErrorCode } from "@/server/lib/cloro/client";
import type { PostedAiTrackingTask } from "@/server/lib/dataforseo";
import {
  reportedErrorChargeUsd,
  type ResearchMeter,
  type SearchHold,
} from "@/server/billing/search";
import {
  DataforseoChargedTaskError,
  isUpstreamFailureStatus,
} from "@/server/lib/dataforseo/envelope";
import { asAppError, AppError } from "@/server/lib/errors";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import {
  AI_SEARCH_ATTEMPTS,
  aiEngineUsesModelApi,
  type AiEngine,
} from "@/shared/ai-visibility";
import type { ErrorCode } from "@/shared/error-codes";
import type { ParsedAiAnswer } from "./aiEvidence";
import { cloroLiveAnswers, postCloroAnswers, readCloroAnswer } from "./cloro";
import { dataforseo, modelSearch } from "./dataforseo";

export type AiReservation = SearchHold & {
  /** Absent on reservations checkpointed under delivery-based billing. */
  postedCostUsd?: number;
};
export type SearchProvider = SearchHold["provider"];

// A self-hosted Cloro plan may have only one concurrent slot.
export async function requiresSerialChecks(provider?: SearchProvider) {
  return provider === "cloro" && !(await isHostedServerAuthMode());
}
export interface AiRunMarket {
  provider?: SearchProvider;
  locationCode: number;
  languageCode: string;
}
/**
 * A task as a workflow step returns it. The prompt text stays in the database:
 * with it, a large run would pass the 1 MiB one step can return. Tasks saved by
 * older workflows still carry it.
 */
export type AiTaskRef = { tag: string; prompt?: string; attempts?: number };
type AiTask = AiTaskRef & { prompt: string };
export interface AiTaskBatch<Task extends AiTaskRef = AiTask> {
  engine: AiEngine;
  tasks: Task[];
  /** A retry can spend only from its original batch in this workflow. */
  holdLockId?: string;
}
export type AiLiveTask<Task extends AiTaskRef = AiTask> = Task & {
  engine: AiEngine;
};
export type AiPendingTask = PostedAiTrackingTask &
  AiLiveTask<AiTaskRef> & {
    attempts: number;
    provider?: SearchProvider;
    holdLockId?: string;
    /** Absent on tasks checkpointed under delivery-based billing. */
    confirmedChargesOnly?: true;
  };
interface Failure {
  status: "failed";
  code: ErrorCode;
  kind:
    | "task_failed"
    | "invalid_response"
    | "http"
    | "timeout"
    | "request"
    | "rejected"
    | "missing_receipt";
  retryable: boolean;
  charged?: boolean;
  costUsd?: number;
  providerCode?: string | number;
  httpStatus?: number;
}
export type Answer =
  | Failure
  | { status: "completed"; answer: ParsedAiAnswer; costUsd?: number };
type Poll = Answer | { status: "pending" };
export interface AiSearchProvider {
  live: (
    customer: BillingCustomerContext,
    market: AiRunMarket,
    tasks: AiLiveTask[],
    research: PromptResearchCheck | undefined,
    retryConcurrency: (index: number) => boolean,
  ) => Promise<PromiseSettledResult<Answer>[]>;
  submit: (
    customer: BillingCustomerContext,
    market: AiRunMarket,
    batch: AiTaskBatch & { reservation?: AiReservation },
    onRejected: (
      tag: string,
      upstream: boolean,
      code?: string | number,
      charged?: boolean,
    ) => void,
  ) => Promise<{
    tasks: PostedAiTrackingTask[];
    hold: AiReservation | null;
    postedCostUsd?: number;
  }>;
  poll: (task: AiPendingTask) => Promise<Poll>;
}

const providers: Record<SearchProvider, AiSearchProvider> = {
  dataforseo,
  cloro: {
    live: cloroLiveAnswers,
    submit: postCloroAnswers,
    poll: readCloroAnswer,
  },
};

const waitBeforeRetry = () =>
  new Promise((resolve) => setTimeout(resolve, 3000));

function requestFailure(error: unknown): Failure {
  const appError = asAppError(error);
  const code = appError?.code ?? "INTERNAL_ERROR";
  const details = appError?.details;
  const status = Number(details?.httpStatus ?? details?.providerStatus);
  const httpStatus = status >= 100 && status < 600 ? status : undefined;
  const hasBilling = error instanceof DataforseoChargedTaskError;
  const providerFailure =
    details?.provider === "dataforseo" && isUpstreamFailureStatus(status);
  // A transport timeout, billing failure or missing receipt can hide success.
  // Retry explicit upstream responses only. A 5xx can still cost provider credits.
  const retryable =
    code === "UPSTREAM_UNAVAILABLE" &&
    (hasBilling ||
      providerFailure ||
      ((details?.provider === "cloro" || details?.provider === "dataforseo") &&
        httpStatus !== undefined &&
        httpStatus >= 500));
  let kind: Failure["kind"] = "request";
  if (httpStatus) kind = "http";
  else if (
    appError?.name === "CloroTimeoutError" ||
    appError?.name === "DataForSEOTimeoutError"
  )
    kind = "timeout";
  else if (providerFailure || (hasBilling && retryable)) kind = "task_failed";
  else if (hasBilling || details?.kind === "invalid_response")
    kind = "invalid_response";
  const costUsd = reportedErrorChargeUsd(error);
  return {
    status: "failed",
    code,
    retryable,
    charged: costUsd > 0,
    costUsd: costUsd > 0 ? costUsd : undefined,
    httpStatus,
    kind,
    providerCode: providerFailure ? status : details?.providerCode,
  };
}

interface Attempt {
  runId: string;
  provider: SearchProvider;
  stage: "live" | "model" | "post" | "read" | "late" | "poll";
  attempt: number;
}

// The same attempt count travels with a prompt through submission and polling.
// Never log raw provider messages, task receipts or prompt text.
function retryFailure(
  { runId, provider, stage, attempt }: Attempt,
  task: Pick<AiLiveTask, "tag" | "engine">,
  failure: Failure,
  canRetry = true,
) {
  const retry =
    canRetry &&
    !failure.charged &&
    failure.retryable &&
    attempt < AI_SEARCH_ATTEMPTS;
  const outcome =
    stage === "poll" ? "poll-failed" : retry ? "retry" : "answer-failed";
  const event = `${provider}.ai-visibility.${outcome}`;
  console.warn(event, {
    event,
    runId,
    provider,
    observationId: task.tag,
    engine: task.engine,
    stage,
    attempt,
    code: failure.code,
    kind: failure.kind,
    ...(failure.charged && { charged: true }),
    providerCode:
      provider === "cloro"
        ? cloroErrorCode.safeParse(failure.providerCode).data
        : typeof failure.providerCode === "number" &&
            isUpstreamFailureStatus(failure.providerCode)
          ? failure.providerCode
          : undefined,
    httpStatus: failure.httpStatus,
  });
  return retry;
}

export type LiveBatchInput<Task extends AiTaskRef = AiTask> =
  | AiLiveTask<Task>[]
  | AiTaskBatch<Task>;

export type PromptResearchCheck = ResearchMeter & {
  deadline: number;
  finishCloro: (disconnected: boolean) => void;
};

/** One paid attempt. The workflow checkpoints the remaining prompts before retrying. */
export async function searchLive(
  {
    runId,
    customer,
    market,
    attempt,
    research,
  }: {
    runId: string;
    customer: BillingCustomerContext;
    market: AiRunMarket;
    attempt: number;
    research?: PromptResearchCheck;
  },
  batch: LiveBatchInput,
  save: (task: AiLiveTask, result: Answer) => Promise<void>,
): Promise<LiveBatchInput | undefined> {
  if (attempt > 1) await waitBeforeRetry();
  const model = !Array.isArray(batch);
  const provider = model ? "dataforseo" : (market.provider ?? "dataforseo");
  const context: Attempt = {
    runId,
    provider,
    stage: model ? "model" : "live",
    attempt,
  };
  const retry: AiLiveTask[] = [];
  const tasks = Array.isArray(batch) ? batch : batch.tasks;
  // DataForSEO counts free refusals and workflow retries against one budget.
  const used = tasks.map((task) => (task.attempts ?? 0) + 1);
  const retryConcurrency = (index: number) => {
    if (research || used[index] >= AI_SEARCH_ATTEMPTS) return false;
    used[index]++;
    return true;
  };
  async function finish(task: AiLiveTask, result: Answer, attempts: number) {
    // Cloro handles retries inside the original deadline and credit hold.
    // A new workflow attempt would reset both.
    const canRetry = !research && provider !== "cloro";
    if (
      result.status === "failed" &&
      retryFailure({ ...context, attempt: attempts }, task, result, canRetry)
    )
      retry.push({ ...task, attempts });
    else await save(task, result);
  }
  if (Array.isArray(batch)) {
    let results: PromiseSettledResult<Answer>[];
    try {
      results = await providers[provider].live(
        customer,
        market,
        batch,
        research,
        retryConcurrency,
      );
    } catch (error) {
      results = batch.map(() => ({ status: "rejected", reason: error }));
    }
    for (const [index, settled] of results.entries())
      await finish(
        batch[index],
        settled.status === "fulfilled"
          ? settled.value
          : requestFailure(settled.reason),
        used[index],
      );
    return retry.length ? retry : undefined;
  }
  const { engine } = batch;
  if (!aiEngineUsesModelApi(engine))
    throw new AppError("INTERNAL_ERROR", engine + " has no model API batch");
  const ask = await modelSearch(customer, market.locationCode, engine);
  // Save each model response independently even if a sibling stalls.
  await Promise.all(
    batch.tasks.map(async (task, index) => {
      const result = await ask(task.prompt, () =>
        retryConcurrency(index),
      ).catch(requestFailure);
      await finish({ ...task, engine }, result, used[index]);
    }),
  );
  return retry.length ? { engine, tasks: retry } : undefined;
}

export async function submitSearch(
  runId: string,
  customer: BillingCustomerContext,
  market: AiRunMarket,
  batch: AiTaskBatch,
  reservation?: AiReservation,
) {
  const provider = market.provider ?? "dataforseo";
  if (batch.holdLockId !== reservation?.hold.lockId)
    throw new AppError("INTERNAL_ERROR", "Missing AI retry reservation");
  if (
    reservation &&
    (reservation.provider !== provider ||
      reservation.creditFeature !== "ai_prompt_responses" ||
      batch.tasks.some((task) => !task.attempts))
  )
    throw new AppError("INTERNAL_ERROR", "Invalid AI retry reservation");
  if (batch.tasks.some((task) => task.attempts)) await waitBeforeRetry();
  const failures = new Map<string, Failure>();
  let fallback: Failure = {
    status: "failed",
    kind: "missing_receipt",
    code: "INTERNAL_ERROR",
    retryable: false,
  };
  let posted: PostedAiTrackingTask[] = [];
  let hold: AiReservation | null = null;
  let postedCostUsd = 0;
  try {
    const result = await providers[provider].submit(
      customer,
      market,
      { ...batch, reservation },
      (tag, upstream, providerCode, charged) =>
        failures.set(tag, {
          status: "failed",
          kind: "rejected",
          charged,
          retryable: upstream,
          code: upstream ? "UPSTREAM_UNAVAILABLE" : "INTERNAL_ERROR",
          providerCode,
        }),
    );
    posted = result.tasks;
    hold = result.hold;
    postedCostUsd = result.postedCostUsd ?? 0;
  } catch (error) {
    fallback = requestFailure(error);
    // A new reservation was finalized by its adapter. An existing reservation
    // remains open for the rest of its batch, so record this retry's spend.
    if (reservation && fallback.costUsd) {
      hold = reservation;
      postedCostUsd = fallback.costUsd;
    }
  }
  const holdLockId = reservation?.hold.lockId ?? hold?.hold.lockId;
  const receipts = new Map(posted.map((t) => [t.tag, t]));
  const pending: AiPendingTask[] = [];
  const retry: AiTask[] = [];
  const rejected = new Map<ErrorCode, string[]>();
  const { engine } = batch;
  for (const { tag, prompt, attempts = 0 } of batch.tasks) {
    const receipt = receipts.get(tag);
    const task = { tag, prompt, attempts: attempts + 1 };
    if (receipt) {
      pending.push({
        attempts: task.attempts,
        ...receipt,
        engine,
        provider: market.provider,
        holdLockId,
      });
      continue;
    }
    const failure = failures.get(tag) ?? fallback;
    if (
      retryFailure(
        { runId, provider, stage: "post", attempt: task.attempts },
        { tag, engine },
        failure,
      )
    )
      retry.push(task);
    else
      rejected.set(failure.code, [...(rejected.get(failure.code) ?? []), tag]);
  }
  return {
    pending,
    hold: hold ? { ...hold, tasks: posted, postedCostUsd } : null,
    rejected,
    retry: retry.length ? { engine, tasks: retry, holdLockId } : undefined,
  };
}

/** A failed read keeps its paid receipt. Only a terminal failure can start a new task. */
export async function pollSearch(
  runId: string,
  task: AiPendingTask,
  stage: "read" | "final" | "late" | "cost",
): Promise<Poll | { status: "retry" }> {
  const provider = task.provider ?? "dataforseo";
  const context = { runId, provider, attempt: task.attempts };
  try {
    const result = await providers[provider].poll(task);
    if (
      result.status === "failed" &&
      stage !== "cost" &&
      retryFailure(
        { ...context, stage: stage === "final" ? "read" : stage },
        task,
        result,
        stage === "read",
      )
    )
      return { status: "retry" };
    return result;
  } catch (error) {
    if (stage !== "cost")
      retryFailure(
        { ...context, stage: "poll" },
        task,
        requestFailure(error),
        false,
      );
    return { status: "pending" };
  }
}
