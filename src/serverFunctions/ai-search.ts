import { z } from "zod";
import { waitUntil } from "cloudflare:workers";
import { handleServerFunctionError } from "@/server/lib/handleServerFunctionError";
import { createServerFn } from "@tanstack/react-start";
import {
  explorePrompt as runExplorePrompt,
  startPromptExploration,
} from "@/server/features/ai-search/services/promptExplorer";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { promptExplorerInputSchema } from "@/types/schemas/ai-search";

export const explorePrompt = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    promptExplorerInputSchema.extend({ progressive: z.boolean().optional() }),
  )
  .handler(async ({ data, context }) => {
    const { progressive, ...request } = data;
    const input = { ...request, projectId: context.projectId };
    if (!progressive || input.models.length === 1)
      return runExplorePrompt(input, context);
    const { answers, ...search } = await startPromptExploration(input, context);
    // A closed tab must not interrupt provider metering or cache writes.
    const pending = answers.map((answer) =>
      answer.catch(handleServerFunctionError),
    );
    waitUntil(Promise.allSettled(pending).then(() => {}));
    return { ...search, answers: pending, fetchedAt: new Date().toISOString() };
  });
