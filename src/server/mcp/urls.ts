// Dashboard URL builder. The base URL is derived per-request from the incoming
// MCP request's origin so it works correctly across hosted, self-hosted, and
// dev environments without needing an env var.

export function buildDashboardUrl(
  baseUrl: string,
  path: string,
  params?: Record<string, string | number | undefined>,
): string {
  const url = new URL(path.startsWith("/") ? path : `/${path}`, baseUrl);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value == null) continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

/** Why a tool sent the user to the plans page, as the link's utm_content. */
export enum PlansLinkSource {
  CreditsRefused = "credits_refused",
  PaidGate = "paid_gate",
  AuditCap = "audit_cap",
}

/**
 * The link a tool gives a user that credits or their plan blocked. App
 * directories let a tool explain that and link a page describing the plans,
 * never checkout or Billing, so MCP clients get the public pricing page. Its
 * utm_content sets these visits apart from the tags a client adds itself
 * (ChatGPT adds utm_source).
 */
export function buildPlansUrl(source: PlansLinkSource): string {
  return buildDashboardUrl("https://openseo.so", "/pricing", {
    utm_content: source,
  });
}

// Search Performance hosts the connection card and the data the user came for.
export function buildConnectGscUrl(baseUrl: string, projectId: string): string {
  return buildDashboardUrl(baseUrl, `/p/${projectId}/search-performance`);
}
