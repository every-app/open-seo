import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { CompetitiveService } from "@/server/features/competitive/services/CompetitiveService";
import { AppError } from "@/server/lib/errors";
import {
  getKeywordDataProvider,
  resolveLabsMarket,
} from "@/shared/keyword-locations";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { domainField, normalizeDomain } from "@/types/schemas/domain";

const projectSchema = z.object({ projectId: z.string().uuid() });
const marketSchema = projectSchema.extend({
  locationCode: z.number().int().positive().optional(),
});
function resolveCompetitiveMarket(
  input: { locationCode?: number },
  project: { locationCode: number; languageCode: string },
) {
  const result = resolveLabsMarket(input, project);
  if (getKeywordDataProvider(result.locationCode) !== "labs")
    throw new AppError(
      "VALIDATION_ERROR",
      "Este mercado não é atendido pela pesquisa de domínios.",
    );
  return result;
}
const ownDomain = (value: string | null) => {
  if (!value)
    throw new AppError(
      "VALIDATION_ERROR",
      "Adicione o domínio do projeto antes de comparar concorrentes.",
    );
  return normalizeDomain(value);
};

export const getCompetitiveOverview = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(marketSchema)
  .handler(({ context, data }) =>
    CompetitiveService.getOverview(
      context.projectId,
      ownDomain(context.project.domain),
      resolveCompetitiveMarket(data, context.project),
    ),
  );

export const addCompetitiveRival = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    projectSchema.extend({
      domain: domainField,
      kind: z.enum(["direct", "retailer", "publisher", "other"]),
    }),
  )
  .handler(({ context, data }) =>
    CompetitiveService.addRival(
      context.projectId,
      ownDomain(context.project.domain),
      data.domain,
      data.kind,
    ),
  );

export const removeCompetitiveRival = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectSchema.extend({ id: z.string().uuid() }))
  .handler(({ context, data }) =>
    CompetitiveService.removeRival(context.projectId, data.id),
  );

export const addTopicCluster = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    projectSchema.extend({
      name: z.string().trim().min(2).max(80),
      targetUrl: z.url().nullable(),
      keywords: z.array(z.string().trim().min(2).max(120)).min(1).max(10),
    }),
  )
  .handler(({ context, data }) =>
    CompetitiveService.addCluster(
      context.projectId,
      ownDomain(context.project.domain),
      data,
    ),
  );

export const removeTopicCluster = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectSchema.extend({ id: z.string().uuid() }))
  .handler(({ context, data }) =>
    CompetitiveService.removeCluster(context.projectId, data.id),
  );

export const collectCompetitiveRun = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    marketSchema.extend({ maxCredits: z.number().int().min(1).max(1000) }),
  )
  .handler(({ context, data }) =>
    CompetitiveService.collect({
      projectId: context.projectId,
      ownDomain: ownDomain(context.project.domain),
      market: resolveCompetitiveMarket(data, context.project),
      maxCredits: data.maxCredits,
      billingCustomer: context,
    }),
  );
