import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  captureMetaCheckoutStart,
  captureMetaPurchase,
  captureMetaSetupStep,
  captureMetaSignup,
  markMetaSignupOrganization,
  MetaSetupEvent,
  pinMetaCheckout,
} from "./meta";

const kv = vi.hoisted(() => new Map<string, string>());
const findFirstFoundedOrganizationIdForUser = vi.hoisted(() => vi.fn());

vi.mock("cloudflare:workers", () => ({
  env: {
    META_PIXEL_ID: "123",
    META_CONVERSIONS_API_TOKEN: "token",
    KV: {
      get: async (key: string): Promise<unknown> => {
        const value = kv.get(key);
        return value === undefined ? null : JSON.parse(value);
      },
      put: async (key: string, value: string) => void kv.set(key, value),
      delete: async (key: string) => void kv.delete(key),
    },
  },
  waitUntil: (promise: Promise<unknown>) => promise,
}));
vi.mock("@/server/auth/repositories/AuthRepository", () => ({
  AuthRepository: { findFirstFoundedOrganizationIdForUser },
}));
vi.mock("@/server/lib/posthog", () => ({ captureServerError: vi.fn() }));

const fetchMock = vi.fn<typeof fetch>();

function browserRequest(headers: Record<string, string> = {}) {
  return new Request("https://app.openseo.so/api/auth/sign-up/email", {
    headers: { cookie: "_fbp=fb.1.1.1", ...headers },
  });
}

function secondDeviceRequest(headers: Record<string, string> = {}) {
  return new Request("https://app.openseo.so/onboarding", { headers });
}

function sentBodies() {
  return fetchMock.mock.calls.map(([, init]) =>
    typeof init?.body === "string" ? init.body : "",
  );
}

beforeEach(() => {
  kv.clear();
  findFirstFoundedOrganizationIdForUser.mockResolvedValue("org-1");
  fetchMock.mockResolvedValue(new Response("{}"));
  vi.stubGlobal("fetch", fetchMock);
});

describe("captureMetaSignup", () => {
  it("sends nothing to Meta without advertising permission", async () => {
    // An EU visitor who hasn't opted in, and a US visitor sending GPC. The
    // full set of region and saved-choice cases is in privacy-choices.test.ts.
    await captureMetaSignup("user-1", browserRequest({ "cf-ipcountry": "DE" }));
    await captureMetaSignup(
      "user-1",
      browserRequest({ "cf-ipcountry": "US", "sec-gpc": "1" }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(kv.size).toBe(0);
  });

  it("reports the signup once advertising is allowed", async () => {
    // EU visitor who opted in to advertising but not partner referrals.
    await captureMetaSignup(
      "user-1",
      browserRequest({
        "cf-ipcountry": "DE",
        cookie: "_fbp=fb.1.1.1; openseo_privacy=a0.d0.m2",
      }),
    );
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("sends nothing on a yes given before the choice named setup steps", async () => {
    await captureMetaSignup(
      "user-1",
      browserRequest({
        "cf-ipcountry": "DE",
        cookie: "_fbp=fb.1.1.1; openseo_privacy=a0.d0.m1",
      }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(kv.size).toBe(0);
  });
});

describe("signup pin across devices and MCP", () => {
  it("attributes desktop setup, checkout and purchase after a mobile signup", async () => {
    await captureMetaSignup(
      "user-1",
      browserRequest({
        "cf-ipcountry": "US",
        cookie: "_fbp=fb.1.mobile; _fbc=fb.1.100.click123",
      }),
    );
    await markMetaSignupOrganization("user-1");
    // A second login skips the DB once the user pin has been moved to the org.
    await markMetaSignupOrganization("user-1");
    expect(findFirstFoundedOrganizationIdForUser).toHaveBeenCalledOnce();

    const desktop = secondDeviceRequest({ "cf-ipcountry": "US" });
    await captureMetaSetupStep(MetaSetupEvent.WebsiteAdded, "org-1", desktop);
    // MCP calls carry no browser Request at all.
    await captureMetaSetupStep(MetaSetupEvent.SearchConsoleConnected, "org-1");
    await captureMetaCheckoutStart("org-1", desktop, "pro-plan");
    await pinMetaCheckout("org-1", desktop);
    await captureMetaPurchase("org-1", "pro-plan");

    const bodies = sentBodies();
    expect(bodies).toHaveLength(5);
    expect(bodies[1]).toMatch(
      /"event_name":"WebsiteAdded".*"event_source_url":"https:\/\/app\.openseo\.so\/onboarding".*"fbc":"fb\.1\.100\.click123"/,
    );
    expect(bodies[2]).toMatch(
      /"event_name":"SearchConsoleConnected".*"event_source_url":"https:\/\/app\.openseo\.so\/onboarding".*"fbp":"fb\.1\.mobile"/,
    );
    expect(bodies[3]).toMatch(
      /"event_name":"InitiateCheckout".*"event_source_url":"https:\/\/app\.openseo\.so\/subscribe".*"value":30\b/,
    );
    expect(bodies[4]).toMatch(
      /"event_name":"Purchase".*"event_source_url":"https:\/\/app\.openseo\.so\/subscribe".*"value":30\b/,
    );
  });

  it("does not pin an organization the user did not found", async () => {
    findFirstFoundedOrganizationIdForUser.mockResolvedValue(null);
    await captureMetaSignup("user-1", browserRequest({ "cf-ipcountry": "US" }));
    await markMetaSignupOrganization("user-1");

    await captureMetaSetupStep(
      MetaSetupEvent.WebsiteAdded,
      "org-existing",
      secondDeviceRequest({ "cf-ipcountry": "US" }),
    );
    await captureMetaPurchase("org-existing", "base-plan");
    // Only CompleteRegistration fired.
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("prefers fresh cookies on the current browser over the signup pin", async () => {
    await captureMetaSignup(
      "user-1",
      browserRequest({ "cf-ipcountry": "US", cookie: "_fbp=fb.1.old" }),
    );
    await markMetaSignupOrganization("user-1");

    await captureMetaSetupStep(
      MetaSetupEvent.WebsiteAdded,
      "org-1",
      browserRequest({ "cf-ipcountry": "US", cookie: "_fbp=fb.1.fresh" }),
    );
    expect(sentBodies()[1]).toMatch(/"fbp":"fb\.1\.fresh"/);
  });

  it("honors an EU visitor's signup consent on a second device without the cookie", async () => {
    await captureMetaSignup(
      "user-1",
      browserRequest({
        "cf-ipcountry": "DE",
        cookie: "_fbp=fb.1.eu; openseo_privacy=a0.d0.m2",
      }),
    );
    await markMetaSignupOrganization("user-1");

    const desktopDe = secondDeviceRequest({ "cf-ipcountry": "DE" });
    await captureMetaSetupStep(MetaSetupEvent.WebsiteAdded, "org-1", desktopDe);
    await pinMetaCheckout("org-1", desktopDe);
    await captureMetaPurchase("org-1", "base-plan");

    const bodies = sentBodies();
    expect(bodies).toHaveLength(3);
    expect(bodies[1]).toMatch(/"event_name":"WebsiteAdded".*"fbp":"fb\.1\.eu"/);
    expect(bodies[2]).toMatch(/"event_name":"Purchase".*"fbp":"fb\.1\.eu"/);
  });

  it.each([
    ["GPC", { "cf-ipcountry": "US", "sec-gpc": "1" }],
    ["saved m0", { "cf-ipcountry": "US", cookie: "openseo_privacy=a1.d1.m0" }],
  ])(
    "suppresses downstream events and clears pins when a later browser opts out via %s",
    async (_label, headers) => {
      await captureMetaSignup(
        "user-1",
        browserRequest({ "cf-ipcountry": "US" }),
      );
      await markMetaSignupOrganization("user-1");

      const optedOut = secondDeviceRequest(headers);
      await captureMetaSetupStep(
        MetaSetupEvent.WebsiteAdded,
        "org-1",
        optedOut,
      );
      await captureMetaCheckoutStart("org-1", optedOut, "base-plan");
      await pinMetaCheckout("org-1", optedOut);
      await captureMetaPurchase("org-1", "base-plan");

      // Only CompleteRegistration fired before the opt-out.
      expect(fetchMock).toHaveBeenCalledOnce();
    },
  );

  it("falls back to the signup org pin for Purchase when no checkout pin exists", async () => {
    await captureMetaSignup(
      "user-1",
      browserRequest({ "cf-ipcountry": "US", cookie: "_fbp=fb.1.signup" }),
    );
    await markMetaSignupOrganization("user-1");

    await captureMetaPurchase("org-1", "base-plan");
    expect(sentBodies()[1]).toMatch(
      /"event_name":"Purchase".*"fbp":"fb\.1\.signup".*"value":10\b/,
    );
  });
});

describe("captureMetaSetupStep", () => {
  it("reports each of an organization's steps once, from a fixed page", async () => {
    const request = browserRequest({ "cf-ipcountry": "US" });
    await captureMetaSetupStep(MetaSetupEvent.WebsiteAdded, "org-1", request);
    await captureMetaSetupStep(MetaSetupEvent.WebsiteAdded, "org-1", request);
    await captureMetaSetupStep(MetaSetupEvent.AgentConnected, "org-1", request);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sentBodies()[0]).toMatch(
      /"event_name":"WebsiteAdded".*"event_source_url":"https:\/\/app\.openseo\.so\/onboarding"/,
    );
  });

  it("still reports the step later when advertising wasn't allowed at first", async () => {
    await captureMetaSetupStep(
      MetaSetupEvent.WebsiteAdded,
      "org-1",
      browserRequest({ "cf-ipcountry": "US", "sec-gpc": "1" }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    await captureMetaSetupStep(
      MetaSetupEvent.WebsiteAdded,
      "org-1",
      browserRequest({ "cf-ipcountry": "US" }),
    );
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

describe("captureMetaCheckoutStart", () => {
  it("reports the click at the plan's price", async () => {
    await captureMetaCheckoutStart(
      "org-1",
      browserRequest({ "cf-ipcountry": "US" }),
      "pro-plan",
    );
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(sentBodies()[0]).toMatch(
      /"event_name":"InitiateCheckout".*"value":30\b/,
    );
  });

  it("sends nothing without advertising permission", async () => {
    await captureMetaCheckoutStart(
      "org-1",
      browserRequest({ "cf-ipcountry": "US", "sec-gpc": "1" }),
      "pro-plan",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("captureMetaPurchase", () => {
  it.each([
    ["pro-plan", 30],
    ["pro-plan-annual", 300],
  ])(
    "reports a pinned checkout's %s subscription at the plan's price",
    async (planId, priceUsd) => {
      await pinMetaCheckout("org-1", browserRequest({ "cf-ipcountry": "US" }));
      await captureMetaPurchase("org-1", planId);
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(sentBodies()[0]).toMatch(
        new RegExp(`"event_name":"Purchase".*"value":${priceUsd}\\b`),
      );
    },
  );

  it("sends nothing when the buyer's last checkout didn't allow advertising", async () => {
    await pinMetaCheckout("org-1", browserRequest({ "cf-ipcountry": "US" }));
    await pinMetaCheckout(
      "org-1",
      browserRequest({ "cf-ipcountry": "US", "sec-gpc": "1" }),
    );
    await captureMetaPurchase("org-1", "base-plan");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
