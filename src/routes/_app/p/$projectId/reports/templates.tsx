import { useCallback } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import {
  TemplatesPage,
  type TemplateSelection,
} from "@/client/features/reports/TemplatesPage";
import { pageHead } from "@/client/lib/pageHead";

// The template open in the editor ("new" for an unsaved one), so a refresh or
// a pasted link opens the same template.
const templatesSearchSchema = z.object({ t: z.string().optional() });

export const Route = createFileRoute("/_app/p/$projectId/reports/templates")({
  head: () => pageHead("Report templates"),
  validateSearch: templatesSearchSchema,
  component: ReportTemplatesRoute,
});

function ReportTemplatesRoute() {
  const { projectId } = Route.useParams();
  const { t } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const select = useCallback(
    (selection: TemplateSelection | undefined) =>
      void navigate({
        search: () => (selection ? { t: selection } : {}),
        replace: true,
      }),
    [navigate],
  );
  return <TemplatesPage projectId={projectId} selected={t} onSelect={select} />;
}
