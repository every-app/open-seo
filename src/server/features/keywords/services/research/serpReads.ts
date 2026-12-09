import { z } from "zod";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import {
  createDataforseoClient,
  fetchSerpTaskResult,
  type SerpLiveItem,
  type SerpTaskQuery,
} from "@/server/lib/dataforseo";
import { serpSnapshotItemSchema } from "@/server/lib/dataforseo/serp";
import { AppError } from "@/server/lib/errors";
import { getCachedStrict, setCached } from "@/server/lib/r2-cache";

// Polling stops 40 s into the call so it answers inside the 60 s many MCP
// clients wait. A search usually finishes within about 20 s.
const READ_COLLECT_MS = 40_000;
const READ_POLL_INTERVAL_MS = 3000;
// Lets a call that starts late, after a slow post, still collect what's ready.
const READ_POLL_MIN_MS = 1000;
// The posted task id is the receipt: the same query again within this window
// collects that search instead of buying it twice, so a caller that lost the
// response, or got "processing", can simply call again. Once the search has
// finished, the receipt holds its results, so a repeat is answered from the
// cache without asking DataForSEO again: repeats cost the caller nothing, and
// must not cost the shared DataForSEO account requests either.
const READ_RECEIPT_TTL_SECONDS = 12 * 60 * 60;
const readReceiptSchema = z.union([
  z.object({ taskId: z.string() }),
  z.object({ items: z.array(serpSnapshotItemSchema) }),
]);

type SerpReadOutcome =
  | { status: "completed"; items: SerpLiveItem[] }
  /** The search isn't back yet; the same query again collects it at no charge. */
  | { status: "processing" }
  | { status: "failed"; error: unknown };

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Polls a search until it finishes or the deadline passes, or just once. */
async function pollSearch(taskId: string, deadline: number, once: boolean) {
  for (;;) {
    // A failed poll says nothing about the search, which is already paid for.
    const outcome = await fetchSerpTaskResult(
      taskId,
      AbortSignal.timeout(Math.max(deadline - Date.now(), READ_POLL_MIN_MS)),
    ).catch((error: unknown) => {
      console.warn(`serp-reads.poll failed for ${taskId}:`, error);
      return { status: "pending" as const };
    });
    if (
      once ||
      outcome.status !== "pending" ||
      Date.now() + READ_POLL_INTERVAL_MS > deadline
    ) {
      return outcome;
    }
    await wait(READ_POLL_INTERVAL_MS);
  }
}

async function collectSearch(
  taskId: string,
  receiptKey: string,
  deadline: number,
  once: boolean,
): Promise<SerpReadOutcome> {
  const outcome = await pollSearch(taskId, deadline, once);
  if (outcome.status === "pending") return { status: "processing" };
  if (outcome.status === "completed" && outcome.items.length > 0) {
    await setCached(
      receiptKey,
      { items: outcome.items },
      READ_RECEIPT_TTL_SECONDS,
    ).catch((error) => {
      console.error("serp-reads.result-write failed:", error);
    });
    return outcome;
  }

  // Forget the receipt so a retry posts a fresh search instead of replaying
  // this for the rest of the window: DataForSEO also reports "no results"
  // transiently.
  await setCached(receiptKey, null, 0).catch((error) => {
    console.error("serp-reads.receipt-reset failed:", error);
  });
  if (outcome.status === "failed") {
    return {
      status: "failed",
      error: new AppError(
        "UPSTREAM_UNAVAILABLE",
        `This search failed at DataForSEO: ${outcome.message}`,
      ),
    };
  }
  return outcome;
}

/**
 * Searches each query once; DataForSEO repairs a poisoned page before it
 * answers. A search that isn't back by the deadline answers "processing", and
 * the same query again collects it at no charge. A finalUrls search takes
 * minutes, so only a repeat collects it. Resolves per query, in order.
 */
export async function readSerps(
  billing: BillingCustomerContext,
  requests: Array<{ query: SerpTaskQuery; receiptKey: string }>,
): Promise<SerpReadOutcome[]> {
  const deadline = Date.now() + READ_COLLECT_MS;
  const receipts = await Promise.all(
    requests.map(async ({ receiptKey }) => {
      const receipt = readReceiptSchema.safeParse(
        await getCachedStrict(receiptKey),
      );
      return receipt.success ? receipt.data : null;
    }),
  );

  const toPost = requests.filter((_, index) => receipts[index] === null);
  // A batch that can't hold any credits rejects as a whole; report it on each
  // query being posted, so queries already paid for still return.
  const posted =
    toPost.length > 0
      ? await createDataforseoClient(billing)
          .serp.taskPostBatch(toPost.map(({ query }) => query))
          .catch((reason: unknown) =>
            toPost.map(() => ({ status: "rejected" as const, reason })),
          )
      : [];

  return Promise.all(
    requests.map(async (request, index): Promise<SerpReadOutcome> => {
      const receipt = receipts[index];
      if (receipt && "items" in receipt) {
        return { status: "completed", items: receipt.items };
      }
      // A repeat checks once: repeats are free, so a caller looping on them
      // must not turn each one into a run of polls against the shared
      // DataForSEO account.
      if (receipt) {
        return collectSearch(
          receipt.taskId,
          request.receiptKey,
          deadline,
          true,
        );
      }
      const outcome = posted[toPost.indexOf(request)];
      if (outcome.status === "rejected") {
        return { status: "failed", error: outcome.reason };
      }
      // The search is already paid for, so a failed receipt write must not
      // fail this call; it only means a repeat would buy it again.
      await setCached(
        request.receiptKey,
        { taskId: outcome.value },
        READ_RECEIPT_TTL_SECONDS,
      ).catch((error) => {
        console.error("serp-reads.receipt-write failed:", error);
      });
      if (request.query.finalUrls) return { status: "processing" };
      return collectSearch(outcome.value, request.receiptKey, deadline, false);
    }),
  );
}
