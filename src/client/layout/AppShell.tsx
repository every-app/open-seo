import { useReadOnly } from "@/client/features/team/readOnly";
import * as React from "react";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { Link, useLocation } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  LegacyDockerBanner,
  MissingSeoSetupModal,
  ProviderOutageBanner,
  SeoApiStatusBanners,
} from "@/client/layout/AppShellParts";
import { GscReEngagementModal } from "@/client/features/gsc/GscReEngagementModal";
import { WrappedPopup } from "@/client/features/wrapped/WrappedPopup";
import { OpticFinish } from "@/client/features/optic/OpticFinish";
import { Sidebar } from "@/client/components/Sidebar";
import { BILLING_ROUTE } from "@/shared/billing";
import { getSeoApiKeyStatus } from "@/serverFunctions/config";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import { getLastProjectId } from "@/client/lib/active-project";
import { dataforseoHelpLinkOptions } from "@/client/navigation/items";
import { SidebarSimpleIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { btnClass } from "@/client/components/optic";
import {
  SidebarInset,
  SidebarProvider,
  useSidebar,
} from "@/client/components/ui/sidebar";

import { NotificationBell } from "@/client/features/notifications/NotificationBell";

export function AuthenticatedAppLayout({
  children,
  projectId,
  ready,
  banner,
  holdContent = false,
}: {
  children: React.ReactNode;
  projectId?: string;
  /** The session is confirmed. Until then the shell renders but loads nothing. */
  ready: boolean;
  banner?: React.ReactNode;
  /** Keep the page invisible while it loads, until a banner that would push
   *  it down has landed. */
  holdContent?: boolean;
}) {
  const readOnly = useReadOnly();
  const location = useLocation();
  const [showMissingSeoApiKeyModal, setShowMissingSeoApiKeyModal] =
    React.useState(false);
  // On non-project pages (e.g. /settings) there's no projectId in the URL, so
  // derive one for the nav/switcher: prefer the last-visited project, else the
  // most recent. The whole app tree is client-only (see root ClientOnly), so we
  // can read localStorage synchronously during render — this lets the sidebar
  // show the full project nav on the very first paint instead of briefly
  // flashing only the always-visible Connect group while projects load. It is
  // read on every render, not once: the shell stays mounted across project
  // pages, which update the remembered project as the user moves between them.
  const projectsQuery = useQuery({
    ...projectsQueryOptions(),
    enabled: ready && !projectId,
  });
  const rememberedProjectId =
    (location.pathname === "/agent" && location.search.project) ||
    getLastProjectId();
  const fallbackProjects = projectsQuery.data ?? [];
  const fallbackProjectId =
    fallbackProjects.find((project) => project.id === rememberedProjectId)
      ?.id ??
    fallbackProjects[0]?.id ??
    null;
  // Once the projects list loads, fallbackProjectId is the validated choice
  // (remembered-if-valid, else most recent). Before it loads, fall back to the
  // remembered id so the project nav renders immediately; a stale id here only
  // builds links that self-correct via the route guard once data arrives.
  const sidebarProjectId =
    projectId ?? fallbackProjectId ?? rememberedProjectId;
  // No project to show yet, but the list that may name one is still loading
  // (a first visit to a page without a project in the URL).
  const sidebarProjectPending =
    sidebarProjectId === null && projectsQuery.isPending;
  // The setup guide is where the modal and banners send the user, so it shows
  // neither: a banner there would link to the page the user is already on.
  const shouldCheckSeoApiKeyStatus =
    !readOnly &&
    location.pathname !== BILLING_ROUTE &&
    location.pathname !== dataforseoHelpLinkOptions.to;
  const seoApiKeyStatusQuery = useQuery({
    queryKey: ["seoApiKeyStatus"],
    queryFn: () => getSeoApiKeyStatus(),
    enabled: ready && shouldCheckSeoApiKeyStatus,
    refetchInterval: isHostedClientAuthMode() ? 5 * 60_000 : false,
  });
  const isSeoApiKeyConfigured = shouldCheckSeoApiKeyStatus
    ? (seoApiKeyStatusQuery.data?.configured ?? null)
    : null;
  const seoApiKeyStatusError =
    shouldCheckSeoApiKeyStatus && seoApiKeyStatusQuery.isLoadingError;

  React.useEffect(() => {
    if (!shouldCheckSeoApiKeyStatus) {
      setShowMissingSeoApiKeyModal(false);
      return;
    }

    if (seoApiKeyStatusQuery.isError) {
      setShowMissingSeoApiKeyModal(false);
      return;
    }

    if (!seoApiKeyStatusQuery.isSuccess) return;
    setShowMissingSeoApiKeyModal(!seoApiKeyStatusQuery.data.configured);
  }, [
    location.pathname,
    seoApiKeyStatusQuery.data,
    seoApiKeyStatusQuery.isError,
    seoApiKeyStatusQuery.isSuccess,
    shouldCheckSeoApiKeyStatus,
  ]);

  // SEO Wrapped's one-time popup is about the project the app opened on, so
  // moving to another project never brings it up mid-session.
  const [openedProjectId, setOpenedProjectId] = React.useState(
    projectId ?? null,
  );
  React.useEffect(() => {
    if (projectId) setOpenedProjectId((current) => current ?? projectId);
  }, [projectId]);
  const [wrappedOpen, setWrappedOpen] = React.useState(false);

  const shouldShowSeoApiWarning =
    !seoApiKeyStatusError &&
    isSeoApiKeyConfigured === false &&
    !showMissingSeoApiKeyModal;

  return (
    <SidebarProvider className="h-[100dvh] min-h-0 overflow-hidden">
      <Sidebar
        projectId={sidebarProjectId}
        projectPending={sidebarProjectPending}
        ready={ready}
      />
      {/* The Optic glass finish covers the whole app: the ground and the
          tokens on <html>. */}
      <OpticFinish />
      <SidebarInset className="o-canvas min-h-0 overflow-hidden">
        <MobileTopBar ready={ready} />
        <SeoApiStatusBanners
          shouldShowSeoApiWarning={shouldShowSeoApiWarning}
          seoApiKeyStatusError={seoApiKeyStatusError}
        />
        <LegacyDockerBanner />
        {banner}
        <div
          className={cn(
            "min-h-0 flex-1 overflow-auto",
            holdContent && "invisible",
          )}
          aria-busy={holdContent || undefined}
        >
          {children}
        </div>
        {/* The flag can change mid-search. Keep the search controls in place. */}
        {isSeoApiKeyConfigured && seoApiKeyStatusQuery.data?.outage && (
          <ProviderOutageBanner />
        )}
      </SidebarInset>

      {showMissingSeoApiKeyModal ? (
        <MissingSeoSetupModal
          onClose={() => setShowMissingSeoApiKeyModal(false)}
        />
      ) : null}

      {ready &&
      !readOnly &&
      openedProjectId &&
      projectId === openedProjectId ? (
        <WrappedPopup
          projectId={openedProjectId}
          suppressed={
            showMissingSeoApiKeyModal ||
            location.pathname === `/p/${openedProjectId}/wrapped`
          }
          onOpenChange={setWrappedOpen}
        />
      ) : null}

      {ready && !readOnly ? (
        <GscReEngagementModal
          projectId={sidebarProjectId}
          suppressed={showMissingSeoApiKeyModal || wrappedOpen}
        />
      ) : null}
    </SidebarProvider>
  );
}

function MobileTopBar({ ready }: { ready: boolean }) {
  const { toggleSidebar, isMobile } = useSidebar();
  return (
    // The installed iOS app draws under the status bar (viewport-fit=cover with
    // a translucent status bar), so the bar pads itself below it.
    <div className="flex shrink-0 items-center gap-1 border-b border-border bg-card px-2 pt-[calc(env(safe-area-inset-top)+--spacing(1.5))] pb-1.5 md:hidden">
      <button
        type="button"
        aria-label="Toggle sidebar"
        className={cn(btnClass("quiet", "sm"), "o-icon-btn")}
        onClick={toggleSidebar}
      >
        <SidebarSimpleIcon aria-hidden />
      </button>
      <Link to="/" className="ml-1 font-semibold text-foreground">
        OpenSEO
      </Link>
      {ready && isMobile && (
        <div className="ml-auto">
          <NotificationBell mobile />
        </div>
      )}
    </div>
  );
}
