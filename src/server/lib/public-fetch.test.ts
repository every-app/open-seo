import { describe, expect, it, vi } from "vitest";
import { publicFetch } from "@/server/lib/public-fetch";

vi.mock("cloudflare:workers", () => ({
  env: {
    CRAWL_GATEWAY_URL: "http://crawl-gateway:8090",
    CRAWL_GATEWAY_SECRET: "gateway-secret",
  },
}));

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", fetchMock);

// The gateway drops a caller's Authorization header, so a self-hosted
// analytics key has to reach it under its own name.
describe("publicFetch through the Docker edition's gateway", () => {
  it("hands an API key to the gateway as x-crawl-authorization", async () => {
    fetchMock.mockResolvedValue(new Response("{}"));
    await publicFetch("https://umami.example.com/api/websites", {
      headers: { Authorization: "Bearer analytics-key" },
    });
    const [url, init] = fetchMock.mock.calls[0];
    const headers = new Headers(init?.headers);
    expect(url).toBe("http://crawl-gateway:8090");
    expect(headers.get("authorization")).toBeNull();
    expect(headers.get("x-crawl-authorization")).toBe("Bearer analytics-key");
    expect(headers.get("x-crawl-url")).toBe(
      "https://umami.example.com/api/websites",
    );
  });
});
