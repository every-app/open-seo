import { useQuery } from "@tanstack/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { OrganizationNameSection } from "@/client/features/team/OrganizationNameSection";
import { organizationContextQueryOptions } from "@/client/features/team/organizationQueries";
import { TeamSettings } from "@/client/features/team/TeamSettings";
import { usesBetterAuthClient } from "@/lib/auth-mode";

export const Route = createFileRoute("/_app/settings/organization")({
  component: OrganizationSettings,
});

function OrganizationSettings() {
  const { data } = useQuery(organizationContextQueryOptions());
  if (data && !data.hasTeam) throw notFound();
  return (
    <>
      {/* Cloudflare Access mode fixes the shared organization's name. */}
      {usesBetterAuthClient() ? <OrganizationNameSection /> : null}
      <TeamSettings />
    </>
  );
}
