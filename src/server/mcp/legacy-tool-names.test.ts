import { expect, it, vi } from "vitest";
import { registerOpenSeoTools } from "@/server/mcp/catalog";

vi.mock("cloudflare:workers", () => ({
  env: {},
  DurableObject: class {
    readonly ctx = null;
  },
}));

it.each([
  ["get_google_analytics_organic_overview", "get_analytics_organic_overview"],
  [
    "get_google_analytics_organic_landing_pages",
    "get_analytics_organic_landing_pages",
  ],
  [
    "get_google_analytics_traffic_acquisition",
    "get_analytics_traffic_acquisition",
  ],
  ["get_google_analytics_key_events", "get_analytics_conversions"],
])("keeps %s working as %s", (oldName, newName) => {
  const tools = new Map<string, { handler: unknown; title?: string }>();
  registerOpenSeoTools((tool) => {
    tools.set(tool.name, { handler: tool.handler, title: tool.config.title });
  });

  expect(tools.get(oldName)?.title).toBeTruthy();
  expect(tools.get(newName)?.title).toBeTruthy();
  expect(tools.get(oldName)?.title).not.toBe(tools.get(newName)?.title);
  expect(tools.get(oldName)?.handler).toBe(tools.get(newName)?.handler);
  expect(tools.get(oldName)?.handler).toBeDefined();
});
