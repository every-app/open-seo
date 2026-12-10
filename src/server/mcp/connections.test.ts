import { CimdFetchError } from "@cloudflare/workers-oauth-provider";
import { beforeEach, expect, it, vi } from "vitest";
import { McpConnectionsService } from "./connections";

vi.mock("cloudflare:workers", () => ({
  // oxlint-disable-next-line typescript/no-extraneous-class -- runtime shim for workers-oauth-provider
  WorkerEntrypoint: class {},
}));

const helpers = vi.hoisted(() => ({
  listUserGrants: vi.fn(),
  lookupClient: vi.fn(),
  revokeGrant: vi.fn(),
}));

const listClaimedGuestUserIds = vi.hoisted(() => vi.fn());

vi.mock("@/server/mcp/oauth-provider", () => ({
  getCapturedOAuthHelpers: () => helpers,
}));
vi.mock("@/server/stripe-projects/service", () => ({
  listStripeConnections: async () => [],
}));
vi.mock("@/server/auth/repositories/GuestAccountRepository", () => ({
  GuestAccountRepository: { listClaimedGuestUserIds },
}));

beforeEach(() => {
  listClaimedGuestUserIds.mockResolvedValue([]);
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

it("lists and revokes the agent connections of guests the user claimed", async () => {
  listClaimedGuestUserIds.mockResolvedValue(["guest-1"]);
  helpers.listUserGrants.mockImplementation((ownerId: string) =>
    Promise.resolve({
      items:
        ownerId === "guest-1"
          ? [{ id: "grant-guest", clientId: "chatgpt", createdAt: 1 }]
          : [],
    }),
  );
  helpers.lookupClient.mockResolvedValue(null);

  await expect(
    McpConnectionsService.listMcpConnections("user-1"),
  ).resolves.toMatchObject([{ id: "grant-guest" }]);

  await McpConnectionsService.revokeMcpConnection("user-1", {
    kind: "oauth",
    grantId: "grant-guest",
  });
  expect(helpers.revokeGrant).toHaveBeenCalledWith("grant-guest", "guest-1");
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
