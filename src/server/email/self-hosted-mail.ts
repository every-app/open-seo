import { env } from "cloudflare:workers";

// Self-hosted installs send email only when their operator sets SMTP_URL and
// MAIL_FROM. The standalone Docker edition's runtime cannot open SMTP
// connections, so its initialization points MAIL_GATEWAY_URL at the mail
// gateway (scripts/celld/runtime/mail-gateway.mjs), which holds the SMTP
// credentials. A self-hosted Cloudflare deploy has SMTP_URL itself and sends
// over a Workers TCP socket. Every other deployment leaves both unset.
function getMailGateway() {
  const url: unknown = Reflect.get(env, "MAIL_GATEWAY_URL");
  const secret: unknown = Reflect.get(env, "MAIL_GATEWAY_SECRET");
  return typeof url === "string" && url && typeof secret === "string" && secret
    ? { url, secret }
    : null;
}

function getDirectSmtp() {
  const smtpUrl: unknown = Reflect.get(env, "SMTP_URL");
  const from: unknown = Reflect.get(env, "MAIL_FROM");
  if (typeof smtpUrl !== "string" || !smtpUrl) return null;
  if (typeof from !== "string" || !from) return null;
  if (!URL.canParse(smtpUrl)) return null;
  const url = new URL(smtpUrl);
  if (url.protocol !== "smtps:" && url.protocol !== "smtp:") return null;
  const secure = url.protocol === "smtps:";
  // "OpenSEO <seo@example.com>" or a bare address.
  const named = /^\s*"?([^"<]*?)"?\s*<([^<>\s]+)>\s*$/.exec(from);
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : secure ? 465 : 587,
    secure,
    startTls: !secure,
    credentials: url.username
      ? {
          username: decodeURIComponent(url.username),
          password: decodeURIComponent(url.password),
        }
      : undefined,
    // worker-mailer tries only the methods listed here, and none by default.
    authType: ["plain", "login"] as Array<"plain" | "login">,
    from: named
      ? { name: named[1].trim() || undefined, email: named[2] }
      : { email: from.trim() },
  };
}

export function hasSelfHostedEmail() {
  return getMailGateway() !== null || getDirectSmtp() !== null;
}

async function sendSelfHostedEmail(message: {
  to: string;
  subject: string;
  text: string;
}) {
  // Names in a subject are typed by people; a line break there would be a
  // header injection, and the gateway also refuses a very long one.
  const subject = message.subject.replace(/\s+/g, " ").trim().slice(0, 300);
  const gateway = getMailGateway();
  if (gateway) {
    const response = await fetch(gateway.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mail-secret": gateway.secret,
      },
      body: JSON.stringify({ ...message, subject }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      throw new Error(
        `Mail gateway answered ${response.status}: ${await response.text()}`,
      );
    }
    return;
  }
  const smtp = getDirectSmtp();
  if (!smtp) throw new Error("Email is not configured");
  // Loaded only here: it imports cloudflare:sockets, which the standalone
  // runtime does not provide.
  const { WorkerMailer } = await import("worker-mailer");
  const { from, ...connection } = smtp;
  await WorkerMailer.send(
    { ...connection, socketTimeoutMs: 30_000, responseTimeoutMs: 30_000 },
    { from, to: message.to, subject, text: message.text },
  );
}

export async function sendSelfHostedInvitationEmail({
  email,
  inviteUrl,
  organizationName,
  inviterName,
  inviterEmail,
}: {
  email: string;
  inviteUrl: string;
  organizationName: string;
  inviterName: string;
  inviterEmail: string;
}) {
  await sendSelfHostedEmail({
    to: email,
    subject: `${inviterName} invited you to ${organizationName} on OpenSEO`,
    text: [
      `${inviterName} (${inviterEmail}) invited you to join ${organizationName} on OpenSEO.`,
      "",
      `Accept the invitation: ${inviteUrl}`,
      "",
      "If you weren't expecting this, you can ignore this email.",
    ].join("\n"),
  });
}

export async function sendSelfHostedPasswordResetEmail({
  email,
  resetUrl,
}: {
  email: string;
  resetUrl: string;
}) {
  await sendSelfHostedEmail({
    to: email,
    subject: "Reset your OpenSEO password",
    text: [
      "Someone asked to reset the password for your OpenSEO account.",
      "",
      `Choose a new password: ${resetUrl}`,
      "",
      "The link works for one hour. If you didn't ask for this, you can ignore this email: your password stays the same.",
    ].join("\n"),
  });
}
