import { symmetricEncrypt } from "better-auth/crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { PlausibleService } from "./PlausibleService";

const SECRET = "test-secret-that-is-at-least-32-characters-long";

const mocks = vi.hoisted(() => ({
  upsert:
    vi.fn<
      (input: {
        baseUrl: string;
        siteId: string;
        encryptedApiKey: string;
      }) => Promise<void>
    >(),
  getByProjectId: vi.fn(),
  fetch: vi.fn<typeof fetch>(),
}));

vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: async (name: string) =>
    name === "BETTER_AUTH_SECRET" ? SECRET : undefined,
}));
vi.mock(
  "@/server/features/plausible/repositories/PlausibleConnectionRepository",
  () => ({
    PlausibleConnectionRepository: {
      upsert: mocks.upsert,
      getByProjectId: mocks.getByProjectId,
      deleteByProjectId: vi.fn(),
    },
  }),
);

const connectInput = {
  projectId: "p1",
  organizationId: "o1",
  userId: "u1",
  siteId: "example.com",
  apiKey: "plausible-key",
};

const requestUrl = (input: Parameters<typeof fetch>[0]) =>
  input instanceof Request ? input.url : input.toString();

const isStatsQuery = (input: Parameters<typeof fetch>[0]) =>
  requestUrl(input).endsWith("/api/v2/query");

const plausibleQueries = () =>
  mocks.fetch.mock.calls.filter(([input]) => isStatsQuery(input));

const bodySchema = z.object({ dimensions: z.array(z.string()).optional() });

// Only Stats API queries answer; anything else (DNS-over-HTTPS from the URL
// policy) fails, which the policy treats as "not a private address".
function answerQueries(answer: (body: { dimensions?: string[] }) => Response) {
  mocks.fetch.mockImplementation(async (input, init) => {
    if (!isStatsQuery(input)) return new Response("", { status: 404 });
    return answer(
      bodySchema.parse(
        JSON.parse(typeof init?.body === "string" ? init.body : "{}"),
      ),
    );
  });
}

describe("PlausibleService", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", mocks.fetch);
    answerQueries(() => Response.json({ results: [] }));
  });

  it("refuses a self-hosted address on a private network without calling it", async () => {
    await expect(
      PlausibleService.connect({
        ...connectInput,
        baseUrl: "https://127.0.0.1:8000",
      }),
    ).resolves.toEqual({ problem: "invalid_address" });
    expect(plausibleQueries()).toHaveLength(0);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("never sends the key to a plain http address", async () => {
    await expect(
      PlausibleService.connect({
        ...connectInput,
        baseUrl: "http://analytics.example.com",
      }),
    ).resolves.toEqual({ problem: "invalid_address" });
    expect(plausibleQueries()).toHaveLength(0);
  });

  it("reports a rejected key next to the form and stores nothing", async () => {
    answerQueries(() => new Response("", { status: 401 }));

    await expect(PlausibleService.connect(connectInput)).resolves.toEqual({
      problem: "invalid_key",
    });
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("stores the key encrypted once Plausible accepts it", async () => {
    await expect(PlausibleService.connect(connectInput)).resolves.toEqual({
      connected: true,
    });
    const saved = mocks.upsert.mock.calls[0]?.[0];
    expect(saved).toMatchObject({
      baseUrl: "https://plausible.io",
      siteId: "example.com",
    });
    expect(saved.encryptedApiKey).not.toContain("plausible-key");
  });

  it("picks the key's site that matches the project's website", async () => {
    mocks.fetch.mockImplementation(async (input) =>
      requestUrl(input).includes("/api/v1/sites")
        ? Response.json({
            sites: [{ domain: "blog.example.com" }, { domain: "example.com" }],
          })
        : new Response("", { status: 404 }),
    );

    await expect(
      PlausibleService.listSites({
        apiKey: "plausible-key",
        projectDomain: "www.example.com",
      }),
    ).resolves.toEqual({
      sites: ["blog.example.com", "example.com"],
      suggested: "example.com",
    });
  });

  it("charts days without organic visits as zero", async () => {
    mocks.getByProjectId.mockResolvedValue({
      baseUrl: "https://plausible.io",
      siteId: "example.com",
      encryptedApiKey: await symmetricEncrypt({
        key: SECRET,
        data: "plausible-key",
      }),
    });
    const yesterday = new Date(Date.now() - 86_400_000)
      .toISOString()
      .slice(0, 10);
    answerQueries((body) => {
      if (body.dimensions?.[0] !== "time:day")
        return Response.json({ results: [] });
      return Response.json({
        results: [{ dimensions: [yesterday], metrics: [7] }],
      });
    });

    const report = await PlausibleService.getDashboardReport("p1");

    expect(report.status).toBe("ok");
    if (report.status !== "ok") return;
    expect(report.trend).toHaveLength(28);
    expect(report.trend.at(-1)).toEqual({ date: yesterday, visits: 7 });
    expect(report.trend[0]?.visits).toBe(0);
  });
});
