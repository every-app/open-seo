import { env } from "cloudflare:workers";
import { sendTransactionalEmail } from "@/shared/transactional-email";

// Account recovery is only offered when we can warn the owner by email.
export const hasTransactionalEmail = () =>
  typeof env.TRANSACTIONAL_EMAIL?.send === "function";

export function sendHostedVerificationEmail({
  email,
  confirmationUrl,
}: {
  email: string;
  confirmationUrl: string;
}) {
  return sendTransactionalEmail(env.TRANSACTIONAL_EMAIL, email, {
    subject: "Verify your email for OpenSEO",
    preview: "Finish setting up your OpenSEO account.",
    heading: "Welcome to OpenSEO",
    body: "Verify your email address to finish setting up your account.",
    action: { label: "Verify email", url: confirmationUrl },
    note: "If you didn’t sign up, you can ignore this email.",
  });
}

export function sendHostedPasswordResetEmail({
  email,
  resetUrl,
}: {
  email: string;
  resetUrl: string;
}) {
  return sendTransactionalEmail(env.TRANSACTIONAL_EMAIL, email, {
    subject: "Reset your OpenSEO password",
    heading: "Reset your password",
    body: "Use this link within the next hour to choose a new password for OpenSEO.",
    action: { label: "Reset password", url: resetUrl },
    note: "If you didn’t request a reset, you can ignore this email. Your password won’t change.",
  });
}

export function sendHostedInvitationEmail({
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
  const inviter =
    inviterName === inviterEmail
      ? inviterEmail
      : `${inviterName} (${inviterEmail})`;
  return sendTransactionalEmail(env.TRANSACTIONAL_EMAIL, email, {
    subject: `You’re invited to join ${organizationName.replace(/\s+/g, " ").trim()} on OpenSEO`,
    heading: "You’re invited to OpenSEO",
    body: `${inviter} invited you to join ${organizationName}.`,
    action: { label: "Accept invitation", url: inviteUrl },
    note: "If you don’t recognize the invitation, you can ignore this email.",
  });
}

export async function sendAccountDeletionScheduledEmail({
  email,
  deletionDate,
}: {
  email: string;
  deletionDate: string;
}) {
  await sendTransactionalEmail(env.TRANSACTIONAL_EMAIL, email, {
    subject: "Your OpenSEO account is scheduled for deletion",
    heading: "Account deletion scheduled",
    body: `We’ll delete your OpenSEO account on ${deletionDate}. To cancel, sign in and choose “Keep my account” at least an hour before deletion.`,
    action: {
      label: "Sign in to OpenSEO",
      url: new URL("/sign-in", env.BETTER_AUTH_URL).href,
    },
    note: "If you didn’t request this, contact support@openseo.so right away.",
  });
}

export async function sendAccountKeptEmail(email: string) {
  await sendTransactionalEmail(env.TRANSACTIONAL_EMAIL, email, {
    subject: "Your OpenSEO account deletion was canceled",
    heading: "Account deletion canceled",
    body: "Someone signed in or contacted support to keep your account. Your API keys, AI connections, plan renewal and auto-reload are still off. Set up anything you want to use again.",
    note: "If this wasn’t you, reset your password now to sign everyone out. Change your Google or ChatGPT password too if you use it to sign in. You can request deletion again in Settings or email support@openseo.so.",
    action: {
      label: "Reset password",
      url: new URL("/forgot-password", env.BETTER_AUTH_URL).href,
    },
    secondary: {
      label: "Open settings",
      url: new URL("/settings", env.BETTER_AUTH_URL).href,
    },
  });
}
