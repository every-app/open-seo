import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { z } from "zod";
import { NameSection } from "@/client/features/settings/NameSection";
import { organizationContextQueryOptions } from "@/client/features/team/organizationQueries";
import { authClient } from "@/lib/auth-client";
import { hasOrgPermission } from "@/lib/org-permissions";

const nameSchema = z.string().trim().min(1, "Enter an organization name.");

/** The active organization's name, for owners and admins to change. */
export function OrganizationNameSection() {
  const queryClient = useQueryClient();
  const { data } = useQuery(organizationContextQueryOptions());
  if (!data || !hasOrgPermission(data.role, { organization: ["update"] })) {
    return null;
  }
  const { organizationId } = data;
  return (
    <NameSection
      // key resets the form when switching organizations
      key={organizationId}
      title="Organization"
      name={data.organizationName}
      schema={nameSchema}
      onSave={async (name) => {
        const result = await authClient.organization.update({
          organizationId,
          data: { name },
        });
        if (result.error) {
          throw new Error(
            result.error.message || "Failed to rename the organization",
          );
        }
        await queryClient.invalidateQueries({
          queryKey: organizationContextQueryOptions().queryKey,
        });
        toast.success("Organization renamed");
      }}
    />
  );
}
