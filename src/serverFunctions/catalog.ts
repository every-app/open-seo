import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { CatalogService } from "@/server/features/catalog/services/CatalogService";
import { AppError } from "@/server/lib/errors";
import { requireOrgPermission } from "@/server/auth/org-gate";
import { requireProjectContext } from "@/serverFunctions/middleware";

const projectSchema = z.object({ projectId: z.string().min(1) });

export const getCatalogSummary = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectSchema)
  .handler(({ context }) =>
    CatalogService.getCatalogSummary(context.projectId),
  );

export const importCatalogCsv = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    projectSchema.extend({
      fileName: z.string().trim().min(1).max(160),
      csv: z.string().min(1).max(2_000_000),
    }),
  )
  .handler(({ context, data }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    if (!context.project.domain)
      throw new AppError(
        "VALIDATION_ERROR",
        "Adicione o domínio do projeto antes de importar o catálogo.",
      );
    return CatalogService.importCsv({
      projectId: context.projectId,
      domain: context.project.domain,
      userId: context.userId,
      fileName: data.fileName,
      csv: data.csv,
    });
  });
