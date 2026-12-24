---
title: "Teams"
description: "Invite teammates to your OpenSEO organization, limit them to specific projects, and what owners, admins and members can do."
---

Your OpenSEO account comes with an organization. Everyone you invite to it spends from the same credits, and opens every project or only the ones you pick. There's no per-seat fee.

## What your team shares

- **Projects:** everything in a project, including saved keywords, rank tracking, site audits, AI visibility tracking, and reports.
- **Plan and credits:** one plan and one credit balance for the whole organization.
- **Google connections:** a project's Search Console or Analytics connection works for everyone, but it uses the Google account of whoever connected it. If that person leaves the organization, the connection is removed.

API keys and agent connections are personal. Each teammate connects their own agent.

For client work, keep one organization and add each client's site as its own project. To bring in someone who should only see one client, invite them to that project alone.

## Invite a teammate

1. Open **Settings** and choose the **Organization** tab.
2. Click **Invite teammate**.
3. Enter their email.
4. Under **Role**, choose **Admin** for every project or **Member** for selected projects.
5. For a member, choose **Full access** or **Read only** under **Scope**, then select their projects. The same scope applies to all selected projects. **Select all** includes only current projects.
6. Click **Send invite**.

They get an email with a link that expires in 7 days.

Pending invitations show in the Members list with their expiry date and the projects they'll open. Use the row's menu to **Resend invitation**, which sends a new link with the same access, or **Cancel invitation**.

If the email doesn't arrive, ask them to check spam and any quarantine their company's email filter uses, then resend it. You can send up to 50 invitation emails a day per organization.

## Accept an invitation

Open the link from the email and click **Accept invitation**. If you're signed out, choose **Create account** or **Sign in** first; you come back to the invitation afterwards.

The invitation only works for the email address it was sent to. If you're signed in with a different address, you see "Invitation unavailable"; choose **Use a different account** and sign in with the invited address.

## Roles

| Role   | What they can do                                                                                                                                                                                                                                                                                           |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owner  | Everything, including billing: the plan, buying credits, auto-reload, and invoices. Each organization has one owner.                                                                                                                                                                                       |
| Admin  | Everything in every project except billing: create, archive, and delete projects, delete audits, connect and disconnect Search Console and Analytics, and invite and remove teammates.                                                                                                                     |
| Member (Full access) | Only the projects picked for them, in the app and through their agents and API keys. Inside those projects they run research and use the data, including Search Console and Analytics. They can't create or delete projects or audits, connect Search Console or Analytics, or manage billing or the team. |
| Member (Read only) | View and export existing results and reports in selected projects. They can’t change project data, run checks, spend credits, create public links, or use Agent, MCP, or API keys in this organization. |

To change a member’s scope, change their projects, or make them an admin, choose **Edit access** in their row menu. The change applies straight away, including when their agents next call a tool.

## Remove a teammate or transfer ownership

- **Remove member:** open the teammate's row menu in the Members list. They lose access straight away, their agents and API keys stop working in this organization, and Search Console and Analytics connections made with their Google account are disconnected.
- **Transfer ownership:** the owner can open a teammate's row menu and choose **Transfer ownership**. The new owner manages billing, and you become an admin.

There's no button to leave an organization. Ask the owner or an admin to remove you.

## Switch organizations

If you belong to more than one organization, click your email at the bottom of the sidebar and pick one under **Organization**. OpenSEO remembers your choice the next time you sign in. You can't create extra organizations; you join them by invitation.

## Agents in an organization

An agent connection works in the organization that was active when you approved it. If you belong to more than one, the approval page has a **Workspace** picker. To use your agent in a different organization, connect it again and pick that one. API keys work in the organization that was active when you created them. See [Workspaces and revoking access](/docs/mcp#workspaces-and-revoking-access).

## Deleting your account

You can't delete your account while you own an organization that has other members. Transfer ownership or remove them first. An organization where you're the only member is deleted with your account, and its plan is cancelled.

## Self-hosting

- **Password sign-in** (the default for Docker and Cloudflare): invitations work, but no email is sent. OpenSEO copies the invitation link so you can send it yourself. People can't sign up without one.
- **Cloudflare Access:** everyone shares one organization, and there's no Organization tab. To add someone, add their email to `ACCESS_ALLOWED_EMAILS` and redeploy. See [Cloudflare](/docs/self-hosting/cloudflare).
