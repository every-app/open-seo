import { AppError } from "@/server/lib/errors";
import { isErrorCode } from "@/shared/error-codes";
import type { AiRun } from "@/shared/ai-visibility";

export class AiVisibilityError extends AppError {
  constructor(
    public readonly reason: string,
    message: string,
    public readonly runId?: string,
  ) {
    super(
      // The app shows its own copy for a code, and this one says what to do.
      reason === "PROMPT_LIMIT" ? "AI_PROMPT_LIMIT" : "AI_VISIBILITY_ERROR",
      message,
    );
  }
}

/**
 * Our copy for an answer that failed for a reason with no error code. A failed
 * answer stores this copy or an error code, never a provider's message.
 */
export const AI_ANSWER_FAILURES = {
  notArrived:
    "Our data provider hasn't returned this answer yet. We'll show it here if it arrives.",
  // Stored by earlier workflows. Keep late collection working for those rows.
  previousNotArrived:
    "Our data provider hasn't returned this answer yet. You'll only be charged credits if we get it, and the answer will appear here.",
  notCollected:
    "Our data provider hasn't returned some answers yet. You'll only be charged credits for the ones we get.",
  runFailed: "The last check could not collect answers.",
  notStarted: "Collection could not start.",
  stoppedBeforeStart: "Collection stopped before it started.",
  stopped: "Collection stopped before it finished.",
} as const;

const FAILURE_COPY = new Set<string>(Object.values(AI_ANSWER_FAILURES));

const answerCount = (n: number) => (n === 1 ? "1 answer" : `${n} answers`);

/** Classify stored codes before older free-form errors are mapped for display. */
export function aiRunFailureNotice(
  status: AiRun["status"],
  expected: number,
  errors: (string | null)[],
): AiRun["failureNotice"] {
  if (status !== "partial" && status !== "failed") return null;
  const failed = errors.length;
  const all = failed > 0 && failed === expected;
  const provider = errors.filter(
    (error) => error === "UPSTREAM_UNAVAILABLE",
  ).length;
  const delayed = errors.filter(
    (error) =>
      error === AI_ANSWER_FAILURES.notArrived ||
      error === AI_ANSWER_FAILURES.previousNotArrived,
  ).length;
  if (delayed && delayed === failed)
    return {
      title: `${answerCount(delayed)} ${delayed === 1 ? "hasn't" : "haven't"} arrived yet.`,
      detail:
        "We'll show late answers here. Checks can use credits even if no answer arrives.",
    };
  if (all && provider === failed)
    return {
      title: "We couldn't update your AI visibility.",
      detail:
        "Our data provider couldn't return the answers. Please try again later.",
    };
  const title =
    all || !failed
      ? "We couldn't finish your last check."
      : `We couldn't collect ${failed} of ${expected} answers.`;
  const reasons: string[] = [];
  if (provider)
    reasons.push(
      provider === failed
        ? "Our data provider couldn't return all the answers."
        : `Our data provider couldn't return ${answerCount(provider)}.`,
    );
  if (delayed) reasons.push(`${answerCount(delayed)} may still arrive.`);
  if (errors.includes("RATE_LIMITED"))
    reasons.push("We reached a request limit. Please try again later.");
  if (errors.includes("INSUFFICIENT_CREDITS"))
    reasons.push("There weren't enough credits to finish this check.");
  if (!reasons.length && (all || !failed))
    reasons.push("Please try again later.");
  if (!all && failed)
    reasons.push("We exclude missing answers from visibility rates.");
  return { title, detail: reasons.join(" ") };
}

/**
 * The error results show for an answer: an error code the client maps to its
 * own copy, or our failure copy. Older answers stored raw text. Our own
 * failures and the provider's rejections of a request we got wrong ("Invalid
 * 'location'.") read as internal errors. Any other text was a provider outage,
 * such as "Internal Server Error.".
 */
export function publicAiAnswerError(error: string | null): string | null {
  if (
    error === AI_ANSWER_FAILURES.previousNotArrived ||
    error === AI_ANSWER_FAILURES.notCollected
  )
    return AI_ANSWER_FAILURES.notArrived;
  if (error === null || isErrorCode(error) || FAILURE_COPY.has(error))
    return error;
  if (error.startsWith("Collection stopped")) return AI_ANSWER_FAILURES.stopped;
  if (
    error === "DataForSEO did not accept this prompt." ||
    error === "DataForSEO returned an answer we could not read." ||
    error.startsWith("Invalid ")
  )
    return "INTERNAL_ERROR";
  return "UPSTREAM_UNAVAILABLE";
}
