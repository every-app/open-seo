import { isGuestEmail } from "@/shared/guest-account";

const LOOPS_CONTACT_UPDATE_URL = "https://app.loops.so/api/v1/contacts/update";
const LOOPS_EVENT_SEND_URL = "https://app.loops.so/api/v1/events/send";
const MAX_RATE_LIMIT_RETRIES = 3;
const MAX_RETRY_DELAY_MS = 10_000;

type LoopsContactProperty =
  | string
  | number
  | boolean
  | null
  | undefined
  | Record<string, boolean>;

type LoopsContactUpdatePayload = {
  email?: string;
  userId?: string;
  firstName?: string;
  lastName?: string;
  source?: string;
  subscribed?: boolean;
  userGroup?: string;
  mailingLists?: Record<string, boolean>;
} & Record<string, LoopsContactProperty>;

export async function updateLoopsContact({
  apiKey,
  payload,
  logContext,
}: {
  apiKey: string;
  payload: LoopsContactUpdatePayload;
  logContext?: Record<string, unknown>;
}) {
  await loopsRequest({
    apiKey,
    method: "PUT",
    url: LOOPS_CONTACT_UPDATE_URL,
    payload,
    label: "update Loops contact",
    logContext,
  });
}

type LoopsEventPayload = {
  email: string;
  userId: string;
  eventName: string;
  eventProperties?: Record<string, string | number | boolean>;
};

/** Sends a Loops event, which triggers any workflow listening for it. Loops
 *  honours the idempotency key for 24 hours and answers a replay with 409,
 *  which is a success here: the email was already queued. Returns whether
 *  this call was such a replay and the team's remaining rate-limit headroom. */
export async function sendLoopsEvent({
  apiKey,
  payload,
  idempotencyKey,
  retryRateLimit = false,
  logContext,
}: {
  apiKey: string;
  payload: LoopsEventPayload;
  idempotencyKey: string;
  /** Back off and retry HTTP 429 for background batch senders. */
  retryRateLimit?: boolean;
  logContext?: Record<string, unknown>;
}): Promise<{ duplicate: boolean; rateLimitRemaining?: number | null }> {
  const { status, rateLimitRemaining } = await loopsRequest({
    apiKey,
    method: "POST",
    url: LOOPS_EVENT_SEND_URL,
    payload,
    headers: { "Idempotency-Key": idempotencyKey },
    okStatuses: [409],
    retryRateLimit,
    label: "send Loops event",
    logContext: { ...logContext, eventName: payload.eventName },
  });
  return { duplicate: status === 409, rateLimitRemaining };
}

async function loopsRequest({
  apiKey,
  method,
  url,
  payload,
  headers,
  okStatuses = [],
  retryRateLimit = false,
  label,
  logContext,
}: {
  apiKey: string;
  method: "PUT" | "POST";
  url: string;
  payload: { email?: string; userId?: string };
  headers?: Record<string, string>;
  okStatuses?: number[];
  retryRateLimit?: boolean;
  label: string;
  logContext?: Record<string, unknown>;
}): Promise<{ status: number; rateLimitRemaining: number | null }> {
  // A guest account's placeholder address can't receive mail, and a Loops
  // contact for it would only skew audiences. It gets a real address when the
  // guest is claimed.
  if (isGuestEmail(payload.email)) {
    return { status: 200, rateLimitRemaining: null };
  }

  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        ...headers,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });

    if (response.ok || okStatuses.includes(response.status)) {
      return {
        status: response.status,
        rateLimitRemaining: parseRateLimitRemaining(response.headers),
      };
    }

    if (
      retryRateLimit &&
      response.status === 429 &&
      attempt < MAX_RATE_LIMIT_RETRIES
    ) {
      await delay(retryDelayMs(response.headers, attempt));
      continue;
    }

    const errorPayload = await response.json().catch(() => null);
    console.warn(`Loops error (${label}):`, {
      status: response.status,
      email: payload.email,
      userId: payload.userId,
      ...logContext,
      errorPayload,
    });

    throw new Error(`Failed to ${label} (${response.status})`);
  }
}

function parseRateLimitRemaining(headers: Headers): number | null {
  const raw = headers.get("x-ratelimit-remaining");
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function retryDelayMs(headers: Headers, attempt: number): number {
  const retryAfter = Number(headers.get("retry-after"));
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    return Math.min(retryAfter * 1_000, MAX_RETRY_DELAY_MS);
  }
  return Math.min(1_000 * 2 ** attempt, MAX_RETRY_DELAY_MS);
}

function delay(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export function getContactNameParts(name: string | null | undefined) {
  const trimmedName = name?.trim();

  if (!trimmedName) {
    return {};
  }

  const [firstName, ...lastNameParts] = trimmedName.split(/\s+/);
  const lastName = lastNameParts.join(" ");

  return {
    firstName,
    ...(lastName ? { lastName } : {}),
  };
}
