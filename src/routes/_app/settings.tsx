import { CaretRightIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { usesBetterAuthClient } from "@/lib/auth-mode";
import { pageHead } from "@/client/lib/pageHead";
import { organizationContextQueryOptions } from "@/client/features/team/organizationQueries";
import {
  NavSeg,
  navLinkActive,
  WorkspacePage,
} from "@/client/features/settings/optic/layout";

export const Route = createFileRoute("/_app/settings")({
  head: () => pageHead("Settings"),
  component: SettingsLayout,
});

// Account-level settings, tabbed like project settings. Personal = the
// signed-in user (theme, API keys, analytics); Organization = the active org
// (team). Billing keeps its own page — it's linked from paywalls all over.
function SettingsLayout() {
  // Modes without memberships have no organization tab.
  const { data: organization } = useQuery(organizationContextQueryOptions());
  const hasOrganization = organization?.hasTeam ?? usesBetterAuthClient();

  return (
    <WorkspacePage
      title="Settings"
      actions={
        <Link className="o-ws-link" to="/ai">
          Agent setup
          <CaretRightIcon aria-hidden />
        </Link>
      }
      nav={
        hasOrganization ? (
          <NavSeg label="Settings sections">
            <Link
              to="/settings"
              activeOptions={{ exact: true }}
              activeProps={navLinkActive}
            >
              Personal
            </Link>
            <Link to="/settings/organization" activeProps={navLinkActive}>
              Organization
            </Link>
          </NavSeg>
        ) : null
      }
    >
      <Outlet />
    </WorkspacePage>
  );
}
