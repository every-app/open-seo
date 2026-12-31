import { env } from "cloudflare:workers";
import {
  getContactNameParts,
  sendLoopsEvent,
  updateLoopsContact,
} from "@/server/email/loops-client";
import type { WeeklyReportEventProperties } from "@/server/features/weekly-report/weeklyReportContent";

function getOptionalEnv(name: string) {
  const value: unknown = Reflect.get(env, name);
  const trimmed = typeof value === "string" ? value.trim() : "";

  return trimmed || null;
}

export async function upsertHostedSignupContact({
  userId,
  email,
  name,
  productUpdates,
}: {
  userId: string;
  email: string;
  name?: string | null;
  productUpdates: boolean;
}) {
  const apiKey = getOptionalEnv("LOOPS_API_KEY");

  if (!apiKey) {
    console.warn(
      "Skipping Loops signup contact sync: LOOPS_API_KEY is not set",
    );
    return;
  }

  const listId = getOptionalEnv("LOOPS_PRODUCT_UPDATES_LIST_ID");
  if (!listId) {
    console.warn(
      "Skipping the Loops product updates list at signup: LOOPS_PRODUCT_UPDATES_LIST_ID is not set",
    );
  }

  await updateLoopsContact({
    apiKey,
    payload: {
      email,
      userId,
      source: "openseo-signup",
      userGroup: "app-user",
      ...getContactNameParts(name),
      // Only ever adds: someone who joined the list through the website's
      // newsletter form stays on it until they turn updates off in the app.
      ...(listId && productUpdates ? { mailingLists: { [listId]: true } } : {}),
    },
    logContext: { action: "signup-contact-sync" },
  });
}

/** Adds the contact to the product updates list or removes it. Turning
 *  updates off leaves `subscribed` alone, because lifecycle emails depend on
 *  it; turning them on also resubscribes a contact who once unsubscribed from
 *  everything, since Loops won't email list members who are unsubscribed. */
export async function updateProductUpdatesSubscription({
  userId,
  email,
  optIn,
}: {
  userId: string;
  email: string;
  optIn: boolean;
}) {
  const apiKey = getOptionalEnv("LOOPS_API_KEY");
  const listId = getOptionalEnv("LOOPS_PRODUCT_UPDATES_LIST_ID");

  if (!apiKey || !listId) {
    console.warn(
      "Skipping Loops product updates sync: LOOPS_API_KEY or LOOPS_PRODUCT_UPDATES_LIST_ID is not set",
    );
    return;
  }

  await updateLoopsContact({
    apiKey,
    payload: {
      email,
      userId,
      mailingLists: { [listId]: optIn },
      ...(optIn ? { subscribed: true } : {}),
    },
    logContext: { action: "product-updates-sync" },
  });
}

/** The weekly Search Console report's Loops workflow settings, or null until
 *  both are set: the cron sends nothing before the Loops workflow is started. */
export function getWeeklyReportEventConfig() {
  const apiKey = getOptionalEnv("LOOPS_API_KEY");
  const eventName = getOptionalEnv("LOOPS_WEEKLY_REPORT_EVENT_NAME");
  return apiKey && eventName ? { apiKey, eventName } : null;
}

export async function sendWeeklyReportEvent(input: {
  config: { apiKey: string; eventName: string };
  userId: string;
  email: string;
  idempotencyKey: string;
  eventProperties: WeeklyReportEventProperties;
}) {
  return sendLoopsEvent({
    apiKey: input.config.apiKey,
    idempotencyKey: input.idempotencyKey,
    retryRateLimit: true,
    payload: {
      email: input.email,
      userId: input.userId,
      eventName: input.config.eventName,
      eventProperties: input.eventProperties,
    },
    logContext: { action: "weekly-report" },
  });
}
