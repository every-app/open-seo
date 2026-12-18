import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { ProjectContextService } from "@/server/features/project-context/services/ProjectContextService";
import { requireProjectContext } from "@/serverFunctions/middleware";
import {
  PROSE_MAX_CHARS,
  getProjectContextSchema,
  updateProjectContextSchema,
} from "@/types/schemas/projectContext";

export const getProjectContext = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(getProjectContextSchema)
  .handler(async ({ context }) =>
    ProjectContextService.getProjectContext(context.projectId),
  );

export const saveProjectGoal = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    getProjectContextSchema.extend({
      goal: z.string().trim().min(1).max(PROSE_MAX_CHARS),
      expected: z.string().max(PROSE_MAX_CHARS),
    }),
  )
  .handler(({ data, context }) =>
    ProjectContextService.saveGoal(context.projectId, data.goal, data.expected),
  );

export const updateProjectContext = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(updateProjectContextSchema)
  .handler(async ({ data, context }) =>
    ProjectContextService.applyContextUpdates(
      context.projectId,
      data.updates,
      "user",
    ),
  );
