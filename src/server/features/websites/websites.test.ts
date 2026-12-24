import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import {
  NEXT_PUBLISH_TEXT,
  WebsiteChangeStatus,
  WebsiteConnectError,
  WebsiteConnectionStatus,
  WebsiteProvider,
} from "@/shared/websites";
import type { Activity } from "@/types/schemas/agent";
import {
  ORIGIN,
  owner,
  toolContext,
  provider,
  providerFetch,
  webflowSiteId,
  webflowSites,
  websiteTables,
  wordpressPage,
  wordpressSites,
} from "./website-test-support";
import type * as OAuthModule from "./websiteOAuth";
import type * as ChangeModule from "./WebsiteChangeService";
import type * as ServiceModule from "./WebsiteConnectionService";
import type * as ToolsModule from "./websiteTools";

const mocks = vi.hoisted(() => ({
  flagOn: vi.fn<() => boolean>(),
  resolveUserContextFromHeaders: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({
  env: {
    AUTH_MODE: "hosted",
    BETTER_AUTH_SECRET: "a-test-secret-of-at-least-32-characters",
    FLAGS: {
      getBooleanValue: async () => mocks.flagOn(),
      getNumberValue: async () => 100,
    },
  },
}));
vi.mock("@/middleware/ensure-user/resolve", () => ({
  resolveUserContextFromHeaders: mocks.resolveUserContextFromHeaders,
}));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: { getAccessibleProject: async () => ({ id: "p1" }) },
}));

let client: Client;
let oauth: typeof OAuthModule;
let service: typeof ServiceModule.WebsiteConnectionService;
let changes: typeof ChangeModule.WebsiteChangeService;
let createWebsiteTools: typeof ToolsModule.createWebsiteTools;
const directory = mkdtempSync(join(tmpdir(), "websites-"));

beforeAll(async () => {
  vi.stubGlobal("fetch", providerFetch);
  client = createClient({ url: `file:${join(directory, "test.db")}` });
  vi.doMock("@/db", () => ({ db: drizzle(client) }));
  await client.executeMultiple(websiteTables());
  // Imported here because they read `db`, which only exists by now.
  oauth = await import("./websiteOAuth");
  ({ WebsiteConnectionService: service } =
    await import("./WebsiteConnectionService"));
  ({ WebsiteChangeService: changes } = await import("./WebsiteChangeService"));
  ({ createWebsiteTools } = await import("./websiteTools"));
});

afterAll(() => {
  vi.unstubAllGlobals();
  client.close();
  rmSync(directory, { recursive: true, force: true, maxRetries: 3 });
});

beforeEach(async () => {
  mocks.flagOn.mockReturnValue(true);
  mocks.resolveUserContextFromHeaders.mockResolvedValue(toolContext.auth);
  provider.tokenVersion = 1;
  provider.refreshRefused = false;
  provider.duringRefresh = async () => {};
  provider.calls = [];
  await client.executeMultiple(
    "DELETE FROM website_changes; DELETE FROM website_connections; DELETE FROM verification;",
  );
});

async function startSignIn(name: WebsiteProvider) {
  const url = new URL(
    await oauth.startWebsiteSignIn(owner, name, new Request(ORIGIN)),
  );
  return url.searchParams.get("state")!;
}

async function returnFromConsent(params: Record<string, string>) {
  const response = await oauth.handleWebsiteOAuthCallback(
    new Request(
      `${ORIGIN}/api/websites/oauth/callback?${new URLSearchParams(params).toString()}`,
    ),
  );
  return response.headers.get("location");
}

async function connect(name: WebsiteProvider, siteId: string, sites: unknown) {
  const state = await startSignIn(name);
  await returnFromConsent({ state, code: "good-code" });
  provider.answer = () => sites;
  await service.chooseSite(owner, name, siteId);
  provider.calls = [];
}

async function runTool(name: string, input: unknown) {
  const { actions } = await createWebsiteTools(owner, "turn1");
  const item: Activity = { title: "" };
  const { text } = await actions.get(name)!.run(input, toolContext, item);
  return { text, item };
}

const readSettings = () => runTool("wordpress_get_seo_settings", {});
const connectionStatus = async () => (await service.list(owner))?.[0]?.status;

it("signs in, waits for a site, then reads only that site", async () => {
  const state = await startSignIn(WebsiteProvider.WordPress);
  expect(await returnFromConsent({ state, code: "good-code" })).toBe(
    "/p/p1/settings/integrations?website=wordpress",
  );
  expect(await connectionStatus()).toBe(WebsiteConnectionStatus.NeedsSite);
  expect((await createWebsiteTools(owner, "turn1")).actions.size).toBe(0);

  provider.answer = () => wordpressSites;
  await expect(
    service.chooseSite(owner, WebsiteProvider.WordPress, "33"),
  ).rejects.toThrow("NOT_FOUND");
  await service.chooseSite(owner, WebsiteProvider.WordPress, "11");
  expect(await connectionStatus()).toBe(WebsiteConnectionStatus.Connected);

  provider.calls = [];
  await runTool("wordpress_get_content", {
    type: "page",
    id: 5,
    wpcom_site: "22",
    user_confirmed: true,
  });
  expect(provider.calls).toHaveLength(1);
  const sent = provider.calls[0].arguments;
  expect(sent).toMatchObject({ name: "wpcom-mcp/pages-get", wpcom_site: "11" });
  expect(JSON.stringify(sent)).not.toMatch(/user_confirmed|22/);
});

it.each([{ userId: "u2" }, { role: "viewer" }])(
  "rejects and consumes the sign-in state when access changes (%o)",
  async (change) => {
    const state = await startSignIn(WebsiteProvider.WordPress);
    const session = { ...toolContext.auth, ...change };
    mocks.resolveUserContextFromHeaders.mockResolvedValueOnce(session);
    const refused = "/auth-error?error=state_mismatch";
    expect(await returnFromConsent({ state, code: "good-code" })).toBe(refused);
    expect(await returnFromConsent({ state, code: "good-code" })).toBe(refused);
    expect(await service.list(owner)).toEqual([]);
  },
);

it("keeps a working connection when a new sign-in is declined or fails", async () => {
  await connect(WebsiteProvider.WordPress, "11", wordpressSites);
  for (const [params, websiteError] of [
    [{ error: "access_denied" }, WebsiteConnectError.Denied],
    [{ code: "bad-code" }, WebsiteConnectError.Failed],
  ] as const) {
    const state = await startSignIn(WebsiteProvider.WordPress);
    expect(await returnFromConsent({ state, ...params })).toBe(
      `/p/p1/settings/integrations?website=wordpress&websiteError=${websiteError}`,
    );
  }
  expect(await connectionStatus()).toBe(WebsiteConnectionStatus.Connected);
});

it("saves rotated tokens, and asks for a new sign-in once they are refused", async () => {
  await connect(WebsiteProvider.WordPress, "11", wordpressSites);
  // The second refresh only works with the token the first one saved.
  for (const tokenVersion of [2, 3]) {
    provider.tokenVersion = tokenVersion;
    expect((await readSettings()).item).not.toHaveProperty("failed");
  }
  provider.tokenVersion = 4;
  provider.refreshRefused = true;
  const { text, item } = await readSettings();
  expect(text).toContain("sign-in has expired");
  expect(item).toHaveProperty("failed", true);
  expect(await connectionStatus()).toBe(WebsiteConnectionStatus.NeedsSignIn);
});

it("keeps the sign-in when a request refreshing at the same time clears it", async () => {
  await connect(WebsiteProvider.WordPress, "11", wordpressSites);
  provider.tokenVersion = 2;
  provider.duringRefresh = async () => {
    await client.execute(
      "UPDATE website_connections SET encrypted_grant = NULL",
    );
  };
  await readSettings();
  expect(await connectionStatus()).toBe(WebsiteConnectionStatus.Connected);
});

it("won't inspect a page on another WordPress site", async () => {
  await connect(WebsiteProvider.WordPress, "11", wordpressSites);
  for (const path of ["https://other.test/", "//other.test/", "/\\other.test/"])
    await runTool("wordpress_inspect_page", { path });
  expect(provider.calls).toEqual([]);
  await runTool("wordpress_inspect_page", { path: "/about/" });
  expect(provider.calls).toHaveLength(1);
});

it("reads a long page in parts", async () => {
  await connect(WebsiteProvider.WordPress, "11", wordpressSites);
  const content = "x".repeat(30_000) + "END";
  provider.answer = () => content;
  const input = { type: "page", id: 5 };
  const first = await runTool("wordpress_get_content", input);
  expect(first.text).toContain("startAt 24000");
  const rest = await runTool("wordpress_get_content", {
    ...input,
    startAt: 24_000,
  });
  expect(rest.text).toBe(JSON.stringify(content).slice(24_000));
});

it("refuses to read or change a Webflow page or collection from another site", async () => {
  const id = webflowSiteId;
  const otherId = "b".repeat(24);
  await connect(WebsiteProvider.Webflow, id, webflowSites);
  provider.answer = () => ({
    result: { siteId: otherId, collections: [{ id }] },
  });
  for (const [tool, input] of [
    ["webflow_get_page", { pageId: otherId }],
    ["webflow_get_page_content", { pageId: otherId }],
    ["webflow_list_collection_items", { collectionId: otherId }],
    ["webflow_update_page", { pageId: otherId, slug: "new" }],
    [
      "webflow_create_collection_item",
      { collectionId: otherId, name: "New", slug: "new" },
    ],
  ] as const) {
    provider.calls = [];
    expect((await runTool(tool, input)).text).toContain(
      "isn't on the connected site",
    );
    // Only the ownership check ran.
    expect(provider.calls).toHaveLength(1);
  }
});

it("reports a failure Webflow returns as a normal result", async () => {
  await connect(WebsiteProvider.Webflow, webflowSiteId, webflowSites);
  provider.answer = () => ({ error: { message: "Rate limit exceeded" } });
  expect(await runTool("webflow_list_pages", {})).toMatchObject({
    text: "Webflow: Rate limit exceeded",
    item: { failed: true },
  });
});

it("stops reading as soon as the site is disconnected or the flag goes off", async () => {
  await connect(WebsiteProvider.WordPress, "11", wordpressSites);
  const { actions } = await createWebsiteTools(owner, "turn1");
  const read = () =>
    actions
      .get("wordpress_get_seo_settings")!
      .run({}, toolContext, { title: "" });

  mocks.flagOn.mockReturnValue(false);
  await read();
  expect((await createWebsiteTools(owner, "turn1")).actions.size).toBe(0);
  expect(await service.list(owner)).toBeNull();

  mocks.flagOn.mockReturnValue(true);
  await service.disconnect(owner, WebsiteProvider.WordPress);
  expect((await read()).text).toBe("This website is no longer connected.");
  expect(provider.calls).toEqual([]);
});

/** A WordPress site with one page, and the edit that rewrites its intro. */
async function suggestEdit() {
  await connect(WebsiteProvider.WordPress, "11", wordpressSites);
  const page = wordpressPage();
  provider.answer = (args) =>
    args.names ? { results: [{ enabled: true }] } : { data: page };
  const { item } = await runTool("wordpress_update_content", {
    type: "page",
    id: 5,
    metaDescription: "New description",
    edits: [{ find: "Old intro.", replace: "New intro." }],
  });
  return { page, id: item.websiteChangeId! };
}

const sentChanges = () =>
  provider.calls
    .map((call) => call.arguments)
    .filter((args) => "user_confirmed" in args);

it("changes nothing until the member applies it, then makes that change once", async () => {
  const { id } = await suggestEdit();
  expect(await changes.get(owner, id)).toMatchObject({
    status: WebsiteChangeStatus.Pending,
    title: "Update “About & contact”",
    changes: [
      { before: "Old description", after: "New description" },
      { before: "Old intro.", after: "New intro." },
    ],
  });
  expect(sentChanges()).toEqual([]);

  // A second tab applies it while the first is still being saved.
  let second: ReturnType<typeof changes.decide> | undefined;
  const { answer } = provider;
  provider.answer = (args) => {
    if (args.user_confirmed) second ??= changes.decide(owner, id, true);
    return answer(args);
  };
  expect((await changes.decide(owner, id, true)).status).toBe(
    WebsiteChangeStatus.Applied,
  );
  await second;
  expect(sentChanges()).toEqual([
    {
      name: "wpcom-mcp/pages-update",
      wpcom_site: "11",
      user_confirmed: true,
      input: {
        id: 5,
        content: "<p>New intro.</p><p>More.</p>",
        meta: { advanced_seo_description: "New description" },
        include_fields: ["id", "meta"],
      },
    },
  ]);
});

it("sends nothing for a declined change, or for another member", async () => {
  const { id } = await suggestEdit();
  await expect(
    changes.decide({ ...owner, userId: "u2" }, id, true),
  ).rejects.toThrow("NOT_FOUND");
  await changes.decide(owner, id, false);
  expect((await changes.decide(owner, id, true)).status).toBe(
    WebsiteChangeStatus.Declined,
  );
  expect(sentChanges()).toEqual([]);
});

it("won't apply a change once what the card showed is out of date", async () => {
  for (const edit of [
    { meta: { advanced_seo_description: "Someone else's" } },
    { content: { raw: "<p>Someone else's.</p>" } },
  ]) {
    const { page, id } = await suggestEdit();
    Object.assign(page, edit);
    const { status, message } = await changes.decide(owner, id, true);
    expect(status).toBe(WebsiteChangeStatus.Failed);
    expect(message).toContain("The page changed");
    expect(sentChanges()).toEqual([]);
  }
});

it("says a change may be saved when the provider never answers", async () => {
  const { id } = await suggestEdit();
  const { answer } = provider;
  provider.answer = (args) => {
    if (args.user_confirmed) throw new Error("connection lost");
    return answer(args);
  };
  const { status, message } = await changes.decide(owner, id, true);
  expect(status).toBe(WebsiteChangeStatus.Unconfirmed);
  expect(message).toContain("didn’t say whether this saved");
});

it("lets the member apply a change again when it was never sent", async () => {
  const { id } = await suggestEdit();
  const { answer } = provider;
  provider.answer = () => {
    throw new Error("connection lost");
  };
  const { status, message } = await changes.decide(owner, id, true);
  expect(status).toBe(WebsiteChangeStatus.Pending);
  expect(message).toContain("didn't respond");
  provider.answer = answer;
  expect((await changes.decide(owner, id, true)).status).toBe(
    WebsiteChangeStatus.Applied,
  );
});

it("explains how to turn on an edit WordPress.com has switched off", async () => {
  await suggestEdit();
  const { answer } = provider;
  provider.answer = (args) =>
    args.names
      ? {
          results: [
            { enabled: false, disabled_reason: "Enable at https://wp.test" },
          ],
        }
      : answer(args);
  const { text, item } = await runTool("wordpress_update_content", {
    type: "page",
    id: 5,
    slug: "new",
  });
  expect(text).toContain("https://wp.test");
  expect(item).not.toHaveProperty("websiteChangeId");
});

it.each([
  ["live", { result: { publishedItemIds: [webflowSiteId] } }, null],
  ["only saved", { error: { message: "Locked" } }, NEXT_PUBLISH_TEXT],
  ["unknown", { result: {} }, expect.stringContaining("Check your site")],
])("saves then publishes a Webflow item: %s", async (_, answer, outcome) => {
  const id = webflowSiteId;
  await connect(WebsiteProvider.Webflow, id, webflowSites);
  const post = { id, isDraft: true, fieldData: { name: "Post", body: "Old" } };
  provider.answer = ({ actions }) =>
    JSON.stringify(actions).includes("publish_collection_items")
      ? answer
      : { result: { items: [post], collections: [{ id }] } };
  const { item } = await runTool("webflow_update_collection_item", {
    collectionId: id,
    itemId: id,
    edits: [{ field: "body", replace: "New" }],
    publish: true,
  });
  const { message } = await changes.decide(owner, item.websiteChangeId!, true);
  expect(message).toEqual(outcome);
  expect(JSON.stringify(provider.calls)).toContain(
    JSON.stringify({ id, fieldData: { body: "New" }, isDraft: false }),
  );
});
