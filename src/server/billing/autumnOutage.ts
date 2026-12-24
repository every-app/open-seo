// A request that did not get an answer: a charge may still have gone through
// on Autumn's side. The SDK answers a fetch that failed or timed out with its
// own 555 and throws it as an API error; the class names are what it throws
// when that is turned off. Matched by class name, as the SDK does not set
// `name` on them.
const NO_ANSWER_ERROR_NAMES = new Set([
  "RequestTimeoutError",
  "ConnectionError",
  "RequestAbortedError",
  "UnexpectedClientError",
]);
export const isNoAnswerError = (error: unknown): error is Error =>
  error instanceof Error &&
  (NO_ANSWER_ERROR_NAMES.has(error.name) ||
    NO_ANSWER_ERROR_NAMES.has(error.constructor.name) ||
    ("statusCode" in error && error.statusCode === 555));

// Autumn has gone down for one to three minutes at a time, answering with
// 503s, timeouts, and the SDK's own 555 for a request that got no answer.
// Calls that must not fail on such an outage keep calling for this long.
// Paid Workflow steps allow 5 minutes, room for a hold and a settle that each
// wait this long around their provider call.
const OUTAGE_RETRY_WINDOW_MS = 90_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const isOutageError = (error: unknown) =>
  isNoAnswerError(error) ||
  (error instanceof Error &&
    "statusCode" in error &&
    typeof error.statusCode === "number" &&
    error.statusCode >= 500);

/**
 * Calls Autumn again, backing off, while it gives no answer: `call` throws a
 * 5xx or network error, or returns a result `noAnswer` flags (the SDK fails
 * `check` open instead of throwing). The last call starts at
 * OUTAGE_RETRY_WINDOW_MS; it returns or throws what that call did.
 */
export async function untilAutumnAnswers<T>(
  call: () => Promise<T>,
  noAnswer: (result: T) => boolean = () => false,
): Promise<T> {
  const giveUpAt = Date.now() + OUTAGE_RETRY_WINDOW_MS;
  for (let wait = 1_000; ; wait = Math.min(wait * 2, 15_000)) {
    try {
      const result = await call();
      if (!noAnswer(result) || Date.now() >= giveUpAt) return result;
    } catch (error) {
      if (!isOutageError(error) || Date.now() >= giveUpAt) throw error;
    }
    await sleep(Math.min(wait, giveUpAt - Date.now()));
  }
}
