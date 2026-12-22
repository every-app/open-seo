import { Link } from "@tanstack/react-router";
import { NavSeg, navLinkActive } from "@/client/features/settings/optic/layout";

export function SettingsTabs({ projectId }: { projectId: string }) {
  return (
    <NavSeg label="Project settings sections">
      <Link
        to="/p/$projectId/settings"
        params={{ projectId }}
        activeOptions={{ exact: true }}
        activeProps={navLinkActive}
      >
        General
      </Link>
      <Link
        to="/p/$projectId/settings/integrations"
        params={{ projectId }}
        activeProps={navLinkActive}
      >
        Integrations
      </Link>
      <Link
        to="/p/$projectId/settings/context"
        params={{ projectId }}
        activeProps={navLinkActive}
      >
        Context
      </Link>
    </NavSeg>
  );
}
