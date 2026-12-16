import { symmetricDecrypt } from "better-auth/crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlausibleService } from "@/server/features/plausible/services/PlausibleService";
import { AnalyticsApiError } from "@/server/lib/analyticsApiErrors";
import {
  AnalyticsProvider,
  AnalyticsSetupProblem,
  PLAUSIBLE_CLOUD_HOST,
} from "@/shared/analytics";

const SECRET = "test-secret-that-is-at-least-32-chars";
const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  upsert: vi.fn<(row: { encryptedApiKey: string }) => Promise<unknown>>(),
  setActiveProvider: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: () => Promise.resolve(SECRET),
}));
vi.mock("@/server/lib/plausibleClient", () => ({
  normalizePlausibleHost: (host: string) => Promise.resolve(host),
  createPlausibleClient: () => ({ query: mocks.query }),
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

const input = {
  projectId: "project_1",
  organizationId: "org_1",
  userId: "user_1",
  host: PLAUSIBLE_CLOUD_HOST,
  apiKey: "api_abcdefghijklmnop1234",
  siteDomain: "example.com",
  timeZone: "America/Chicago",
};

describe("PlausibleService.connect", () => {
  beforeEach(() => {
    mocks.query.mockResolvedValue({ rows: [], totalRows: null });
    mocks.upsert.mockImplementation((row: unknown) => Promise.resolve(row));
  });

  it("stores the key encrypted, with the site's domain and time zone, and makes Plausible active", async () => {
    const result = await PlausibleService.connect(input);

    expect(result.ok).toBe(true);
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: AnalyticsProvider.Plausible,
        siteId: "example.com",
        siteName: "example.com",
        apiKeyHint: "1234",
        timeZone: "America/Chicago",
      }),
    );
    const encryptedApiKey =
      mocks.upsert.mock.calls[0]?.[0].encryptedApiKey ?? "";
    await expect(
      symmetricDecrypt({ key: SECRET, data: encryptedApiKey }),
    ).resolves.toBe(input.apiKey);
    expect(mocks.setActiveProvider).toHaveBeenCalledWith(
      "project_1",
      AnalyticsProvider.Plausible,
    );
  });

  it("saves nothing when Plausible refuses the key for that site", async () => {
    mocks.query.mockRejectedValue(new AnalyticsApiError(401, "no"));

    await expect(PlausibleService.connect(input)).resolves.toEqual({
      ok: false,
      problem: AnalyticsSetupProblem.KeyRejected,
    });
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.setActiveProvider).not.toHaveBeenCalled();
  });
});
