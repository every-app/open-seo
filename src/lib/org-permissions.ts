import { createAccessControl } from "better-auth/plugins/access";
import {
  adminAc,
  defaultStatements,
  memberAc,
  ownerAc,
} from "better-auth/plugins/organization/access";

// App-level resources layered on top of better-auth's built-in org statements
// (organization/member/invitation management, which the plugin's own endpoints
// already enforce). Spreading defaultStatements is required — a custom
// statement object otherwise REPLACES the built-in catalog and every plugin
// permission check fails.
const statement = {
  ...defaultStatements,
  // Subscribe, top-ups, Stripe portal, cancel. Owner-only.
  billing: ["manage"],
  // work: edit projects, run research and use agents within accessible projects.
  // accessAll: open every project in the organization. Without it, a member
  // opens only the projects picked for them (member_projects).
  project: ["create", "delete", "accessAll", "work"],
  // GSC/GA4 connect, re-point, disconnect.
  integration: ["manage"],
} as const;

export const orgAccessControl = createAccessControl(statement);

export const orgRoles = {
  owner: orgAccessControl.newRole({
    ...ownerAc.statements,
    billing: ["manage"],
    project: ["create", "delete", "accessAll", "work"],
    integration: ["manage"],
  }),
  admin: orgAccessControl.newRole({
    ...adminAc.statements,
    project: ["create", "delete", "accessAll", "work"],
    integration: ["manage"],
  }),
  // A teammate picked for specific projects: full research access inside
  // them, but no managing the org, billing, projects, or integrations.
  member: orgAccessControl.newRole({
    ...memberAc.statements,
    project: ["work"],
  }),
  viewer: orgAccessControl.newRole({
    ...memberAc.statements,
  }),
};

export type OrgPermissionRequest = Partial<{
  [K in keyof typeof statement]: Array<(typeof statement)[K][number]>;
}>;

const roleByName = new Map<string, (typeof orgRoles)[keyof typeof orgRoles]>(
  Object.entries(orgRoles),
);

// better-auth stores multiple roles as one comma-separated string and ORs
// permission checks across them; mirror that here. Unknown role names fail
// closed.
export function hasOrgPermission(
  role: string,
  permissions: OrgPermissionRequest,
): boolean {
  return role.split(",").some((name) => {
    const candidate = roleByName.get(name.trim());
    return candidate ? candidate.authorize(permissions).success : false;
  });
}

export function canWorkInProjects(role: string) {
  return hasOrgPermission(role, { project: ["work"] });
}
