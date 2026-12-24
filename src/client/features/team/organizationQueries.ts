import { queryOptions, useQuery } from "@tanstack/react-query";
import { usesBetterAuthClient } from "@/lib/auth-mode";
import {
  hasOrgPermission,
  type OrgPermissionRequest,
} from "@/lib/org-permissions";
import { getOrganizationContext } from "@/serverFunctions/organization";

export const organizationContextQueryOptions = () =>
  queryOptions({
    queryKey: ["organization-context"],
    queryFn: () => getOrganizationContext(),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: "always",
  });

// True while loading: the sole-owner workspace is the overwhelmingly common
// case, and every surface is enforced server-side anyway — favor not flashing
// "ask your owner" at actual owners. This is a deliberate cosmetic choice, not
// an authorization gate; the server always re-checks the permission.
export function useOrgPermission(permissions: OrgPermissionRequest) {
  const { data } = useQuery(organizationContextQueryOptions());
  return data ? hasOrgPermission(data.role, permissions) : true;
}

/** The member opens only the projects picked for them. Behind an Every App
 *  gateway there are no picks, so every member there opens every project. */
export function useIsLimitedToPickedProjects() {
  const canOpenAllProjects = useOrgPermission({ project: ["accessAll"] });
  return !canOpenAllProjects && usesBetterAuthClient();
}

export function useCanManageBilling() {
  return useOrgPermission({ billing: ["manage"] });
}
