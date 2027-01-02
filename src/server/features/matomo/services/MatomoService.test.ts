import { symmetricDecrypt } from "better-auth/crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MatomoService } from "@/server/features/matomo/services/MatomoService";
import type * as MatomoClientModule from "@/server/lib/matomoClient";
import { AnalyticsApiError } from "@/server/lib/analyticsApiErrors";
import { AnalyticsProvider, AnalyticsSetupProblem } from "@/shared/analytics";

const SECRET = "test-secret-that-is-at-least-32-chars";
const mocks = vi.hoisted(() => ({
  getSite: vi.fn(),
  upsert: vi.fn<(row: { encryptedApiKey: string }) => Promise<unknown>>(),
  setActiveProvider: vi.fn(),
  env: vi.fn<(name: string) => Promise<string | undefined>>(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: mocks.env,
}));
vi.mock(
  "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository",
  () => ({
    AnalyticsKeyConnectionRepository: {
      upsert: mocks.upsert,
      getByProjectId: vi.fn(),
    },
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
vi.mock("@/server/lib/matomoClient", async (importOriginal) => ({
  ...(await importOriginal<typeof MatomoClientModule>()),
  createMatomoClient: () => ({ getSite: mocks.getSite }),
}));

const input = {
  projectId: "project_1",
  organizationId: "org_1",
  userId: "user_1",
  host: "https://matomo.example.com/index.php",
  tokenAuth: "0123456789abcdef0123456789abcdef",
  siteId: "1",
  browserTimeZone: "America/Chicago",
};

describe("MatomoService.connect", () => {
  beforeEach(() => {
    mocks.env.mockImplementation((name) =>
      Promise.resolve(
        {
          BETTER_AUTH_SECRET: SECRET,
          MATOMO_HOST: "https://matomo.example.com",
          // The Docker edition: only MATOMO_HOST is reachable.
          CRAWL_GATEWAY_URL: "http://crawl-gateway:8090",
        }[name],
      ),
    );
    mocks.getSite.mockResolvedValue({
      idsite: "1",
      name: "Example",
      timezone: "UTC+2",
    });
    mocks.upsert.mockImplementation((row: unknown) => Promise.resolve(row));
  });

  it("stores the token encrypted, with Matomo's time zone for the site, and makes Matomo active", async () => {
    const result = await MatomoService.connect(input);

    expect(result.ok).toBe(true);
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: AnalyticsProvider.Matomo,
        host: "https://matomo.example.com",
        siteId: "1",
        siteName: "Example",
        apiKeyHint: "cdef",
        timeZone: "Etc/GMT-2",
      }),
    );
    const encryptedApiKey =
      mocks.upsert.mock.calls[0]?.[0].encryptedApiKey ?? "";
    await expect(
      symmetricDecrypt({ key: SECRET, data: encryptedApiKey }),
    ).resolves.toBe(input.tokenAuth);
    expect(mocks.setActiveProvider).toHaveBeenCalledWith(
      "project_1",
      AnalyticsProvider.Matomo,
    );
  });

  it("refuses a Matomo the operator hasn't allowed on the Docker edition", async () => {
    await expect(
      MatomoService.connect({ ...input, host: "https://other.example.org" }),
    ).resolves.toEqual({
      ok: false,
      problem: AnalyticsSetupProblem.SelfHostedUnavailable,
    });
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("saves nothing when the token can't view the site", async () => {
    mocks.getSite.mockRejectedValue(new AnalyticsApiError(404, "no"));

    await expect(MatomoService.connect(input)).resolves.toEqual({
      ok: false,
      problem: AnalyticsSetupProblem.SiteNotFound,
    });
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.setActiveProvider).not.toHaveBeenCalled();
  });
});
