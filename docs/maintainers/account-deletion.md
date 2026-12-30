# Account deletion

Hosted users delete their own accounts from **Settings → Personal → Delete
account**. There is no operator script: the production Worker already holds
the keys every step needs, so no production secret has to leave Cloudflare.
Self-hosted and Every App deployments don't offer it; their operators own the
accounts.

## Requesting

The button first opens an alert that lists every project that goes with the
account, archived ones included. Each loss has to be acknowledged before the
flow goes on to the sign-in check and the typed email.

The request is refused unless:

- the user signed in within the last 15 minutes and types their email;
- they own no workspace that has other members (remove them first, or ask
  support to hand the workspace to one of them).

On the workspaces that go with the account, the request cancels a renewing
paid plan at the end of its period (the credits last until then) and turns
auto-reload off, before the request row is written. The page warns about both
before the button.

It also voids those workspaces' unpaid plan invoices, whether or not the plan
was already canceled. Otherwise Stripe keeps retrying the card of someone who
can no longer sign in to fix it. Voiding moves no money, and Autumn refuses it
for a paid invoice. Top-up invoices and workspaces that stay are left alone.

- **The plan ends at once** when its latest invoice is unpaid. A void clears
  "past due", so the plan would otherwise run on, credits included, for a month
  nobody paid for.
- **A void that fails doesn't stop the deletion.** PostHog error tracking gets
  the failure (`source: account_deletion_billing`, with the Autumn customer in
  `customer_id`). In Autumn, void that customer's open plan invoice by hand. If
  the plan still runs unpaid, end it immediately without proration.

A request writes an `account_deletion_requests` row with a date 14 days out,
and in the same batch deletes the user's sessions, API keys, and pending
invitations into their solo workspaces. MCP OAuth grants are removed from KV.
The user gets a Loops confirmation email (`LOOPS_TRANSACTIONAL_ACCOUNT_DELETION_ID`,
data variable `deletionDate`) and every later sign-in, password or Google,
fails with a message naming the date.

## Keeping the account

This is on only while `LOOPS_TRANSACTIONAL_ACCOUNT_KEPT_ID` is set. Without
it, a refused sign-in says to email support, as before: that email is the
owner's only warning when someone else signs in and keeps the account.

A person who changes their mind signs in as usual. The refusal, on the sign-in
page or on `/auth-error` after Google or ChatGPT, shows **Keep my account**.

The refused sign-in has already proved who they are, so it sets a 10-minute
HttpOnly cookie holding a signed user id and the request's exact
`requested_at`. The button posts to `/api/auth/keep-account`, which reads the
cookie and deletes that one request, so an old cookie can't undo a later one.
It refuses when the erasure is less than an hour away, or was already tried:
a failed erasure may have removed part of the account.

What the request ended stays ended: API keys, MCP OAuth grants, and, in the
workspaces that were going to be deleted, pending invitations, plan renewal,
and auto-reload. The page lists them. While a canceled plan still runs, its
owner can bring it back in the Stripe portal: **Manage subscription**, the
plan, **Reactivate plan**. A plan that ended because its renewal was unpaid
can't be reactivated: they are on the free plan, owe nothing, and choose a plan
again.

The owner then gets the email. A failed send is reported to PostHog error
tracking (`source: account_deletion_email`) and doesn't undo anything.

If someone writes in because the button said it was too late, look at the
request before touching it. Before the erasure has started, deleting their row
from `account_deletion_requests` still keeps the account. After a failed
erasure, part of it is already gone.

## Staff site

Someone who asks by email is handled on our staff's own address
(`STAFF_HOST`, `src/server/features/staff`). It is the same Worker as the app,
behind Cloudflare Access. That address serves nothing else, and the staff tools
answer on no other address.

- **Pages:** find an account by the email it signs in with; see its workspaces,
  their billing and a pending deletion; then restore or delete it.
- **Restore** undoes the deletion request on the page, under the same limits as
  **Keep my account**, and sends the same email. Until that email is set up, or
  if it fails, the page and the tool say so: tell the person yourself.
- **Delete** does what the settings page does, without the typed email and fresh
  sign-in: same refusals, same 14-day wait, same email to the person. Check
  first that the request came from the account's own address.
- **`/mcp`:** the same for an AI client: `find_account`, `restore_account` and
  `delete_account`. Deleting takes the account's id and its email, and both must
  match.

An AI client acts as the person who connected it. The server tells it to wait
for that person's yes to each change and marks deleting as destructive, but
can't check that anyone was asked: that is the AI client's approval prompt. The
14-day wait and the email to the customer limit a mistake. The pages have no
JavaScript, and both they and `/mcp` refuse requests from any other origin.

The Worker's logs name the staff member and the account id before and after each
change: search for `[staff]`.

How to turn it on is in
[production-deployment.md](production-deployment.md#staff-site).

## Erasing

The daily cron (`17 3 * * *`, hosted only) erases accounts whose date has
passed, oldest first, for up to five minutes a day. For each one, in order:

1. Delete the Autumn customer of each solo workspace and its Stripe customer.
2. Erase Cloudflare state: stop running Workflows, revoke Google grants, and
   delete chat and audit Durable Objects, R2 audit payloads and cached data,
   KV progress and referral keys, and MCP OAuth grants.
3. Delete the PostHog person and queue deletion of their events and session
   recordings.
4. Delete the Loops contact, by user id and by email, and the review
   invitation data Trustpilot holds for the email (skipped where Trustpilot
   isn't configured).
5. In one database batch: delete the user and their solo workspaces (project
   data cascades), delete their Google connections and API keys, and
   re-attribute audits, reports, and report templates they created in shared
   workspaces to `gdpr-deleted-user`, revoking share links on those reports.

Every step is safe to repeat, and the database goes last, so a failed run is
finished by a later one. A failed account's date moves one day later, which
puts it behind the rest of the queue. A Google account another OpenSEO user
has also connected isn't revoked, since revoking it would end their grant
too. A failure is reported to PostHog error tracking
(`source: account_deletion`); a request still waiting three days after its
original date reports `ACCOUNT_DELETION_OVERDUE`.

## Monitoring

PostHog gets `account_deletion:requested`, `account_deletion:kept` and
`account_deletion:completed` under the fixed distinct id `account-deletion`:
the person's own record is deleted with their account, and would take the
counts with it. A weekly trend of the three shows how many people asked, how
many changed their mind, and whether the queue keeps up.

## Configuration

| Name                                      | Kind   | Purpose                                     |
| ----------------------------------------- | ------ | ------------------------------------------- |
| `LOOPS_TRANSACTIONAL_ACCOUNT_DELETION_ID` | var    | Confirmation email template                 |
| `LOOPS_TRANSACTIONAL_ACCOUNT_KEPT_ID`     | var    | Optional; turns "Keep my account" on        |
| `POSTHOG_PROJECT_ID`                      | var    | Project the person is deleted from          |
| `POSTHOG_HOST`                            | var    | Existing ingestion host; now required       |
| `POSTHOG_ACCOUNT_DELETION_API_KEY`        | secret | Personal API key with person read and write |
| `POSTHOG_API_HOST`                        | var    | Optional; PostHog app host behind a proxy   |

The PostHog API host is derived from `POSTHOG_HOST` when that is PostHog Cloud
(`us.i.posthog.com` becomes `us.posthog.com`, and the same for `eu`). When
`POSTHOG_HOST` is a reverse proxy, the deletion calls skip it, so the personal
API key never passes through the proxy: they go to `POSTHOG_API_HOST`, or to
`https://us.posthog.com` when that is unset. Set `POSTHOG_API_HOST` to
`https://eu.posthog.com` for an EU project behind a proxy. `LOOPS_API_KEY` and `AUTUMN_SECRET_KEY` are the existing
production keys.

Deleting a person takes a personal API key: PostHog's project secret API keys
don't offer the person scopes. Limit the key to `person:read` and
`person:write` on the production project only. It belongs to whoever created
it and stops working if they leave the PostHog organization, so create it
from an account that stays.

### Setting it up in GitHub

The production deploy workflow refuses to run while a required one is missing,
so set them before merging the change that requires them. Everything lives on
the `production` environment of the repository.

1. In Loops, create a transactional email for the confirmation. It receives
   one data variable, `deletionDate` (already formatted, e.g. "November 16,
   2026"), and should say the account is deleted on that date and to email
   support@openseo.so to keep it. Publish it and copy its ID.
2. In PostHog, open **Settings → Personal API keys → Create key**. Choose
   **Projects: production project**, scopes `person:read` and `person:write`,
   and copy the key. The project ID is the number in the project's URL.
3. Set them:

   ```sh
   gh variable set LOOPS_TRANSACTIONAL_ACCOUNT_DELETION_ID --env production --body '<loops id>'
   gh variable set POSTHOG_PROJECT_ID --env production --body '<project id>'
   gh secret set POSTHOG_ACCOUNT_DELETION_API_KEY --env production   # paste when prompted
   gh variable list --env production | grep POSTHOG_HOST     # must already be set
   ```

4. Make sure the production bucket expires Prompt Explorer's cached answers.
   Erasure doesn't delete them; it relies on this rule clearing them before
   the 14-day wait ends. Run with a wrangler login on the production account:

   ```sh
   wrangler r2 bucket lifecycle list open-seo
   wrangler r2 bucket lifecycle add open-seo prompt-cache-expiry \
     "dataforseo-cache/ai-search:prompt-response:" --expire-days 7
   ```

   Production already has `dataforseo-cache-expiry` (7 days on all of
   `dataforseo-cache/`), which covers it; the `add` is only for a bucket
   without that rule. Keep any such rule at 14 days or less.

5. Remove the secret the old erasure script used:

   ```sh
   gh secret delete GDPR_ERASURE_SECRET --env production
   ```

6. Merge and run the deploy. Its first step lists any name still missing.
   Afterwards, `account_deletion:*` events in PostHog confirm requests work;
   the first erasure runs on the cron 14 days after the first request.

### Turning on "Keep my account"

1. Create a second transactional email in Loops with the text below. It takes
   no data variables. Publish it, set its ID, and run the deploy:

   ```sh
   gh variable set LOOPS_TRANSACTIONAL_ACCOUNT_KEPT_ID --env production --body '<loops id>'
   ```

2. After the deploy, change the confirmation email: to keep the account, sign
   in at https://app.openseo.so/sign-in and click **Keep my account**.
3. Then publish the website docs that mention the button. They go live as soon
   as they reach `main`, so not before the deploy.

Subject:

> We kept your OpenSEO account

Body:

> Hi,
>
> Your OpenSEO account was scheduled to be deleted. It won't be deleted now:
> someone signed in and clicked "Keep my account", or asked our support team to
> keep it.
>
> **If that was you,** you can sign in again. API keys, AI connections, plan renewal
> and auto-reload were turned off when you asked us to delete the account. Set
> up again any you still want.
>
> **If it wasn't you,** someone else may be able to sign in to your account. Do
> this now:
>
> 1. Set a new password: https://app.openseo.so/forgot-password. This signs
>    everyone out of the account.
> 2. If you use Google or ChatGPT to sign in, change that password too.
> 3. Sign in and delete the account again under Settings, Delete account:
>    https://app.openseo.so/settings
>
> Need help? Email support@openseo.so.

## What is kept

- Reports, templates, and audits the user created in a workspace that
  outlives them, with the attribution wiped.
- The Dub referral customer record, which holds only a pseudonymous id.
- PostHog event deletion runs asynchronously after the request.
- Completed Workflow state and Workers logs expire under the Cloudflare
  account's retention. Prompt Explorer's cached answers expire under the
  bucket's lifecycle rule (step 4 above), which must stay configured.
- Database backups and billing records kept for tax, fraud, or legal reasons
  expire under their own retention.
