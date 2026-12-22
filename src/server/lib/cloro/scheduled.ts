import { z } from "zod";
import { submitCloroBatch, type BatchResult } from "./batch";
import { cloroErrorCode, getCloroTask, type CloroMonitor } from "./client";
import { CLORO_POLL_SECONDS, CLORO_QUEUE_HOURS } from "./queueLimits";

// Ten retries can each follow a 60s POST timeout and a 60s queue delay.
// Allow another ten minutes for scheduling and KV latency.
const RECOVERY_MS = 30 * 60_000;
const DELIVERY_MINUTES = 10;
const RECEIPT_PREFIX = "cloro-queued:";
// A prompt may contain 2,000 characters, up to six bytes each when JSON-escaped.
// Leave room for task settings inside the 256 KiB sendBatch limit.
const MESSAGES_PER_SEND = 16;
const receiptSchema = z.union([
  z.object({ taskId: z.string().min(1) }),
  z.object({ taskId: z.null(), code: cloroErrorCode.optional() }),
]);
type Receipt = z.infer<typeof receiptSchema>;

const jobSchema = z.object({
  key: z.string().regex(/^cloro-queued:\d{13}:[\da-f-]{36}$/),
  monitor: z.enum(["google", "chatgpt", "gemini", "aimode"]),
  payload: z.record(z.string(), z.unknown()),
});
export type CloroJob = z.infer<typeof jobSchema>;

function expired(key: string, graceMs = 0) {
  return Date.now() >= Number(key.split(":")[1]) + graceMs;
}

// Queue messages share the workflow's original credit hold and rounding.
// Only hosted production binds the queue. Other installations submit directly.
export async function enqueueCloro(
  monitor: CloroMonitor,
  payloads: object[],
): Promise<BatchResult[] | null> {
  const { env } = await import("cloudflare:workers");
  const queue = env.SCHEDULED_CLORO;
  if (!queue) return null;
  const deadline = Date.now() + CLORO_QUEUE_HOURS * 3_600_000;
  const messages = payloads.map((payload) => ({
    body: {
      key: `${RECEIPT_PREFIX}${deadline}:${crypto.randomUUID()}`,
      monitor,
      payload: { ...payload },
    },
  }));
  for (let i = 0; i < messages.length; i += MESSAGES_PER_SEND) {
    const slice = messages.slice(i, i + MESSAGES_PER_SEND);
    try {
      // A retry must use the same Cloro idempotency keys.
      await queue.sendBatch(slice).catch(() => queue.sendBatch(slice));
    } catch {
      // An interrupted send can still deliver. Keep polling those keys and
      // preserve the hold for any messages accepted in earlier slices.
      console.error("cloro.scheduled.send-uncertain");
    }
  }
  return messages.map(({ body }, index) => ({
    success: true,
    index,
    task: { id: body.key },
  }));
}

// Only the mapping expires in KV. Cloro keeps the result and final charge.
export async function resolveCloroReceipt(
  key: string,
): Promise<Receipt | null> {
  if (!isQueuedCloroTask(key)) return { taskId: key };
  const { env } = await import("cloudflare:workers");
  const value = await env.KV.get(key, "json");
  if (value !== null) return receiptSchema.parse(value);
  // Allow a POST in progress at the cutoff and propagation of its receipt.
  if (expired(key, RECOVERY_MS + 2 * 60_000)) {
    console.error("cloro.scheduled.receipt-missing");
    return { taskId: null };
  }
  return null;
}

export function isQueuedCloroTask(key: string) {
  return key.startsWith(RECEIPT_PREFIX);
}

async function submitJob({
  key,
  monitor,
  payload,
}: CloroJob): Promise<Receipt> {
  const [entry] = await submitCloroBatch(monitor, [payload], {
    idempotencyKey: key,
    deliverWithinMinutes: DELIVERY_MINUTES,
  });
  if (!entry || entry.index !== 0) throw new Error("Missing Cloro batch entry");
  if (entry.success) return { taskId: entry.task.id };
  // A previous delivery may have bought the search and lost the response.
  if (entry.error?.code === "RESOURCE_ALREADY_EXISTS") {
    const taskId = entry.error.details?.taskId;
    if (!taskId) throw new Error("Missing duplicate Cloro task ID");
    return { taskId };
  }
  return {
    taskId: null,
    code: cloroErrorCode.safeParse(entry.error?.code).data,
  };
}

const statusSchema = z.object({
  task: z.object({
    status: z.enum(["QUEUED", "PROCESSING", "COMPLETED", "FAILED"]),
  }),
});

export async function consumeScheduledCloro(
  { body, attempts }: Pick<Message, "body" | "attempts">,
  kv: KVNamespace,
) {
  const job = jobSchema.parse(body);
  const saved = await kv.get(job.key, "json");
  // Queues persists the delivery count before invoking us. A redelivery
  // may need to recover an accepted POST across the admission cutoff.
  if (saved === null && expired(job.key, attempts > 1 ? RECOVERY_MS : 0)) {
    console.warn("cloro.scheduled.expired");
    return;
  }
  const receipt =
    saved === null ? await submitJob(job) : receiptSchema.parse(saved);
  if (saved === null)
    await kv.put(job.key, JSON.stringify(receipt), {
      expirationTtl: 25 * 3600,
    });
  if (!receipt.taskId) return;

  // Acknowledging at POST would immediately free the consumer while Cloro
  // still occupies a slot. Hold it through processing, even on a failed GET.
  // Leave room for network time inside the 15-minute consumer limit.
  const end = Date.now() + DELIVERY_MINUTES * 60_000;
  while (Date.now() < end) {
    await new Promise((resolve) =>
      setTimeout(resolve, CLORO_POLL_SECONDS * 1000),
    );
    try {
      const { json } = await getCloroTask(receipt.taskId);
      const { task } = statusSchema.parse(json);
      if (task.status === "COMPLETED" || task.status === "FAILED") return;
    } catch {
      console.warn("cloro.scheduled.status-unavailable");
    }
  }
  throw new Error("Scheduled Cloro task still pending");
}
