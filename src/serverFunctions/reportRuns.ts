import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { AgentService } from "@/server/features/agent/AgentService";
import { ReportRunService } from "@/server/features/reports/services/ReportRunService";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { reportChoiceSchema } from "@/types/schemas/reportRuns";

const scope = z.object({ projectId: z.string().min(1) });

export const generateReport = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(scope.extend({ choice: reportChoiceSchema }))
  .handler(({ context, data }) =>
    AgentService.generateReport(context, data.choice, getRequest()),
  );

export const listReportRuns = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(scope)
  .handler(({ context }) => ReportRunService.list(context));

export const stopReport = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(scope.extend({ id: z.uuid() }))
  .handler(({ context, data }) => ReportRunService.stop(context, data.id));
