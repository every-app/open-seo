import { z } from "zod";

export enum MemberScope {
  Full = "full",
  ReadOnly = "read-only",
}

// null grants Admin access. Both member scopes require a project selection.
export const projectAccessSchema = z.object({
  projectIds: z.array(z.string().min(1)).min(1).nullable(),
  scope: z.enum(MemberScope),
});

export type ProjectAccess = z.infer<typeof projectAccessSchema>;

// Editing a member and resending an invitation must preserve the same scope.
export function projectAccessFor({
  role,
  projectIds,
}: {
  role?: string | null;
  projectIds: string[] | null;
}): ProjectAccess {
  return {
    projectIds,
    scope: role === "viewer" ? MemberScope.ReadOnly : MemberScope.Full,
  };
}
