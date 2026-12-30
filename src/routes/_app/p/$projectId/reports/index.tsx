import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { reportSkillSchema } from "@/types/schemas/reportRuns";
import { ReportsListPage } from "@/client/features/reports/ReportsListPage";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/p/$projectId/reports/")({
  head: () => pageHead("Reports"),
  validateSearch: z.object({
    customize: reportSkillSchema.optional(),
    fromReport: z.string().min(1).optional(),
    template: z.string().min(1).optional(),
  }),
  component: ReportsRoute,
});

function ReportsRoute() {
  const { projectId } = Route.useParams();
  return <ReportsListPage key={projectId} projectId={projectId} />;
}
