import { waitUntil } from "cloudflare:workers";
import type {
  CallToolResult,
  StandardSchemaV1,
  StandardSchemaWithJSON,
} from "@modelcontextprotocol/server";
import type { z } from "zod";
import { AppError, asAppError, describeError } from "@/server/lib/errors";
import { recordExternalMcpToolCall } from "@/server/features/activation/mcpActivation";
import { captureServerError, captureServerEvent } from "@/server/lib/posthog";
import { shouldCaptureAppErrorCode } from "@/shared/error-codes";
import {
  createMcpToolContext,
  type McpProps,
  type ToolContext,
} from "@/server/mcp/context";
import { incrementSelfHostMcpToolCallCount } from "@/server/lib/self-host-telemetry";
import { toolErrorMessage } from "@/server/mcp/tool-error-message";
import {
  buildGuestSignUpUrl,
  buildPlansUrl,
  GUEST_SIGN_UP_NOTE,
  PlansLinkSource,
} from "@/server/mcp/urls";
import { BILLING_ROUTE } from "@/shared/billing";

type ToolHandler<TArgs> = (
  args: TArgs,
  context: ToolContext,
) => CallToolResult | Promise<CallToolResult>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function formatValidationIssues(error: z.ZodError) {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
    .join("; ")
    .slice(0, 500);
}

/**
 * Usage analytics for every MCP tool invocation. `clientId` distinguishes
 * external MCP clients (OAuth) from the in-app agent (first-party auth, null
 * clientId); self-hosted installs never report because captureServerEvent is
 * gated to hosted mode.
 */
function captureMcpToolCall(
  toolName: string,
  context: ToolContext,
  outcome: {
    success: boolean;
    errorCode?: string;
    durationMs?: number;
    projectId?: string;
    rowCount?: number;
    quotaRemaining?: number;
    invalidFields?: string[];
  },
) {
  waitUntil(incrementSelfHostMcpToolCallCount());

  const auth = context.auth;
  waitUntil(
    captureServerEvent({
      distinctId: auth.userId,
      event: "mcp:tool_call",
      organizationId: auth.organizationId,
      properties: {
        tool: toolName,
        success: outcome.success,
        error_code: outcome.errorCode,
        client_id: auth.clientId,
        source: auth.clientId ? "mcp_client" : "in_app_agent",
        turn_id: context.turnId,
        duration_ms: outcome.durationMs,
        project_id: outcome.projectId,
        row_count: outcome.rowCount,
        quota_remaining: outcome.quotaRemaining,
        invalid_fields: outcome.invalidFields,
      },
    }),
  );
}

// Issue paths only: messages can quote what the caller sent (Zod names unknown
// keys in them). Input schemas have no z.record, so a path holds schema keys and
// array indexes, never caller data. Indexes collapse to `*` so paths group by
// field and a 2,000-keyword list with bad rows stays one entry.
function invalidFieldPaths(issues: readonly StandardSchemaV1.Issue[]) {
  const paths = issues.map((issue) => {
    const segments = (issue.path ?? []).map((segment) => {
      const key = typeof segment === "object" ? segment.key : segment;
      return typeof key === "number" ? "*" : String(key);
    });
    return segments.join(".") || "root";
  });
  return [...new Set(paths)];
}

/**
 * Reports calls the SDK rejects on input validation. It validates before the
 * tool handler runs and turns a failure into an isError result, so
 * instrumentMcpToolHandler never sees them, and the schema's validate is the
 * only hook on that path. It takes no request context, so auth comes from the
 * props, which is also where hosted credentials get their client id today.
 */
export function instrumentMcpToolInput(
  toolName: string,
  schema: StandardSchemaWithJSON,
  authProps: McpProps,
): StandardSchemaWithJSON {
  const standard = schema["~standard"];
  return {
    "~standard": {
      ...standard,
      validate: async (value, options) => {
        const result = await standard.validate(value, options);
        if (result.issues) {
          const invalidFields = invalidFieldPaths(result.issues);
          console.warn("mcp.tool-input-rejected", {
            event: "mcp.tool-input-rejected",
            tool: toolName,
            fields: invalidFields,
          });
          captureMcpToolCall(toolName, createMcpToolContext({}, authProps), {
            success: false,
            errorCode: "INPUT_VALIDATION",
            invalidFields,
          });
        }
        return result;
      },
    },
  };
}

/**
 * Wraps an MCP tool handler so failures reach PostHog. Unlike TanStack server
 * functions (covered by errorHandlingMiddleware), the MCP route has no error
 * middleware, so tool failures are otherwise invisible in error reporting.
 *
 * This captures two classes of failure:
 *  - Exceptions thrown by the handler (DataForSEO outages, auth failures, …),
 *    gated by shouldCaptureAppErrorCode to keep expected errors out of PostHog.
 *  - Output-schema validation failures. The SDK validates structuredContent
 *    against the output schema *after* the handler returns and converts a
 *    failure into a -32602 JSON-RPC error it never rethrows, so we re-run the
 *    same validation to surface the mismatch instead of shipping it silently.
 */
export function instrumentMcpToolHandler<TArgs>(
  toolName: string,
  outputSchema: z.ZodType | undefined,
  handler: ToolHandler<TArgs>,
): (args: TArgs, context: ToolContext) => Promise<CallToolResult> {
  return async (args, context) => {
    const startedAt = performance.now();
    try {
      const result = await handler(args, context);
      // The SDK converts an output-schema mismatch into a client-visible
      // JSON-RPC error, so count it as a failed call, not a success.
      let outputValidationFailed = false;
      if (outputSchema && !result.isError && result.structuredContent) {
        const validation = await outputSchema.safeParseAsync(
          result.structuredContent,
        );
        if (!validation.success) {
          outputValidationFailed = true;
          // Keep this type-level and privacy-safe: output schemas must not gain
          // value-echoing refinements that would surface response data here.
          waitUntil(
            captureServerError(
              new Error(`MCP output validation failed for ${toolName}`),
              {
                errorCode: "MCP_OUTPUT_VALIDATION",
                tool: toolName,
                issues: formatValidationIssues(validation.error),
              },
              context.auth.userId,
            ),
          );
        }
      }
      const structured = isRecord(result.structuredContent)
        ? result.structuredContent
        : undefined;
      const returnedFailure =
        structured?.status === "error" || structured?.ok === false;
      const returnedError =
        structured?.status === "error" && isRecord(structured.error)
          ? structured.error.code
          : undefined;
      const returnedReason =
        structured?.ok === false ? structured.reason : undefined;
      const meta = isRecord(structured?.meta) ? structured.meta : undefined;
      const quota = isRecord(structured?.quota) ? structured.quota : undefined;
      const tokensPerDay = isRecord(quota?.tokensPerDay)
        ? quota.tokensPerDay
        : undefined;
      const returnedFailureCode =
        typeof returnedError === "string"
          ? returnedError
          : typeof returnedReason === "string"
            ? returnedReason
            : undefined;
      const succeeded =
        !result.isError && !outputValidationFailed && !returnedFailure;
      captureMcpToolCall(
        toolName,
        context,
        outputValidationFailed
          ? {
              success: false,
              errorCode: "MCP_OUTPUT_VALIDATION",
              durationMs: Math.round(performance.now() - startedAt),
            }
          : {
              success: succeeded,
              errorCode: returnedFailureCode,
              durationMs: Math.round(performance.now() - startedAt),
              projectId:
                typeof meta?.projectId === "string"
                  ? meta.projectId
                  : undefined,
              rowCount:
                typeof structured?.rowCount === "number"
                  ? structured.rowCount
                  : undefined,
              quotaRemaining:
                typeof tokensPerDay?.remaining === "number"
                  ? tokensPerDay.remaining
                  : undefined,
            },
      );
      // Activation milestone for the dashboard and the onboarding emails: a
      // successful call from an external MCP client (OAuth clientId or API
      // key; Sam and the self-hosted transport are first-party with clientId
      // null). Awaited so the write stays inside
      // the request's DB scope; a per-isolate memo keeps this off the hot
      // path after the first call.
      if (succeeded) {
        const auth = context.auth;
        if (auth.clientId) {
          await recordExternalMcpToolCall(auth);
        }
      }
      return result;
    } catch (error) {
      const appError = asAppError(error);
      captureMcpToolCall(toolName, context, {
        success: false,
        errorCode: appError?.code ?? "INTERNAL_ERROR",
        durationMs: Math.round(performance.now() - startedAt),
      });
      if (shouldCaptureAppErrorCode(appError?.code)) {
        console.error(
          `mcp.tool error (${toolName}): ${describeError(error)}`,
          error,
        );
        waitUntil(
          captureServerError(
            error,
            {
              errorCode: appError?.code ?? "INTERNAL_ERROR",
              tool: toolName,
            },
            context.auth.userId,
          ),
        );
      }
      throw agentFacingError(error, appError, context.auth);
    }
  };
}

// The agent sees only the error message, and a bare INSUFFICIENT_CREDITS code
// or paid-plan refusal gives it nothing to tell the user, so it tends to
// retry. Explain it instead, with the plans link (buildPlansUrl) and no
// prices, plan list, or upgrade pitch: app directories allow a tool to say
// what the user's plan or credits don't cover, not to sell an upgrade. A
// provider outage or an unknown area gets the same note as per-item tool
// errors; every other error passes through unchanged.
function agentFacingError(
  error: unknown,
  appError: AppError | null,
  auth: Pick<ToolContext["auth"], "baseUrl" | "clientId" | "guestClaimToken">,
): unknown {
  if (
    appError?.code === "UPSTREAM_UNAVAILABLE" ||
    appError?.code === "UNKNOWN_LOCATION"
  )
    return new AppError(appError.code, toolErrorMessage(appError));
  if (appError?.code === "PAYMENT_REQUIRED" && !auth.guestClaimToken) {
    return new AppError(
      "PAYMENT_REQUIRED",
      `${asSentence(appError.message)} Retrying won't help. Plans and what they include: ${buildPlansUrl(auth, PlansLinkSource.PaidGate)}`,
    );
  }
  if (appError?.code !== "INSUFFICIENT_CREDITS") return error;
  const detail =
    appError.message === appError.code
      ? ""
      : `${asSentence(appError.message)} `;
  // A guest can't buy credits until it has a real account, so its link
  // creates one (keeping the guest's projects) and then opens Billing.
  if (auth.guestClaimToken) {
    return new AppError(
      "INSUFFICIENT_CREDITS",
      `${detail}This guest OpenSEO account has used its free credits. Retrying won't help. To add credits, the user needs a full OpenSEO account: they can create one, or sign in to an existing one, at ${buildGuestSignUpUrl(auth.baseUrl, BILLING_ROUTE)}. ${GUEST_SIGN_UP_NOTE}`,
    );
  }
  // A refusal with its own message already says why, and some (a held
  // balance, a spent auto-reload budget) clear without new credits.
  return new AppError(
    "INSUFFICIENT_CREDITS",
    `${detail || "This OpenSEO account doesn't have enough credits for this request. Retrying won't help until this account has more credits. "}Plans and what they include: ${buildPlansUrl(auth, PlansLinkSource.CreditsRefused)}`,
  );
}

function asSentence(message: string) {
  return /[.!?]$/.test(message) ? message : `${message}.`;
}
