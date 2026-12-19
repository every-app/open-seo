// Historical MCP placeholders must never sign in or receive email.
const GUEST_EMAIL_DOMAIN = "guest.openseo.invalid";

export function isGuestEmail(email: string | null | undefined) {
  return Boolean(email?.toLowerCase().endsWith(`@${GUEST_EMAIL_DOMAIN}`));
}
