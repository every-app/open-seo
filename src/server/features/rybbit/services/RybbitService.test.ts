import { symmetricDecrypt } from "better-auth/crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RybbitService } from "@/server/features/rybbit/services/RybbitService";
import {
  AnalyticsProvider,
  AnalyticsSetupProblem,
  RYBBIT_CLOUD_HOST,
} from "@/shared/analytics";

const SECRET = "test-secret-that-is-at-least-32-chars";
const mocks = vi.hoisted(() => ({
  env: vi.fn<(name: string) => string | undefined>(),
  fetch: vi.fn<(url: string, init: RequestInit) => Promise<Response>>(),
  publicFetch: vi.fn<(url: string, init: RequestInit) => Promise<Response>>(),
  upsert: vi.fn<(row: { encryptedApiKey: string }) => Promise<unknown>>(),
  setActiveProvider: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: (name: string) => Promise.resolve(mocks.env(name)),
}));
vi.mock("@/server/lib/public-fetch", () => ({
  publicFetch: mocks.publicFetch,
}));
vi.mock("@/server/lib/audit/url-policy", () => ({
  normalizeAndValidateStartUrl: (url: string) => Promise.resolve(url),
}));
vi.mock(
  "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository",
  () => ({
    AnalyticsKeyConnectionRepository: { upsert: mocks.upsert },
  }),
);
vi.mock(
  "@/server/features/analytics/services/AnalyticsConnectionService",
  () => ({
    AnalyticsConnectionService: {
      setActiveProvider: mocks.setActiveProvider,
    },
  }),
);

const input = {
  projectId: "project_1",
  organizationId: "org_1",
  userId: "user_1",
  host: RYBBIT_CLOUD_HOST,
  apiKey: "rb_org_abcdefghijklmnop1234",
  siteId: "81",
  timeZone: "America/Chicago",
};
const site = { id: "81", name: "Example", domain: "example.com" };
const overview = {
  sessions: 0,
  users: 0,
  pageviews: 0,
  pages_per_session: null,
  bounce_rate: null,
  session_duration: null,
};

/** Rybbit with one site, whose stats the key can or can't read. */
function rybbit(canReadStats: boolean) {
  return (url: string) =>
    Promise.resolve(
      new URL(url).pathname === "/api/organizations"
        ? Response.json([{ sites: [site] }])
        : canReadStats
          ? Response.json({ data: overview })
          : new Response("{}", { status: 403 }),
    );
}

describe("RybbitService", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", mocks.fetch);
    mocks.env.mockImplementation((name) =>
      name === "BETTER_AUTH_SECRET" ? SECRET : undefined,
    );
    mocks.fetch.mockImplementation(rybbit(true));
    mocks.publicFetch.mockImplementation(rybbit(true));
    mocks.upsert.mockImplementation((row: unknown) => Promise.resolve(row));
  });

  it("stores the key encrypted, with the connecting browser's time zone, and makes Rybbit active", async () => {
    const result = await RybbitService.connect(input);

    expect(result.ok).toBe(true);
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: AnalyticsProvider.Rybbit,
        siteId: "81",
        siteName: "Example",
        apiKeyHint: "1234",
        timeZone: "America/Chicago",
      }),
    );
    await expect(
      symmetricDecrypt({
        key: SECRET,
        data: mocks.upsert.mock.calls[0]?.[0].encryptedApiKey ?? "",
      }),
    ).resolves.toBe(input.apiKey);
    expect(mocks.setActiveProvider).toHaveBeenCalledWith(
      "project_1",
      AnalyticsProvider.Rybbit,
    );
  });

  it.each([
    [
      "the key can list the site but not read its stats",
      false,
      "81",
      AnalyticsSetupProblem.KeyRejected,
    ],
    [
      "the key can't see the site",
      true,
      "82",
      AnalyticsSetupProblem.SiteNotFound,
    ],
  ])("saves nothing when %s", async (_name, canReadStats, siteId, problem) => {
    mocks.fetch.mockImplementation(rybbit(canReadStats));

    await expect(RybbitService.connect({ ...input, siteId })).resolves.toEqual({
      ok: false,
      problem,
    });
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.setActiveProvider).not.toHaveBeenCalled();
  });

  it("reads a self-hosted instance through publicFetch, never following redirects with the key", async () => {
    const result = await RybbitService.listSites({
      host: "https://rybbit.example.com/",
      apiKey: input.apiKey,
    });

    expect(result).toEqual({
      ok: true,
      host: "https://rybbit.example.com",
      sites: [site],
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.publicFetch).toHaveBeenCalledWith(
      "https://rybbit.example.com/api/organizations",
      expect.objectContaining({ redirect: "manual" }),
    );
  });

  it("refuses to take a key behind an Every App gateway", async () => {
    mocks.env.mockImplementation((name) =>
      name === "AUTH_MODE" ? "everyapp" : SECRET,
    );

    await expect(RybbitService.connect(input)).rejects.toThrow(
      "Every App gateway",
    );
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
