import { ProjectService } from "@/server/features/projects/services/ProjectService";
import { AppError } from "@/server/lib/errors";
import { buildBillingCustomer, type ToolContext } from "@/server/mcp/context";

type ProjectScopedArgs = {
  projectId: string;
};

async function requireProjectAccess(
  toolContext: ToolContext,
  projectId: string,
) {
  const { baseUrl, ...auth } = toolContext.auth;

  // Authorize the caller-supplied projectId against the credential's bound
  // organization and, for a member, the projects picked for them.
  const project = await ProjectService.getAccessibleProject(auth, projectId);
  if (!project) {
    throw new AppError("NOT_FOUND");
  }

  return {
    auth,
    baseUrl,
    billing: buildBillingCustomer(auth, projectId),
    reportChoice: toolContext.reportChoice,
    // The row is already fetched for the auth gate; exposing it lets tools
    // fall back to the project's default market without another query.
    project,
  };
}

type McpProjectAuthContext = Awaited<ReturnType<typeof requireProjectAccess>>;

// Only this wrapper can supply the marker the registry requires on project tools.
const projectAccess = Symbol("withMcpProjectAuth");
export type ProjectAuthorized = { [projectAccess]: true };

export function withMcpProjectAuth<TArgs extends ProjectScopedArgs, TResult>(
  handler: (
    args: TArgs,
    context: McpProjectAuthContext,
  ) => Promise<TResult> | TResult,
) {
  const wrapped = async (args: TArgs, toolContext: ToolContext) => {
    const context = await requireProjectAccess(toolContext, args.projectId);
    return handler(args, context);
  };
  wrapped[projectAccess] = true as const;
  return wrapped;
}
