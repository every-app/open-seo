import { ReadOnlyContext } from "@/client/features/team/readOnly";
import { useQuery } from "@tanstack/react-query";
import { organizationContextQueryOptions } from "@/client/features/team/organizationQueries";
import { usesBetterAuthClient } from "@/lib/auth-mode";
import { canWorkInProjects } from "@/lib/org-permissions";
import {
  Outlet,
  useNavigate,
  useMatches,
  createFileRoute,
  useLocation,
  useParams,
} from "@tanstack/react-router";
import { useEffect } from "react";
import { useHostedAuthRouteGuard } from "@/client/features/auth/useHostedAuthRouteGuard";
import { prefetchBillingAccount } from "@/client/features/billing/billingAccountQuery";
import {
  FreePlanBanner,
  usePlanBannerHold,
} from "@/client/features/billing/FreePlanBanner";
import { TermsUpdateBanner } from "@/client/features/auth/TermsUpdateBanner";
import { PageLoading } from "@/client/components/Spinner";
import { getLastProjectId } from "@/client/lib/active-project";
import { AuthenticatedAppLayout } from "@/client/layout/AppShell";
import { useOnboardingRedirect } from "@/client/features/onboarding/useOnboardingRedirect";

export const Route = createFileRoute("/_app")({
  component: AppRouteLayout,
});

// Keep direct links to setup, agent and paid research screens out of the
// read-only workspace. Server functions enforce access independently.
const fullAccessRoutes = new Set([
  "/_app/agent",
  "/_app/ai",
  "/_app/billing",
  "/_app/billing_/fix-payment",
  "/_app/projects",
  "/_app/settings/organization",
  "/_app/wrapped",
]);

// One layout for app pages and project pages (/p/$projectId/...), so the
// drawer, setup modal and GSC nudge keep their state when the user moves
// between the two.
function AppRouteLayout() {
  const authGate = useHostedAuthRouteGuard();
  const isOnboarded = useOnboardingRedirect();
  const { projectId } = useParams({ strict: false });
  // "/" shows the dashboard's skeleton while it picks the project to open, so
  // it gets a project page's banner too: otherwise the banner lands with the
  // redirect and pushes the page down.
  const { pathname } = useLocation();
  // The path, not just the params: mid-redirect the location is already
  // /p/... while the params are still empty, and the banner must not blink.
  const showPlanBanner =
    Boolean(projectId) ||
    pathname === "/" ||
    pathname === "/agent" ||
    pathname.startsWith("/p/");
  // The page and banners render while the session check runs, so a page shows
  // its own skeleton from the first frame and loads its data alongside the
  // check. The check only redirects (signed out, unverified email): every
  // data call enforces auth on the server.
  const ready = authGate.canRenderAuthenticatedContent;
  const restrict =
    useMatches({
      select: (matches) => matches.some((m) => fullAccessRoutes.has(m.routeId)),
    }) && usesBetterAuthClient();
  const org = useQuery({
    ...organizationContextQueryOptions(),
    enabled: ready && usesBetterAuthClient(),
  });
  const navigate = useNavigate();
  const readOnly =
    usesBetterAuthClient() && (!org.data || !canWorkInProjects(org.data.role));

  const redirect = restrict && readOnly && !org.isPending;
  useEffect(() => {
    if (redirect) void navigate({ to: "/", replace: true });
  }, [redirect, navigate]);

  // Billing, fix-payment, and the upgrade page all read this one cached
  // account, so loading it once here lets them open without waiting. The free
  // plan banner reads it too; starting it with the page's own data keeps the
  // banner from landing after the page and pushing it down.
  useEffect(() => {
    if (!readOnly) prefetchBillingAccount();
  }, [readOnly]);
  const holdPage = usePlanBannerHold(
    authGate.isHostedMode && showPlanBanner && !readOnly,
  );

  // Until onboarding is known to be done, show a plain spinner, so a user on
  // their way to /onboarding never sees the dashboard flash first. A browser
  // that has opened a project is past onboarding, so the shell paints at once.
  if (!isOnboarded && !getLastProjectId()) {
    return <PageLoading />;
  }

  if (restrict && readOnly) return <PageLoading />;

  return (
    <ReadOnlyContext value={readOnly && org.isPending ? undefined : readOnly}>
      <AuthenticatedAppLayout
        projectId={projectId}
        ready={ready}
        holdContent={holdPage}
        banner={
          authGate.isHostedMode ? (
            <>
              <TermsUpdateBanner />
              {showPlanBanner && !readOnly ? <FreePlanBanner /> : null}
            </>
          ) : undefined
        }
      >
        <Outlet />
      </AuthenticatedAppLayout>
    </ReadOnlyContext>
  );
}
