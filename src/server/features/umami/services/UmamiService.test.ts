import { symmetricDecrypt } from "better-auth/crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UmamiService } from "@/server/features/umami/services/UmamiService";
import { AnalyticsApiError } from "@/server/lib/analyticsApiErrors";
import {
  AnalyticsProvider,
  AnalyticsSetupProblem,
  UMAMI_CLOUD_HOST,
} from "@/shared/analytics";

const SECRET = "test-secret-that-is-at-least-32-chars";
const mocks = vi.hoisted(() => ({
  getWebsite: vi.fn(),
  upsert: vi.fn<(row: { encryptedApiKey: string }) => Promise<unknown>>(),
  setActiveProvider: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: () => Promise.resolve(SECRET),
}));
vi.mock("@/server/lib/umamiClient", () => ({
  normalizeUmamiHost: (host: string) => Promise.resolve(host),
  createUmamiClient: () => ({ getWebsite: mocks.getWebsite }),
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
  host: UMAMI_CLOUD_HOST,
  apiKey: "api_abcdefghijklmnop1234",
  websiteId: "2ee16eb1-a1c3-4178-a592-9caac181b32c",
  timeZone: "America/Chicago",
};

describe("UmamiService.connect", () => {
  beforeEach(() => {
    mocks.getWebsite.mockResolvedValue({
      id: input.websiteId,
      name: "Example",
      domain: "example.com",
    });
    mocks.upsert.mockImplementation((row: unknown) => Promise.resolve(row));
  });

  it("stores the key encrypted, with the connecting browser's time zone, and makes Umami active", async () => {
    const result = await UmamiService.connect(input);

    expect(result.ok).toBe(true);
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: AnalyticsProvider.Umami,
        siteId: input.websiteId,
        siteName: "Example",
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
      AnalyticsProvider.Umami,
    );
  });

  it("saves nothing when the key can't view the website", async () => {
    mocks.getWebsite.mockRejectedValue(new AnalyticsApiError(404, "no"));

    await expect(UmamiService.connect(input)).resolves.toEqual({
      ok: false,
      problem: AnalyticsSetupProblem.SiteNotFound,
    });
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.setActiveProvider).not.toHaveBeenCalled();
  });
});
