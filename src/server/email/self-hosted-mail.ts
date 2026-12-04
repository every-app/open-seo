import { env } from "cloudflare:workers";

// The standalone Docker edition sends email only when its operator sets
// SMTP_URL. Initialization then points MAIL_GATEWAY_URL at the mail gateway
// (scripts/celld/runtime/mail-gateway.mjs), which holds the SMTP credentials:
// the runtime cannot open SMTP connections itself. Every other deployment
// leaves it unset.
function getMailGateway() {
  const url: unknown = Reflect.get(env, "MAIL_GATEWAY_URL");
  const secret: unknown = Reflect.get(env, "MAIL_GATEWAY_SECRET");
  return typeof url === "string" && url && typeof secret === "string" && secret
    ? { url, secret }
    : null;
}

export function hasSelfHostedEmail() {
  return getMailGateway() !== null;
}

async function sendSelfHostedEmail(message: {
  to: string;
  subject: string;
  text: string;
}) {
  const gateway = getMailGateway();
  if (!gateway) throw new Error("Email is not configured");
  const response = await fetch(gateway.url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-mail-secret": gateway.secret,
    },
    // Names in a subject are typed by people; a line break there would be
    // refused by the gateway as a header injection, as would a very long one.
    body: JSON.stringify({
      ...message,
      subject: message.subject.replace(/\s+/g, " ").trim().slice(0, 300),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(
      `Mail gateway answered ${response.status}: ${await response.text()}`,
    );
  }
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
