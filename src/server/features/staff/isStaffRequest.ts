import { isHostedAuthMode } from "@/lib/auth-mode";

/** Whether a request came to our staff's own address. Never on a self-hosted
 *  OpenSEO, whatever its settings. Reads the address the request was really
 *  sent to: anyone can write a forwarded header. */
export function isStaffRequest(
  request: Request,
  env: { AUTH_MODE?: string; STAFF_HOST?: string },
) {
  return (
    isHostedAuthMode(env.AUTH_MODE) &&
    !!env.STAFF_HOST &&
    new URL(request.url).hostname === env.STAFF_HOST
  );
}
