import { asAppError } from "@/server/lib/errors";
import { captureServerError } from "@/server/lib/posthog";

/** What went wrong, for the person or the AI client that asked. */
export async function explain(error: unknown, op: string) {
  const known = asAppError(error);
  if (known) return { message: known.message, status: 409 };
  // Not the message: a failed query's holds its parameters, so the email.
  console.error(`[staff] ${op} failed`);
  await captureServerError(error, { source: "staff_accounts", op });
  return {
    message: "Something failed. Look the account up again before you retry.",
    status: 500,
  };
}
