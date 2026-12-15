import { CimdFetchError } from "@cloudflare/workers-oauth-provider";
import { expect, it, vi } from "vitest";
import { McpConnectionsService } from "./connections";

vi.mock("cloudflare:workers", () => ({
  // oxlint-disable-next-line typescript/no-extraneous-class -- runtime shim for workers-oauth-provider
  WorkerEntrypoint: class {},
}));

const helpers = vi.hoisted(() => ({
  listUserGrants: vi.fn(),
  lookupClient: vi.fn(),
  revokeGrant: vi.fn(),
  listApiKeys: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getAuth: () => ({ api: { listApiKeys: helpers.listApiKeys } }),
}));

vi.mock("@/server/mcp/oauth-provider", () => ({
  getCapturedOAuthHelpers: () => helpers,
}));
vi.mock("@/server/stripe-projects/service", () => ({
  listStripeConnections: async () => [],
}));

const workspace = { userId: "user-1", organizationId: "org-1" };

function grant(clientId: string, createdAt: number, organizationId: string) {
  return { clientId, createdAt, metadata: { organizationId } };
}

it("offers the newest chat connected in the current workspace", async () => {
  helpers.listUserGrants.mockResolvedValueOnce({
    items: [
      grant("claude.ai", 1, "org-1"),
      grant("chatgpt.com", 2, "org-1"),
      grant("claude.ai", 3, "org-2"),
    ],
  });
  helpers.lookupClient.mockImplementation(async (host: string) => ({
    redirectUris: [`https://${host}`],
  }));

  await expect(
    McpConnectionsService.getConnectedAgent(workspace, new Headers()),
  ).resolves.toEqual({ webChat: "chatgpt" });
});

it("waits for a manual connection in this workspace before offering a prompt", async () => {
  helpers.listUserGrants.mockResolvedValue({ items: [] });
  const key = { enabled: true, metadata: { organizationId: "org-1" } };
  const used = { ...key, lastRequest: new Date() };
  helpers.listApiKeys
    .mockResolvedValueOnce({
      apiKeys: [key, { ...used, metadata: { organizationId: "org-2" } }],
    })
    .mockResolvedValueOnce({ apiKeys: [used] });

  await expect(
    McpConnectionsService.getConnectedAgent(workspace, new Headers()),
  ).resolves.toBeNull();
  await expect(
    McpConnectionsService.getConnectedAgent(workspace, new Headers()),
  ).resolves.toEqual({ webChat: null });
});

it("lists grants newest first with the client name, chat app and bound organization", async () => {
  helpers.listUserGrants.mockResolvedValue({
    items: [
      {
        id: "grant-old",
        clientId: "claude",
        metadata: { organizationId: "org-1" },
        createdAt: 1_700_000_000,
      },
      {
        id: "grant-new",
        clientId: "deleted-client",
        metadata: null,
        createdAt: 1_700_000_100,
      },
    ],
  });
  helpers.lookupClient.mockImplementation((clientId: string) =>
    Promise.resolve(
      clientId === "claude"
        ? {
            clientName: "Claude",
            redirectUris: ["https://claude.ai/api/mcp/auth_callback"],
          }
        : null,
    ),
  );

  await expect(
    McpConnectionsService.listMcpConnections("user-1"),
  ).resolves.toEqual([
    {
      kind: "oauth",
      id: "grant-new",
      clientName: "MCP client",
      webChat: null,
      createdAt: 1_700_000_100_000,
      organizationId: null,
    },
    {
      kind: "oauth",
      id: "grant-old",
      clientName: "Claude",
      webChat: "claude",
      createdAt: 1_700_000_000_000,
      organizationId: "org-1",
    },
  ]);
});

it("keeps a grant listed and revocable when its CIMD metadata document fails to load", async () => {
  helpers.listUserGrants.mockResolvedValue({
    items: [
      {
        id: "grant-broken-cimd",
        clientId: "https://gone.example/agent.json",
        metadata: null,
        createdAt: 1_700_000_200,
      },
      {
        id: "grant-ok",
        clientId: "claude",
        metadata: null,
        createdAt: 1_700_000_100,
      },
    ],
  });
  helpers.lookupClient.mockImplementation((clientId: string) =>
    clientId.startsWith("https://")
      ? Promise.reject(new CimdFetchError(clientId, new Error("404 Not Found")))
      : Promise.resolve({ clientName: "Claude", redirectUris: [] }),
  );

  await expect(
    McpConnectionsService.listMcpConnections("user-1"),
  ).resolves.toMatchObject([
    { id: "grant-broken-cimd", clientName: "MCP client", webChat: null },
    { id: "grant-ok", clientName: "Claude" },
  ]);
});
