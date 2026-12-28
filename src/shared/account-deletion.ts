import { z } from "zod";

/** Better Auth error code for a sign-in refused because the account is
 *  waiting to be deleted. Google sign-in carries it to /auth-error. */
export const ACCOUNT_DELETION_SCHEDULED_ERROR = "ACCOUNT_DELETION_SCHEDULED";

/** The same refusal when the person can undo it themselves: the pages show
 *  "Keep my account" instead of the support address. */
export const ACCOUNT_DELETION_KEEPABLE_ERROR = "ACCOUNT_DELETION_KEEPABLE";

/** What "Keep my account" answers. `signed_out`: the ten minutes after the
 *  refused sign-in are over, so the person has to sign in again. */
export const keepAccountResultSchema = z.object({
  outcome: z.enum(["kept", "too_late", "signed_out"]),
});

/** Analytics events about deletions use one fixed distinct id: the person's
 *  own PostHog record and events are deleted with the account, which would
 *  take these counts with them. */
export const ACCOUNT_DELETION_ANALYTICS_ID = "account-deletion";

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long a request waits before the account is erased. GDPR allows one
 *  month to act on an erasure request; this leaves room for failed runs. */
export const DELETION_DELAY_MS = 14 * DAY_MS;

/** A deletion date as people read it, e.g. "November 16, 2026". */
export const formatDeletionDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
