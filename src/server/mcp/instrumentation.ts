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
import { buildPlansUrl, PlansLinkSource } from "@/server/mcp/urls";

type ToolHandler<TArgs> = (
  args: TArgs,
  context: ToolContext,
) => CallToolResult | Promise<CallToolResult>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

type ToolOutcome = {
  success: boolean;
  errorCode?: string;
  seedCount?: number;
  failedSeedCount?: number;
  partialSeedCount?: number;
};

function structuredOutcome(
  toolName: string,
  result: Record<string, unknown> | undefined,
): ToolOutcome {
  if (result?.status === "error" || result?.ok === false) {
    const code =
      result.status === "error" && isRecord(result.error)
        ? result.error.code
        : undefined;
    const reason = result.ok === false ? result.reason : undefined;
    const errorCode = typeof code === "string" ? code : reason;
    return {
      success: false,
      errorCode: typeof errorCode === "string" ? errorCode : undefined,
    };
  }
  // A seed can succeed with one source missing, or fail outright. Send
  // counts only, never the seed text or provider errors.
  if (toolName === "research_keywords" && Array.isArray(result?.results)) {
    const seeds = result.results.filter(isRecord);
    const failed = seeds.filter((seed) => seed.ok === false).length;
    const success = failed < seeds.length;
    return {
      success,
      errorCode: success ? undefined : "ALL_SEEDS_FAILED",
      seedCount: seeds.length,
      failedSeedCount: failed,
      partialSeedCount: seeds.filter((seed) => seed.partial === true).length,
    };
  }
  return { success: true };
}

function formatValidationIssues(error: z.ZodError) {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
    .join("; ")
    .slice(0, 500);
}

function captureMcpToolCall(
  toolName: string,
  context: ToolContext,
  outcome: ToolOutcome & {
    durationMs?: number;
    projectId?: string;
    rowCount?: number;
    quotaRemaining?: number;
    invalidFields?: string[];
  },
) {
  if (!context.auth.source) waitUntil(incrementSelfHostMcpToolCallCount());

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
        source: auth.source ?? "mcp_client",
        duration_ms: outcome.durationMs,
        project_id: outcome.projectId,
        row_count: outcome.rowCount,
        seed_count: outcome.seedCount,
        failed_seed_count: outcome.failedSeedCount,
        partial_seed_count: outcome.partialSeedCount,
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
      const outcome = structuredOutcome(toolName, structured);
      const meta = isRecord(structured?.meta) ? structured.meta : undefined;
      const quota = isRecord(structured?.quota) ? structured.quota : undefined;
      const tokensPerDay = isRecord(quota?.tokensPerDay)
        ? quota.tokensPerDay
        : undefined;
      const succeeded =
        !result.isError && !outputValidationFailed && outcome.success;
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
              ...outcome,
              success: succeeded,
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
      // Keep activation inside the request's database scope. Only external
      // clients with a hosted credential count towards onboarding.
      if (succeeded && context.auth.clientId) {
        await recordExternalMcpToolCall(context.auth);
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
      throw agentFacingError(error, appError);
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
function agentFacingError(error: unknown, appError: AppError | null): unknown {
  // Keep provider diagnostics in server logs and out of tool responses.
  if (appError?.code === "MOZ_CURSOR_EXPIRED")
    return new Error(
      "The cursor expired. Restart the lookup without a cursor.",
    );
  if (appError?.code === "MOZ_AUTH_FAILED")
    return new Error(
      "Link data is unavailable. Check the provider credentials.",
    );
  if (appError?.code === "MOZ_QUOTA_EXHAUSTED")
    return new Error(
      "The monthly link data quota is exhausted. Wait for the reset or start a new lookup with provider dataforseo.",
    );
  if (appError?.details?.provider === "moz") {
    if (appError.code === "RATE_LIMITED")
      return new Error("Too many link requests. Try again in a few minutes.");
    if (appError.code === "VALIDATION_ERROR")
      return new Error(
        "The provider could not complete this lookup. Check the target and scope.",
      );
    return new Error("The link data provider could not complete this lookup.");
  }
  if (
    appError?.code === "UPSTREAM_UNAVAILABLE" ||
    appError?.code === "UNKNOWN_LOCATION"
  )
    return new AppError(appError.code, toolErrorMessage(appError));
  if (appError?.code === "PAYMENT_REQUIRED") {
    return new AppError(
      "PAYMENT_REQUIRED",
      `${asSentence(appError.message)} Retrying won't help. Plans and what they include: ${buildPlansUrl(PlansLinkSource.PaidGate)}`,
    );
  }
  if (appError?.code !== "INSUFFICIENT_CREDITS") return error;
  const detail =
    appError.message === appError.code
      ? ""
      : `${asSentence(appError.message)} `;
  // A refusal with its own message already says why, and some (a held
  // balance, a spent auto-reload budget) clear without new credits.
  return new AppError(
    "INSUFFICIENT_CREDITS",
    `${detail || "This OpenSEO account doesn't have enough credits for this request. Retrying won't help until this account has more credits. "}Plans and what they include: ${buildPlansUrl(PlansLinkSource.CreditsRefused)}`,
  );
}

function asSentence(message: string) {
  return /[.!?]$/.test(message) ? message : `${message}.`;
}
