import {
  Outlet,
  createFileRoute,
  useMatch,
  useMatches,
  useNavigate,
} from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useContext, useEffect } from "react";
import { PageLoading } from "@/client/components/Spinner";
import { ReadOnlyContext } from "@/client/features/team/readOnly";
import {
  clearLastProjectId,
  getLastProjectId,
  setLastProjectId,
} from "@/client/lib/active-project";
import { getErrorCode } from "@/client/lib/error-messages";
import {
  getCurrentAuthRedirectFromHref,
  getSignInSearch,
} from "@/lib/auth-redirect";
import { switchToProjectOrganization } from "@/serverFunctions/organization";
import {
  getProjectAccess,
  rememberLastProject,
} from "@/serverFunctions/projects";

export const Route = createFileRoute("/_app/p/$projectId")({
  // Everything under this subtree fetches its data client-side with
  // react-query, so SSR would only render empty chrome.
  ssr: false,
  component: ProjectLayout,
});

// Redirect-only guard, deliberately NOT a blocking beforeLoad: the shell
// renders immediately while the access check runs in the background, and the
// browser only switches organization or gets bounced if it lands on a project
// outside the active one (stale last-project id, foreign URL). Real authorization is enforced on every data
// call; nothing sensitive renders from this check.
function useProjectAccessRedirect(projectId: string) {
  const navigate = useNavigate();
  const access = useQuery({
    queryKey: ["projectAccess", projectId],
    queryFn: () => getProjectAccess({ data: { projectId } }),
    // A failed check redirects away — retrying would just delay it.
    retry: false,
    // One check per project per tab; a revoked project still dead-ends at
    // every data call, so there's nothing to re-validate here.
    staleTime: Infinity,
  });
  const error = access.error;
  useEffect(() => {
    if (!error) return;
    if (getErrorCode(error) === "UNAUTHENTICATED") {
      void navigate({
        to: "/sign-in",
        search: getSignInSearch(
          getCurrentAuthRedirectFromHref(window.location.href),
        ),
        replace: true,
      });
      return;
    }
    // The project may be in another of the user's organizations (one an
    // agent set up before they signed up, or a teammate's): open it there.
    // Otherwise forget it if it's the remembered project, or the landing
    // redirect would bring the user straight back here.
    switchToProjectOrganization({ data: { targetProjectId: projectId } }).then(
      () => window.location.reload(),
      () => {
        if (getLastProjectId() === projectId) clearLastProjectId();
        void navigate({ to: "/", replace: true });
      },
    );
  }, [error, navigate, projectId]);
  return access.isSuccess;
}

const fullAccessRoutes = new Set([
  "/_app/p/$projectId/settings",
  "/_app/p/$projectId/context",
  "/_app/p/$projectId/keywords",
  "/_app/p/$projectId/domain",
  "/_app/p/$projectId/backlinks",
  "/_app/p/$projectId/brand-lookup",
  "/_app/p/$projectId/prompt-explorer",
  "/_app/p/$projectId/ai-visibility/research",
  "/_app/p/$projectId/reports/templates",
  "/_app/p/$projectId/wrapped",
]);

function ProjectLayout() {
  const { projectId } = Route.useParams();
  const hasAccess = useProjectAccessRedirect(projectId);
  const readOnly = useContext(ReadOnlyContext);
  const navigate = useNavigate();
  const restrict = useMatches({
    select: (matches) => matches.some((m) => fullAccessRoutes.has(m.routeId)),
  });

  // Let a cross-workspace link switch organizations before applying the role.
  useEffect(() => {
    if (hasAccess && restrict && readOnly)
      void navigate({
        to: "/p/$projectId",
        params: { projectId },
        replace: true,
      });
  }, [hasAccess, restrict, readOnly, navigate, projectId]);

  // Remember this as the last-visited project for the landing redirect and
  // the weekly report email, once the access check confirms it's one of the
  // org's projects.
  // Settings and its sub-pages are excluded: editing another project's
  // settings is administration, not a context switch, so it shouldn't change
  // which project the app opens next time. (An explicit choice still counts:
  // the switcher and project creation set it themselves, settings page or not.)
  const isSettingsPage =
    useMatch({
      from: "/_app/p/$projectId/settings",
      shouldThrow: false,
      select: () => true,
    }) ?? false;
  useEffect(() => {
    if (!hasAccess || isSettingsPage) return;
    setLastProjectId(projectId);
    // Best effort: the weekly report email falls back to another project.
    rememberLastProject({ data: { projectId } }).catch(() => undefined);
  }, [projectId, hasAccess, isSettingsPage]);

  if (restrict && readOnly !== false) return <PageLoading />;
  return <Outlet />;
}
