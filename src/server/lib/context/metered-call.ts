import { z } from "zod";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import {
  getOrCreateOrganizationCustomer,
  reserveUsageCredits,
  settleUsageCredits,
} from "@/server/billing/subscription";
import { isEveryAppAuthMode } from "@/lib/auth-mode";
import {
  callContext,
  type ContextRequest,
  type ContextResponse,
} from "@/server/lib/context/client";
import { webResearchCredits } from "@/server/lib/context/pricing";
import { isCrawlableUrl } from "@/server/lib/audit/url-policy";
import { normalizeDomainInput } from "@/server/lib/domainUtils";
import {
  inDataforseoSlot,
  settleAfterCalls,
} from "@/server/lib/dataforseo/request-slots";
import { AppError } from "@/server/lib/errors";
import { getContextFetch } from "@/server/lib/provider-access";
import {
  getOptionalEnvValue,
  isHostedServerAuthMode,
} from "@/server/lib/runtime-env";
import { CONTEXT_USD_PER_CREDIT } from "@/shared/audit-rendering";

// The web research tools' calls to Context: metering and the errors users
// see. Users never see Context's name, so its own error copy is not shown.

const errorSchema = z.object({
  error_code: z.string().optional(),
  // A sentence, or the list of rejected fields on INPUT_VALIDATION_ERROR. An
  // unexpected shape must not hide the error code.
  message: z
    .union([
      z.string(),
      z.array(
        z.object({
          message: z.string(),
          path: z.array(z.union([z.string(), z.number()])).optional(),
        }),
      ),
    ])
    .optional()
    .catch(undefined),
});

const MAX_REJECTION_CHARS = 500;

/** Context's validation message as one line, each issue led by its field. */
function rejectionReason(message: z.infer<typeof errorSchema>["message"]) {
  if (!message) return undefined;
  const text =
    typeof message === "string"
      ? message
      : message
          .map((issue) =>
            issue.path?.length
              ? `${issue.path.join(".")}: ${issue.message}`
              : issue.message,
          )
          .join("; ");
  return clip(text, MAX_REJECTION_CHARS).text || undefined;
}

const rateLimitSchema = z.object({
  error_data: z
    .object({
      limit_type: z.string().optional(),
      limit: z.number().optional(),
      retry_after_seconds: z.number().optional(),
    })
    .nullish(),
});

export const WEB_RESEARCH_ERROR = {
  unavailable: "Web tools are temporarily unavailable. Try again later.",
  busy: "Web research is busy right now. Retry in a few seconds.",
  timeout:
    "The request timed out before the results loaded. Retry, or narrow the request.",
  invalidUrl:
    "Pass a public http or https URL, such as https://example.com/page, without a username or password.",
  invalidDomain: "Enter a valid domain like example.com",
  pageNotFound: "The page was not found on that site.",
  domainNotFound: "That domain could not be found.",
  brandNotFound: "No brand profile was found for that domain or name.",
  newsNotFound: "No news was found for that company.",
  searchNotFound: "No results were found.",
  companyNotFound: "No matching companies were found.",
  personNotFound: "No matching person was found.",
  styleguideNotFound: "No styleguide could be extracted for that site.",
  answerNotFound: "No answer could be found for that research task.",
  workEmailRequired:
    "Pass a work email address; personal or disposable email providers aren't supported.",
  siteBlocked: "The site blocked the request or could not be reached.",
  pdfImagesOnly:
    "The page is a PDF made only of images, so there is no text to read.",
  unsupportedContent:
    "That URL is a file type that can't be read. Pass a web page or a PDF.",
  gatewayNotSetUp:
    "Web research isn't set up on your Every App gateway yet. An owner or admin sets it with pnpm everyapp secret set CONTEXT_API_KEY.",
  notSetUp:
    "Web research isn't set up on this deployment. Set CONTEXT_API_KEY in the server environment to turn it on.",
} as const;

async function notSetUpError() {
  const behindGateway = isEveryAppAuthMode(
    await getOptionalEnvValue("AUTH_MODE"),
  );
  return new AppError(
    "UPSTREAM_UNAVAILABLE",
    behindGateway
      ? WEB_RESEARCH_ERROR.gatewayNotSetUp
      : WEB_RESEARCH_ERROR.notSetUp,
  );
}

/**
 * The tool's answer for a Context response that isn't a result. Context's own
 * copy is never shown: it names Context and can link to its upgrade page.
 */
export function contextError(
  response: Pick<ContextResponse, "status" | "json">,
  path: string,
  /** What wasn't found: a page, a domain, a brand. */
  notFound: string,
): AppError {
  const parsed = errorSchema.safeParse(response.json);
  const code = parsed.success ? parsed.data.error_code : undefined;
  if (response.status === 429) {
    const rateLimit = rateLimitSchema.safeParse(response.json);
    const data = rateLimit.success ? rateLimit.data.error_data : undefined;
    console.warn("[context] rate limited", {
      path,
      errorCode: code,
      limitType: data?.limit_type,
      limit: data?.limit,
      retryAfterSeconds: data?.retry_after_seconds,
    });
    return new AppError("RATE_LIMITED", WEB_RESEARCH_ERROR.busy);
  }
  if (
    response.status === 408 ||
    response.status === 504 ||
    code === "TIMEOUT" ||
    code === "REQUEST_TIMEOUT"
  ) {
    return new AppError("UPSTREAM_UNAVAILABLE", WEB_RESEARCH_ERROR.timeout);
  }
  if (code === "WEBSITE_BLOCKED" || code === "WEBSITE_ACCESS_ERROR") {
    return new AppError("VALIDATION_ERROR", WEB_RESEARCH_ERROR.siteBlocked);
  }
  // Context answers a missing page or an unknown brand domain with either.
  if (code === "NOT_FOUND" || code === "WEBSITE_NOT_FOUND") {
    return new AppError("NOT_FOUND", notFound);
  }
  if (code === "FREE_EMAIL_DETECTED" || code === "DISPOSABLE_EMAIL_DETECTED") {
    return new AppError(
      "VALIDATION_ERROR",
      WEB_RESEARCH_ERROR.workEmailRequired,
    );
  }
  // Per-page failures inside a 200 from /web/scrape.
  if (code === "PDF_IMAGES_ONLY") {
    return new AppError("VALIDATION_ERROR", WEB_RESEARCH_ERROR.pdfImagesOnly);
  }
  if (code === "UNSUPPORTED_CONTENT") {
    return new AppError(
      "VALIDATION_ERROR",
      WEB_RESEARCH_ERROR.unsupportedContent,
    );
  }
  const reason = rejectionReason(parsed.data?.message);
  if (code === "INPUT_VALIDATION_ERROR" && reason) {
    return new AppError(
      "VALIDATION_ERROR",
      `The request was rejected: ${reason}`,
    );
  }
  // Our account's balance (402), key (401/403) or an outage: nothing the
  // caller can fix, so the operator gets the log line and the caller neutral
  // copy.
  console.error("[context] request failed", {
    path,
    status: response.status,
    errorCode: code,
  });
  return new AppError("UPSTREAM_UNAVAILABLE", WEB_RESEARCH_ERROR.unavailable);
}

function transportError(error: unknown, path: string): AppError {
  if (error instanceof DOMException && error.name === "TimeoutError") {
    return new AppError("UPSTREAM_UNAVAILABLE", WEB_RESEARCH_ERROR.timeout);
  }
  console.error("[context] request failed", {
    path,
    error: error instanceof Error ? error.name : "unknown",
  });
  return new AppError("UPSTREAM_UNAVAILABLE", WEB_RESEARCH_ERROR.unavailable);
}

/**
 * A web research call, metered on hosted deployments: holds the estimate,
 * calls Context, and settles on the credits Context reports, whether the
 * call succeeded or not. Self-hosted and Every App deployments pay Context
 * directly and are not metered. Resolves with the response JSON.
 */
export async function meteredContextCall(
  customer: BillingCustomerContext,
  request: ContextRequest,
  estimatedContextCredits: number,
  notFound: string,
): Promise<unknown> {
  const contextFetch = await getContextFetch();
  if (!contextFetch) throw await notSetUpError();

  let billedCredits = 0;
  const call = () =>
    inDataforseoSlot(async () => {
      let response: ContextResponse;
      try {
        response = await callContext(contextFetch, {
          ...request,
          body: request.body && {
            ...request.body,
            tags: [customer.organizationId],
          },
          query: request.query && {
            ...request.query,
            tags: customer.organizationId,
          },
        });
      } catch (error) {
        throw transportError(error, request.path);
      }
      // A success that omits its usage is charged the estimate, never more.
      billedCredits =
        response.credits ?? (response.ok ? estimatedContextCredits : 0);
      if (!response.ok) throw contextError(response, request.path, notFound);
      return response.json;
    });

  if (!(await isHostedServerAuthMode())) return call();

  const billingCustomer = await getOrCreateOrganizationCustomer(customer);
  const { holds } = await reserveUsageCredits({
    customer,
    customerId: billingCustomer.id,
    callCredits: [webResearchCredits(estimatedContextCredits)],
    creditFeature: "web_research",
  });
  return settleAfterCalls(call(), async () => {
    await Promise.all(
      holds.map((hold) =>
        settleUsageCredits({
          customer,
          hold,
          creditFeature: "web_research",
          costs:
            billedCredits > 0
              ? [
                  {
                    costUsd: billedCredits * CONTEXT_USD_PER_CREDIT,
                    path: ["context", ...request.path.split("/").slice(1)],
                  },
                ]
              : [],
        }),
      ),
    );
  });
}

/** Text clipped to `max` characters, with whether anything was cut. */
export function clip(text: string, max: number) {
  const trimmed = text.trim();
  return trimmed.length <= max
    ? { text: trimmed, truncated: false }
    : { text: `${trimmed.slice(0, max).trimEnd()}…`, truncated: true };
}

/**
 * The URL Context will fetch on our account. Context does the fetching, but
 * our key must not send it to private, loopback or metadata addresses.
 */
export function publicUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new AppError("VALIDATION_ERROR", WEB_RESEARCH_ERROR.invalidUrl);
  }
  if (!isCrawlableUrl(url.href) || url.username || url.password) {
    throw new AppError("VALIDATION_ERROR", WEB_RESEARCH_ERROR.invalidUrl);
  }
  return url.href;
}

export function publicDomain(input: string): string {
  const host = normalizeDomainInput(input, true);
  if (!isCrawlableUrl(`https://${host}/`)) {
    throw new AppError("VALIDATION_ERROR", WEB_RESEARCH_ERROR.invalidDomain);
  }
  return host;
}

export function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/**
 * Validates a Context response without leaking raw ZodError details to agents
 * or dropping schema failure paths from server logs.
 */
export function parseContextResponse<T extends z.ZodType>(
  path: string,
  schema: T,
  json: unknown,
): z.infer<T> {
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    console.error("[context] invalid response shape", {
      path,
      truncated: json === undefined,
      issues: parsed.error.issues.slice(0, 5).map((issue) => ({
        path: issue.path.join("."),
        code: issue.code,
      })),
    });
    throw new AppError("INTERNAL_ERROR", WEB_RESEARCH_ERROR.unavailable);
  }
  return parsed.data;
}

// Context's own deadline sits under ours, so it answers 408 (uncharged)
// instead of finishing a billed request after we stopped listening.
export function deadline(ms: number) {
  return {
    timeoutMs: ms + 5_000,
    timeoutOpts: { milliseconds: ms, behavior: "fail" },
  };
}
