import { createServerFn } from "@tanstack/react-start";
import { explorePrompt as runExplorePrompt } from "@/server/features/ai-search/services/promptExplorer";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { promptExplorerInputSchema } from "@/types/schemas/ai-search";

export const explorePrompt = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(promptExplorerInputSchema)
  .handler(({ data, context }) =>
    runExplorePrompt({ ...data, projectId: context.projectId }, context),
  );
