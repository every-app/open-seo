import { env, waitUntil } from "cloudflare:workers";
import { parseCookies } from "better-auth/cookies";
import { TIERS } from "@/client/features/billing/subscribe-tiers";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { captureServerError } from "@/server/lib/posthog";
import {
  readPrivacyCookie,
  requestPrivacyChoices,
} from "@/shared/privacy-choices";

// Meta ad conversions (hosted only): a signup, an organization's setup steps
// (website added, Search Console or an agent connected), a click through to
// checkout, and a subscription to a tier plan (Base, Pro or Max). Sent only
// when the visitor's advertising (Meta) choice allows it, read from the privacy
// cookie, location and GPC header of their request, and the pixel on openseo.so
// left its cookies. Deliberately no name or email, and nothing about the
// website or Google account.
//
// Visitors often click an ad and sign up on mobile, then finish setup or
// subscribe on desktop (or through an MCP client) where `_fbp`/`_fbc` are
// absent. So signup pins the browser's Meta ids to the user, and session setup
// copies that pin onto the organization they founded (like Dub in dub.ts).
// Later setup, checkout and subscription events prefer fresh cookies on the
// current request and fall back to the signup pin unless the browser explicitly
// opted out (m0 or GPC). Account erasure deletes the user and org signup pins;
// the checkout pin expires in a day on its own.

const META_GRAPH_API_URL = "https://graph.facebook.com/v23.0";
export const META_SIGNUP_USER_KV_PREFIX = "meta:signup-user:";
export const META_SIGNUP_ORG_KV_PREFIX = "meta:signup-org:";
const META_CHECKOUT_KV_PREFIX = "meta:checkout:";
const SIGNUP_PATH = "/sign-up";
const SUBSCRIBE_PATH = "/subscribe";
// Autumn checkout links expire after an hour, and the webhook follows
// payment within seconds.
const CHECKOUT_PIN_TTL_SECONDS = 24 * 60 * 60;
// Covers Meta's 7-day click optimization window and 28-day click reporting
// window; account erasure deletes the user and org pins too.
const SIGNUP_PIN_TTL_SECONDS = 30 * 24 * 60 * 60;
const META_SETUP_KV_PREFIX = "meta:setup:";
// A fixed page, so no project id or OAuth parameter in a request's URL reaches
// Meta.
const SETUP_PATH = "/onboarding";
// Outlasts Meta's 7-day click window. The marker holds no personal data, so
// account erasure needn't touch it.
const SETUP_MARKER_TTL_SECONDS = 30 * 24 * 60 * 60;

enum MetaEvent {
  CompleteRegistration = "CompleteRegistration",
  InitiateCheckout = "InitiateCheckout",
  Purchase = "Purchase",
}

/** Custom events for the setup steps that come before paying. */
export enum MetaSetupEvent {
  AgentConnected = "AgentConnected",
  SearchConsoleConnected = "SearchConsoleConnected",
  WebsiteAdded = "WebsiteAdded",
}

type MetaVisit = {
  eventSourceUrl: string;
  userData: {
    client_ip_address?: string;
    client_user_agent?: string;
    fbp?: string;
    fbc?: string;
  };
};

/** Whether the browser explicitly turned advertising off (saved `m0` or GPC).
 *  Distinct from an opt-in region's unset default: an org signup pin was only
 *  written after the user already allowed advertising at signup, so a second
 *  device without the cookie still honors that choice unless opted out. */
function isAdvertisingOptedOut(request: Request): boolean {
  return (
    request.headers.get("sec-gpc") === "1" ||
    readPrivacyCookie(request.headers.get("cookie"))?.advertising === false
  );
}

function visitAtPath(visit: MetaVisit, path: string): MetaVisit {
  return {
    ...visit,
    eventSourceUrl: new URL(path, visit.eventSourceUrl).href,
  };
}

/** The visitor's page and Meta identifiers, or null when their advertising
 *  choice doesn't allow Meta or the pixel left no cookies. */
function requestVisit(request: Request, path: string): MetaVisit | null {
  if (!requestPrivacyChoices(request).advertising) return null;
  const headers = request.headers;
  const cookies = parseCookies(headers.get("cookie") ?? "");
  const fbp = cookies.get("_fbp");
  const fbc = cookies.get("_fbc");
  if (!fbp && !fbc) return null;
  return {
    eventSourceUrl: new URL(path, request.url).href,
    userData: {
      client_ip_address: headers.get("cf-connecting-ip") ?? undefined,
      client_user_agent: headers.get("user-agent") ?? undefined,
      fbp,
      fbc,
    },
  };
}

async function getSignupOrgVisit(
  organizationId: string,
  path: string,
): Promise<MetaVisit | null> {
  const pin = await env.KV.get<MetaVisit>(
    `${META_SIGNUP_ORG_KV_PREFIX}${organizationId}`,
    "json",
  );
  return pin ? visitAtPath(pin, path) : null;
}

/** Fresh cookies on the current request win; otherwise fall back to the org's
 *  signup pin unless the browser explicitly opted out of advertising. */
async function resolveOrganizationVisit(
  organizationId: string,
  request: Request | null | undefined,
  path: string,
): Promise<MetaVisit | null> {
  if (request) {
    if (isAdvertisingOptedOut(request)) return null;
    const fresh = requestVisit(request, path);
    if (fresh) return fresh;
  }
  return getSignupOrgVisit(organizationId, path);
}

function isMetaConfigured() {
  return Boolean(env.META_PIXEL_ID && env.META_CONVERSIONS_API_TOKEN);
}

/** What a tier plan is worth to report, monthly or yearly, or undefined for
 *  any other plan. */
function tierPlanValue(planId: string) {
  const plan = Object.values(TIERS)
    .flatMap((tier) => [tier.offer, tier.annual])
    .find((tierPlan) => tierPlan.planId === planId);
  return plan && { currency: "USD", value: plan.priceUsd };
}

function sendMetaEvent(
  name: MetaEvent | MetaSetupEvent,
  visit: MetaVisit,
  customData?: { currency: string; value: number },
) {
  const event = {
    event_name: name,
    event_time: Math.floor(Date.now() / 1000),
    action_source: "website",
    event_source_url: visit.eventSourceUrl,
    user_data: visit.userData,
    custom_data: customData,
  };

  waitUntil(
    fetch(`${META_GRAPH_API_URL}/${env.META_PIXEL_ID}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        data: [event],
        access_token: env.META_CONVERSIONS_API_TOKEN,
      }),
      signal: AbortSignal.timeout(10_000),
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Meta ${name} tracking failed (${response.status})`);
        }
      })
      .catch(async (error: unknown) => {
        console.error(`Meta ${name} tracking failed`, { error });
        await captureServerError(error, {
          source: "meta_conversion",
          event_name: name,
        });
      }),
  );
}

/** Reports a signup and pins the visitor's Meta ids to the user so later
 *  setup, checkout and subscription events still attribute across devices.
 *  Must never fail the signup. */
export async function captureMetaSignup(
  userId: string,
  request: Request | null | undefined,
) {
  if (!isMetaConfigured() || !request) return;
  const visit = requestVisit(request, SIGNUP_PATH);
  if (!visit) return;
  try {
    await env.KV.put(
      `${META_SIGNUP_USER_KV_PREFIX}${userId}`,
      JSON.stringify(visit),
      { expirationTtl: SIGNUP_PIN_TTL_SECONDS },
    );
  } catch (error) {
    console.error("Meta signup pin failed", { userId, error });
  }
  sendMetaEvent(MetaEvent.CompleteRegistration, visit);
}

/** Copies a user's Meta signup pin onto the organization they FOUNDED, keyed
 *  by org id so setup steps and billing events resolve it directly. Founded,
 *  not merely joined: an invitee must never attribute an existing org to their
 *  ad. Removes the user pin once copied so later logins skip the DB lookup and
 *  the 30-day TTL isn't extended forever. Must never fail session creation. */
export async function markMetaSignupOrganization(userId: string) {
  if (!isMetaConfigured()) return;
  const userKey = `${META_SIGNUP_USER_KV_PREFIX}${userId}`;
  try {
    const pin = await env.KV.get<MetaVisit>(userKey, "json");
    if (!pin) return;
    const organizationId =
      await AuthRepository.findFirstFoundedOrganizationIdForUser(userId);
    if (!organizationId) return;
    await env.KV.put(
      `${META_SIGNUP_ORG_KV_PREFIX}${organizationId}`,
      JSON.stringify(pin),
      { expirationTtl: SIGNUP_PIN_TTL_SECONDS },
    );
    await env.KV.delete(userKey);
  } catch (error) {
    console.error("Meta signup-org marking failed", { userId, error });
  }
}

/** Reports an organization reaching a setup step, once. Without advertising
 *  permission no marker is written, so a later allowed browser can still
 *  report it. Must never fail the step. */
export async function captureMetaSetupStep(
  event: MetaSetupEvent,
  organizationId: string,
  request?: Request | null,
) {
  if (!isMetaConfigured()) return;
  try {
    const visit = await resolveOrganizationVisit(
      organizationId,
      request,
      SETUP_PATH,
    );
    if (!visit) return;
    const key = `${META_SETUP_KV_PREFIX}${event}:${organizationId}`;
    if (await env.KV.get(key)) return;
    await env.KV.put(key, "1", { expirationTtl: SETUP_MARKER_TTL_SECONDS });
    sendMetaEvent(event, visit);
  } catch (error) {
    console.error("Meta setup step tracking failed", {
      event,
      organizationId,
      error,
    });
  }
}

/** Reports a click through to a tier plan's checkout. */
export async function captureMetaCheckoutStart(
  organizationId: string,
  request: Request,
  planId: string,
) {
  const value = tierPlanValue(planId);
  if (!value || !isMetaConfigured()) return;
  try {
    const visit = await resolveOrganizationVisit(
      organizationId,
      request,
      SUBSCRIBE_PATH,
    );
    if (!visit) return;
    sendMetaEvent(MetaEvent.InitiateCheckout, visit, value);
  } catch (error) {
    console.error("Meta checkout start tracking failed", {
      organizationId,
      error,
    });
  }
}

/** Pins the buyer's Meta ids for the organization's checkout, or clears
 *  earlier pins when the checkout browser opts out of advertising. Must never
 *  fail the checkout. */
export async function pinMetaCheckout(
  organizationId: string,
  request: Request,
) {
  if (!isMetaConfigured()) return;
  const key = `${META_CHECKOUT_KV_PREFIX}${organizationId}`;
  try {
    if (isAdvertisingOptedOut(request)) {
      await env.KV.delete(key);
      await env.KV.delete(`${META_SIGNUP_ORG_KV_PREFIX}${organizationId}`);
      return;
    }
    const pin = await resolveOrganizationVisit(
      organizationId,
      request,
      SUBSCRIBE_PATH,
    );
    if (!pin) {
      await env.KV.delete(key);
      return;
    }
    await env.KV.put(key, JSON.stringify(pin), {
      expirationTtl: CHECKOUT_PIN_TTL_SECONDS,
    });
  } catch (error) {
    console.error("Meta checkout pin failed", { organizationId, error });
  }
}

/** Reports a new tier plan subscription for an organization whose checkout or
 *  signup was pinned. Must never fail the webhook. */
export async function captureMetaPurchase(
  organizationId: string,
  planId: string,
) {
  const value = tierPlanValue(planId);
  if (!value || !isMetaConfigured()) return;
  try {
    const checkoutPin = await env.KV.get<MetaVisit>(
      `${META_CHECKOUT_KV_PREFIX}${organizationId}`,
      "json",
    );
    const pin =
      checkoutPin ?? (await getSignupOrgVisit(organizationId, SUBSCRIBE_PATH));
    if (!pin) return;
    sendMetaEvent(MetaEvent.Purchase, pin, value);
  } catch (error) {
    console.error("Meta purchase tracking failed", { organizationId, error });
    await captureServerError(error, {
      source: "meta_conversion",
      customer_id: organizationId,
    });
  }
}
