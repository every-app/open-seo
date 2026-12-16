import { beforeEach, expect, it, vi } from "vitest";
import { deletePostHogPerson } from "./vendors";

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/billing/autumn", () => ({ autumn: {} }));

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv("POSTHOG_PROJECT_ID", "42");
  vi.stubEnv("POSTHOG_ACCOUNT_DELETION_API_KEY", "phx_test");
  vi.stubEnv("POSTHOG_API_HOST", "");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async (_url, init) =>
    init?.method === "DELETE"
      ? new Response(null, { status: 202 })
      : Response.json({ results: [{ id: "person-1" }] }),
  );
});

async function requestedOrigins() {
  await deletePostHogPerson("user-1");
  return fetchMock.mock.calls.map(
    ([url]) => new URL(new Request(url).url).origin,
  );
}

it.each([
  ["https://us.i.posthog.com", "https://us.posthog.com"],
  ["https://eu.i.posthog.com", "https://eu.posthog.com"],
  // A reverse proxy must never see the personal API key.
  ["https://e.example.com", "https://us.posthog.com"],
])("with POSTHOG_HOST %s, calls the API at %s", async (host, apiHost) => {
  vi.stubEnv("POSTHOG_HOST", host);

  expect(await requestedOrigins()).toEqual([apiHost, apiHost]);
});

it("uses POSTHOG_API_HOST when POSTHOG_HOST is a reverse proxy", async () => {
  vi.stubEnv("POSTHOG_HOST", "https://e.example.com");
  vi.stubEnv("POSTHOG_API_HOST", "https://eu.posthog.com");

  expect(await requestedOrigins()).toEqual([
    "https://eu.posthog.com",
    "https://eu.posthog.com",
  ]);
});
