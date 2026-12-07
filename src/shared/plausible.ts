/** Why Plausible refused a request, in words both Plausible cards show. */
export type PlausibleProblem =
  | "invalid_address"
  | "self_hosted_unavailable"
  | "invalid_key"
  | "no_stats_api"
  | "site_not_found"
  | "unsupported_query"
  | "stored_key_unreadable"
  | "rate_limited"
  | "unreachable";

export const PLAUSIBLE_PROBLEM_MESSAGES: Record<PlausibleProblem, string> = {
  invalid_address:
    "OpenSEO can't reach this address. Use your Plausible server's public https:// address.",
  self_hosted_unavailable:
    "This OpenSEO install can only connect to plausible.io.",
  invalid_key:
    "Plausible didn't accept this key. Check that it's a Stats API key from the team that owns the site.",
  no_stats_api:
    "This Plausible plan has no Stats API. On Plausible Cloud it's part of the Business plan and the free trial.",
  site_not_found:
    "This key can't read that site. Use the domain exactly as it appears in Plausible.",
  unsupported_query:
    "Plausible couldn't filter visits by channel. On your own server, update to the latest Plausible Community Edition.",
  stored_key_unreadable:
    "OpenSEO can't read this project's saved key anymore. Disconnect Plausible and connect it again.",
  rate_limited:
    "Plausible is limiting requests right now. Try again in a minute.",
  unreachable: "Couldn't reach Plausible at this address.",
};

export const plausibleReportQueryKey = (projectId: string) => [
  "dashboardPlausibleReport",
  projectId,
];
