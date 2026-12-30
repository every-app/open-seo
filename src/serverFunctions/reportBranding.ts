import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ReportBrandingService } from "@/server/features/reports/services/ReportBrandingService";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { reportBrandingSchema } from "@/types/schemas/reportBranding";

const scope = z.object({ projectId: z.string().min(1) });

export const getReportBranding = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(scope)
  .handler(({ context }) => ReportBrandingService.get(context.organizationId));

export const saveReportBranding = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(scope.extend({ branding: reportBrandingSchema.nullable() }))
  .handler(({ context, data }) =>
    ReportBrandingService.save(context, data.branding),
  );
