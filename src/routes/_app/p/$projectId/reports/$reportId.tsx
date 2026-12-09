import { useCallback } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { ReportDetailPage } from "@/client/features/reports/ReportDetailPage";
import { pageHead } from "@/client/lib/pageHead";

// Expand lives in the URL, not in state, so a refresh (or a link someone
// pasted) comes back expanded.
const reportDetailSearchSchema = z.object({ full: z.boolean().optional() });

export const Route = createFileRoute("/_app/p/$projectId/reports/$reportId")({
  head: () => pageHead("Reports"),
  validateSearch: reportDetailSearchSchema,
  component: ReportDetailRoute,
});

function ReportDetailRoute() {
  const { projectId, reportId } = Route.useParams();
  const { full } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const setFull = useCallback(
    (next: boolean) =>
      void navigate({
        search: () => (next ? { full: true } : {}),
        replace: true,
      }),
    [navigate],
  );
  return (
    <ReportDetailPage
      projectId={projectId}
      reportId={reportId}
      full={full ?? false}
      onFullChange={setFull}
    />
  );
}
