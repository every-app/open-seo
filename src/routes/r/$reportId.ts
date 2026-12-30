import { env } from "cloudflare:workers";
import { createFileRoute } from "@tanstack/react-router";
import { usesBetterAuth } from "@/lib/auth-mode";
import { resolveUserContextFromHeaders } from "@/middleware/ensure-user/resolve";
import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { ProjectService } from "@/server/features/projects/services/ProjectService";
import { ReportRepository } from "@/server/features/reports/repositories/ReportRepository";
import { ReportBrandingService } from "@/server/features/reports/services/ReportBrandingService";
import { brandReport } from "@/server/features/reports/brandReport";
import { asAppError } from "@/server/lib/errors";
import { parseReportGrids } from "@/server/features/reports/reportGridData";
import { createReportMapGrants } from "@/server/features/reports/reportMapGrant";
import { reportDocumentResponse, textResponse } from "@/shared/report-sandbox";

// The report viewer: the stored document, served from the app's
// own origin and locked down by REPORT_CSP. A raw-Response route, so no React
// and no `_authenticated` guard runs — this handler does its own auth.

// One body for "no such report" and "another organization's report", so report
// ids cannot be probed for existence. An archived project of the reader's own
// organization gets its own message: the reader is already a member, so naming
// it leaks nothing and "does not exist" would send them hunting.
const NOT_FOUND_BODY =
  "This report does not exist or you do not have access to it.";

const reportNotFound = () => textResponse(NOT_FOUND_BODY, 404);

async function handleReportRequest(
  reportId: string,
  request: Request,
): Promise<Response> {
  let context;
  try {
    context = await resolveUserContextFromHeaders(request.headers);
  } catch (error) {
    // Only a missing session is answered here, and only where the app has
    // its own sign-in page. A config or session-store failure must not
    // masquerade as "you are logged out", and the delegated self-hosted modes
    // have no sign-in page to complete.
    if (asAppError(error)?.code !== "UNAUTHENTICATED") throw error;
    if (!usesBetterAuth(env.AUTH_MODE)) {
      return textResponse("Sign in to read this report.", 401);
    }
    // The most likely real entry: someone opening a report link in a browser
    // whose session expired.
    const target = `/r/${encodeURIComponent(reportId)}`;
    return new Response(null, {
      status: 302,
      headers: {
        Location: `/sign-in?redirect=${encodeURIComponent(target)}`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  // Reads go through the repository rather than ReportService: the service's
  // job is the save-time caps and refusal copy, and the only policy on a render
  // is the authorization below, which happens here. Authorize before touching
  // the `html` column, so an unauthorized request never pulls a document onto
  // the worker's heap.
  const projectId = await ReportRepository.getReportProjectId(reportId);
  if (!projectId) return reportNotFound();

  // The canonical project-access check — org ownership, a member's picked
  // projects, and "not archived" — the same one ensureUserMiddleware uses for
  // server functions. Org ids are never compared by hand.
  const project = await ProjectService.getAccessibleProject(context, projectId);
  if (!project) {
    // A member limited to picked projects never learns an archived
    // project's name.
    const archived = (await ProjectService.isLimitedToPickedProjects(
      context.role,
    ))
      ? null
      : await ProjectRepository.getArchivedProjectForOrganization(
          projectId,
          context.organizationId,
        );
    if (!archived) return reportNotFound();
    return textResponse(
      `This project is archived, so its reports are hidden. Restore ${archived.name} to read them.`,
      404,
    );
  }

  const html = await ReportRepository.getReportHtml(projectId, reportId);
  if (html === null) return reportNotFound();
  const document = parseReportGrids(html);
  if (!document)
    return textResponse(
      "This report has invalid rank grid data. Ask the author to correct it and save again.",
      422,
    );

  // Print mode. "Export" in the app opens `/r/<id>?print=1`, and the appended
  // script is the only thing that makes that a one-click path: the tab opens
  // the browser's print dialog itself.
  const print = new URL(request.url).searchParams.get("print") === "1";

  const brand = await ReportBrandingService.get(context.organizationId);
  return reportDocumentResponse(brandReport(document.html, brand), {
    print,
    cacheControl: "private, no-store",
    mapGrants: await createReportMapGrants(document.blocks),
  });
}

// Handler only, and no `component` on purpose: a component would pull this file
// (and `cloudflare:workers` with it) into the client bundle. That leaves
// `/r/$reportId` matchable but componentless in the client route tree, so
// anything navigating to it client-side must hard-navigate — see
// isDocumentRoute in src/lib/auth-redirect.ts.
export const Route = createFileRoute("/r/$reportId")({
  server: {
    handlers: {
      GET: ({ params, request }) =>
        handleReportRequest(params.reportId, request),
    },
  },
});

export { handleReportRequest, NOT_FOUND_BODY };
