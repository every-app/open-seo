import { renderToStaticMarkup } from "react-dom/server";
import { formatDeletionDate } from "@/shared/account-deletion";
import type { StaffAccountService } from "./StaffAccountService";

// Static HTML like a shared report's page (sharePage.tsx), and no JavaScript
// at all: the app's root shell would bring the customer app's sign-in and
// analytics to pages about customers. JSX, so React escapes what they typed.

type Account = Awaited<ReturnType<typeof StaffAccountService.read>>;
type Workspace = Account["workspaces"][number];

// The app's light and dark palettes (app.css). Dark follows the OS.
const STYLES = `
:root{color-scheme:light dark;--bg:oklch(95.5% 0 0);--surface:oklch(100% 0 0);--border:oklch(92% 0 0);--input:oklch(82% 0 0);--text:oklch(20% 0 0);--muted:oklch(20% 0 0 / .6);--primary:oklch(50% 0.12 262);--bad:oklch(51% 0.2 25);--good:oklch(48% 0.15 145)}
@media (prefers-color-scheme:dark){:root{--bg:oklch(18% 0 0);--surface:oklch(23% 0 0);--border:oklch(30% 0 0);--input:oklch(38% 0 0);--text:oklch(92% 0 0);--muted:oklch(92% 0 0 / .6);--primary:oklch(66% 0.12 262);--bad:oklch(65% 0.19 25);--good:oklch(70% 0.15 145)}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:14px/20px ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 16px;max-width:672px;margin:0 auto;padding:16px 16px 0;color:var(--muted)}
header a{color:inherit}
header a.home{color:var(--text);font-weight:600;text-decoration:none}
main{display:grid;gap:16px;max-width:672px;margin:0 auto;padding:32px 16px 64px}
h1,h2,h3,p,dl,dd{margin:0;overflow-wrap:anywhere}
h1{font-size:24px;line-height:32px;letter-spacing:-.02em}
h2{margin-top:8px;font-size:16px}
h3{margin-bottom:12px;font-size:14px}
.muted{color:var(--muted)}
.card,.notice{padding:16px 20px;border:1px solid var(--border);border-radius:12px;background:var(--surface)}
.notice.bad{border-color:var(--bad)}
.notice.good{border-color:var(--good)}
dl{display:grid;grid-template-columns:minmax(96px,144px) 1fr;gap:8px 16px}
dl>div{display:contents}
dt{color:var(--muted)}
form.find{display:flex;gap:8px}
input[type=email]{flex:1;min-width:0;height:40px;padding:0 12px;border:1px solid var(--input);border-radius:8px;background:var(--surface);color:inherit;font:inherit;font-size:16px}
button{height:40px;padding:0 16px;border:1px solid var(--input);border-radius:8px;background:var(--surface);color:inherit;font:inherit;font-weight:600;cursor:pointer}
button:hover{filter:brightness(.95)}
:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
button.primary,button.danger{border-color:transparent;background:var(--primary);color:#fff}
button.danger{background:oklch(51% 0.2 25)}
.actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:20px}
[popover]{width:min(440px,calc(100vw - 32px));margin:auto;padding:24px;border:1px solid var(--border);border-radius:12px;background:var(--surface);color:inherit}
[popover]::backdrop{background:oklch(0% 0 0 / .5)}
[popover] h2{margin:0 0 8px}
`;

const CSP = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "img-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

export function staffPageResponse(page: React.ReactElement, status = 200) {
  return new Response(`<!doctype html>${renderToStaticMarkup(page)}`, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": CSP,
      "Cache-Control": "no-store",
      "Referrer-Policy": "same-origin",
      "Strict-Transport-Security": "max-age=31536000",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function Document({
  staff,
  title,
  children,
}: {
  staff: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{`${title} - OpenSEO staff`}</title>
        <link rel="icon" href="/favicon.ico" />
        <style dangerouslySetInnerHTML={{ __html: STYLES }} />
      </head>
      <body>
        <header>
          <a className="home" href="/">
            OpenSEO staff
          </a>
          <span>
            {staff} · <a href="/cdn-cgi/access/logout">Sign out</a>
          </span>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}

const Failure = ({ children }: { children?: string }) =>
  children ? (
    <p className="notice bad" role="alert">
      {children}
    </p>
  ) : null;

export function FindPage({
  staff,
  email,
  error,
}: {
  staff: string;
  email?: string;
  error?: string;
}) {
  return (
    <Document staff={staff} title="Find an account">
      <h1>Find an account</h1>
      <p className="muted">
        Look up a customer by the email they sign in with.
      </p>
      <form className="find" method="post" action="/">
        <input
          type="email"
          name="email"
          aria-label="Email"
          placeholder="name@example.com"
          defaultValue={email}
          autoComplete="off"
          autoFocus
          required
        />
        <button className="primary">Find</button>
      </form>
      <Failure>{error}</Failure>
    </Document>
  );
}

export function AccountPage({
  staff,
  account,
  restored,
  error,
}: {
  staff: string;
  account: Account;
  /** "emailed" when they got the email about it. */
  restored?: string | null;
  error?: string;
}) {
  const { user, pendingDeletion, workspaces } = account;
  return (
    <Document staff={staff} title="Account">
      <div>
        <h1>{user.name || user.email}</h1>
        <p className="muted">{user.email}</p>
      </div>
      <Failure>{error}</Failure>
      {restored ? (
        <p className="notice good" role="status">
          {restored === "emailed"
            ? "Restored. We emailed them that they can sign in again."
            : "Restored. They got no email, so tell them they can sign in again."}
        </p>
      ) : null}
      {pendingDeletion ? (
        <p className="notice bad" role="status">
          Deletion was requested on{" "}
          {formatDeletionDate(pendingDeletion.requestedAt)}. The account is
          erased on {formatDeletionDate(pendingDeletion.deleteAfter)}.
        </p>
      ) : null}
      <Facts
        items={[
          [
            "Signs in with",
            user.signInMethods.map(signInName).join(", ") || "Nothing",
          ],
          ["Email verified", user.emailVerified ? "Yes" : "No"],
          ["Joined", formatDeletionDate(user.createdAt)],
          ["Account ID", user.id],
        ]}
      />
      <h2>Workspaces</h2>
      {workspaces.map((workspace) => (
        <Facts
          key={workspace.id}
          title={workspace.name}
          items={workspaceFacts(workspace)}
        />
      ))}
      {workspaces.length ? null : <p className="muted">None.</p>}
      <Change account={account} />
    </Document>
  );
}

function Facts({
  title,
  items,
}: {
  title?: string;
  items: [label: string, value: string][];
}) {
  return (
    <section className="card">
      {title ? <h3>{title}</h3> : null}
      <dl>
        {items.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const SIGN_IN_NAMES: Record<string, string> = {
  credential: "Password",
  google: "Google",
  chatgpt: "ChatGPT",
};
const signInName = (method: string) => SIGN_IN_NAMES[method] ?? method;

function workspaceFacts(workspace: Workspace): [string, string][] {
  const { role, owner, memberCount, projects, billing } = workspace;
  const projectNames = projects.map(
    ({ name, domain, archived }) =>
      `${domain ?? name}${archived ? " (archived)" : ""}`,
  );
  return [
    ["Their role", role],
    ...(role === "owner"
      ? []
      : [["Owner", owner ?? "Nobody"] as [string, string]]),
    ["Members", String(memberCount)],
    ["Projects", projectNames.join(", ") || "None"],
    [
      "Plans",
      billing
        ? billing.plans.map(planText).join("; ") || "None"
        : "No billing record",
    ],
    ["Auto-reload", billing?.autoReload ? "On" : "Off"],
    ["Workspace ID", workspace.id],
  ];
}

function planText(plan: NonNullable<Workspace["billing"]>["plans"][number]) {
  const until =
    plan.periodEnd &&
    `${plan.canceledAt ? "ends" : "renews"} ${formatDeletionDate(plan.periodEnd)}`;
  return [plan.planId, plan.status, plan.pastDue && "past due", until]
    .filter(Boolean)
    .join(", ");
}

/** The one change that fits: restore a pending deletion, or delete. */
function Change({
  account: { user, pendingDeletion, workspaces },
}: {
  account: Account;
}) {
  const shared = workspaces.filter(
    ({ role, memberCount }) => role === "owner" && memberCount > 1,
  );
  if (!pendingDeletion && shared.length) {
    return (
      <p className="muted">
        This account can&apos;t be deleted: it owns{" "}
        {shared.map(({ name }) => name).join(", ")}, which other people use.
        They have to hand it over or remove the others first.
      </p>
    );
  }
  const change = pendingDeletion
    ? {
        path: "restore",
        style: "primary",
        action: "Restore account",
        title: `Restore ${user.email}?`,
        effect:
          "They can sign in again right away. Their API keys, AI connections, plan renewal and auto-reload stay off.",
      }
    : {
        path: "delete",
        style: "danger",
        action: "Delete account",
        title: `Delete ${user.email}?`,
        effect:
          "Only when they asked from this address. They are signed out now and get an email with the date. Their plan stops renewing, or ends now if its renewal is unpaid, and that invoice is voided. The account is erased in 14 days. You can restore it until an hour before that.",
      };
  return (
    <>
      <div>
        <button className={change.style} popoverTarget="confirm">
          {change.action}
        </button>
      </div>
      <div id="confirm" popover="auto" role="dialog" aria-labelledby="ask">
        <h2 id="ask">{change.title}</h2>
        <p className="muted">{change.effect}</p>
        <form method="post" action={`/accounts/${user.id}/${change.path}`}>
          {pendingDeletion ? (
            <input
              type="hidden"
              name="requestedAt"
              value={pendingDeletion.requestedAt}
            />
          ) : null}
          <div className="actions">
            <button
              type="button"
              popoverTarget="confirm"
              popoverTargetAction="hide"
            >
              Cancel
            </button>
            <button className={change.style}>{change.action}</button>
          </div>
        </form>
      </div>
    </>
  );
}
