# 0011 — Multi-user organizations

Decisions behind PR #473 (multi-user organizations). Hosted mode only; self-host
never mounts the organization endpoints and delegated identities resolve as
implicit owners.

## Roles

Better Auth access control with three app statements on top of the built-ins
(`src/lib/org-permissions.ts`):

- `billing:manage` — **owner only** (subscribe, top-up, portal, cancel).
- `project:create/delete/accessAll` and `integration:manage` (GSC/GA4
  connect, disconnect) — owner + admin.
- **Invitees are admins or members.** An admin opens every project and
  manages the team; a member opens only the projects picked for them and
  manages nothing. `beforeCreateInvitation` refuses every other role,
  including owner (an owner minting a second owner and leaving would re-mint a
  fresh org + free grant at next sign-in).

Roles are resolved from the member row per request and never baked into
sessions or tokens.

## Project access

The product asks one question: does this teammate open every project, or only
some? There is no per-project role. "Every project" is the `admin` role and
"only some" is the `member` role plus a row per project in `member_projects`
(a pending invitation keeps its picks in `invitation_projects` until it is
accepted).

- **Why not a restricted admin.** better-auth authorizes its own
  organization endpoints (invite, remove, change role) by role alone. An admin
  restricted to one project could still call those endpoints directly and
  invite an unrestricted second account. The `member` role has none of those
  permissions, so the restriction needs no extra hooks to hold.
- **Roles change in one place.** better-auth's update-member-role endpoint
  refuses every change. Access changes go through a server function that
  writes the role and the picked projects together, and ownership moves
  through Transfer ownership.
- **One check.** `getAccessibleProject` is the canonical project-access path:
  owners and admins (`project:accessAll`) see the organization's projects; a
  member sees the projects joined to their member row. Every project-scoped
  web server function (ensure-user), every project-scoped MCP tool
  (`withMcpProjectAuth`), the chat socket and its per-turn check, and the
  project list go through it, so unpicking a project revokes it on the next
  request, including for credentials and open chats.
- **Org-wide reads** either drop for members or are filtered to their
  projects: the usage breakdown names every project and is admin-only;
  crawler-access signatures are filtered to the member's projects.
- **No implicit project.** The project list creates a Default project when an
  organization has none; it never does that for a member, who sees an empty
  state instead.
- **Behind Cloudflare Access** everyone is an owner of one shared organization
  unless `ACCESS_OWNER_EMAILS` names the owners. Then anyone else gets a member
  row with no projects on their first request, because Access only reveals a
  person's id once they sign in. Access decides who gets in, so this mode has
  no invitations, removal or ownership transfer.
- **Behind an Every App gateway** there are no member rows to pick projects
  from, so the gateway's members keep every project.

## Membership invariants

- Every user has at least one org once they use the app; org resolution
  (`resolveActiveHostedOrganization`) creates a default organization on demand.
- **Invitations are the only path to multi-org membership**: users cannot
  create additional orgs (`allowUserToCreateOrganization: false`) and cannot
  delete orgs (`disableOrganizationDeletion: true` — deletion cascades all
  data and would re-mint free-plan grants; it stays a support action).
- **Invite sign-ups get no personal organization.** The session-create hook
  (`resolveSignInHostedOrganization`) defers default-organization creation for a
  membership-less user with a pending invitation, so they land in exactly the
  inviter's org. Abandoned/declined invites self-heal: the request path still
  creates a organization on the next app visit. Existing users keep their
  organization and simply gain the new org.
- Active org = `user.lastActiveOrganizationId` (validated against a live
  membership) → newest membership → create default. The column is
  load-bearing for the organization switcher and deliberately NOT a better-auth
  `userAdditionalFields` field (it must not be user-writable via
  `/update-user`).

## Authorization

- Every request re-validates the member row; removing a member revokes access
  on their next request, including MCP credentials (per-request membership
  check in the transport, role stamped per request).
- **MCP credentials are bound to one organization.** An OAuth grant is bound
  to the org active at consent and an API key to the org active when it was
  created; project-scoped tools authorize the project against that org and
  bill it. Losing that membership kills the credential; it is never rebound
  to another org the user belongs to. See
  [0017 — MCP credential scope](./0017-mcp-credential-scope.md).

## Invitations

- 7-day expiry; re-invite of a pending address re-mails the same link with a
  refreshed expiry (the Team UI's Resend).
- The invite email is sent by the `sendTeamInvitation` server function, NOT
  better-auth's `sendInvitationEmail` callback — better-auth swallows throws
  from that callback, so a failed send would read as "sent". Send failures
  fail the call visibly; the pending row stays for retry. Consequence: the
  raw `/api/auth/organization/invite-member` endpoint creates pending rows
  but emails nobody.
- Abuse bounds: 20 pending invitations per org (better-auth
  `invitationLimit`) plus KV daily send counters — 5 sends/address, 50/org
  (`src/server/auth/invitation-send-limit.ts`). In-memory rate limiting is a
  per-isolate no-op on Workers; KV is the only counter that holds.
- Accepting works signed-out through sign-up + email verification and back;
  accept sets the active org and skips first-run onboarding (which would
  spend org credits and overwrite the shared project's domain).
- Free-plan audit quota is counted per organization, not per user.

## Accepted residuals

- Onboarding completion is stored per user, so an invitee's later personal
  organization starts empty with no onboarding.
- `resolveHostedContext` runs twice on owner-only Autumn mutations.
- KV send counters race under concurrency — they are abuse bounds, not exact
  quotas.

## Future (explicitly deferred)

- Roles tighter than member (a read-only viewer), and per-project roles.
- Intentional multi-org creation, org deletion flow, seats.
