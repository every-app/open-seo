import { z } from "zod";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { captureServerError } from "@/server/lib/posthog";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { verifySvixSignature } from "@/server/lib/svix";

export const LOOPS_WEBHOOK_PATH = "/api/loops/webhook";

const GLOBAL_OPT_OUT_EVENTS = new Set([
  "contact.unsubscribed",
  "email.hardBounced",
  "email.spamReported",
]);

const MAILING_LIST_UNSUBSCRIBED_EVENT = "contact.mailingList.unsubscribed";

const loopsWebhookPayloadSchema = z
  .object({
    eventName: z.string(),
    eventTime: z.number().optional(),
    contactIdentity: z
      .object({
        email: z.string().nullable().optional(),
        userId: z.string().nullable().optional(),
      })
      .optional(),
    mailingList: z
      .object({
        id: z.string(),
      })
      .optional(),
  })
  .passthrough();

type LoopsWebhookPayload = z.infer<typeof loopsWebhookPayloadSchema>;

/** Receives Loops webhook events (`contact.unsubscribed`,
 *  `contact.mailingList.unsubscribed`, `email.hardBounced`,
 *  `email.spamReported`) and turns `product_updates_opt_in` off in Postgres
 *  so weekly reports and settings stay in sync with Loops. */
export async function handleLoopsWebhookRequest(request: Request) {
  if (request.method !== "POST") {
    return new Response("Method not allowed", {
      headers: { Allow: "POST" },
      status: 405,
    });
  }

  const webhookSecret = await getOptionalEnvValue("LOOPS_WEBHOOK_SECRET");
  if (!webhookSecret) {
    return json({ error: "Loops webhook not configured" }, 503);
  }

  const rawPayload = await request.text();
  const isVerified = await verifySvixSignature({
    headers: request.headers,
    payload: rawPayload,
    secret: webhookSecret,
  });
  if (!isVerified) {
    return json({ error: "Invalid webhook signature" }, 401);
  }

  let payload: LoopsWebhookPayload;
  try {
    payload = loopsWebhookPayloadSchema.parse(JSON.parse(rawPayload));
  } catch {
    return json({ error: "Invalid webhook payload" }, 400);
  }

  const shouldOptOut = await shouldOptOutFromEvent(payload);
  if (!shouldOptOut) {
    return json({ received: true });
  }

  const userId = payload.contactIdentity?.userId ?? undefined;
  const email = payload.contactIdentity?.email ?? undefined;
  if (!userId && !email) {
    return json({ received: true });
  }

  const changedAt =
    typeof payload.eventTime === "number" && Number.isFinite(payload.eventTime)
      ? new Date(payload.eventTime * 1_000)
      : new Date();

  try {
    await AuthRepository.optOutProductUpdatesByContact({
      userId,
      email,
      changedAt,
    });
  } catch (error) {
    console.error(`Loops ${payload.eventName} webhook failed`, {
      userId,
      error,
      cause: error instanceof Error ? error.cause : undefined,
    });
    await captureServerError(
      error,
      { source: "loops_webhook", event_name: payload.eventName },
      userId,
    );
    return json({ error: "Webhook processing failed" }, 500);
  }

  return json({ received: true });
}

async function shouldOptOutFromEvent(
  payload: LoopsWebhookPayload,
): Promise<boolean> {
  if (GLOBAL_OPT_OUT_EVENTS.has(payload.eventName)) {
    return true;
  }
  if (payload.eventName === MAILING_LIST_UNSUBSCRIBED_EVENT) {
    const productUpdatesListId = await getOptionalEnvValue(
      "LOOPS_PRODUCT_UPDATES_LIST_ID",
    );
    return Boolean(
      productUpdatesListId && payload.mailingList?.id === productUpdatesListId,
    );
  }
  return false;
}

function json(data: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(data), {
    headers: { "Content-Type": "application/json" },
    status,
  });
}
