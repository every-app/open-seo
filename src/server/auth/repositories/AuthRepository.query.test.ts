import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type * as AuthRepositoryModule from "./AuthRepository";

// Real in-memory SQLite: findFirstFoundedOrganizationIdForUser's NOT EXISTS
// subquery is the referral-abuse gate (an invitee promoted to owner must not
// count as founding the org), which a mocked builder chain can't verify.

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));

let client: Client;
let AuthRepository: typeof AuthRepositoryModule.AuthRepository;

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  const testDb = drizzle(client);
  // testDb only exists at runtime, so the module under test must load after
  // these mocks — the one sanctioned use of doMock + dynamic import.
  vi.doMock("@/db", () => ({ db: testDb }));
  vi.doMock("@/db/d1/client", () => ({ d1Db: testDb }));
  vi.doMock("@/db/pg/client", () => ({ pgDb: null }));

  await client.executeMultiple(`
    CREATE TABLE guest_accounts (user_id TEXT PRIMARY KEY);
    CREATE TABLE user_signup_campaigns (
      referrer_domain TEXT,
      user_id TEXT PRIMARY KEY, organization_id TEXT, entry TEXT, was_guest INTEGER,
      agent TEXT, landing_page TEXT, last_page TEXT, utm_source TEXT,
      utm_medium TEXT, utm_campaign TEXT, utm_content TEXT
    );
    CREATE TABLE organization (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT, logo TEXT, created_at INTEGER, metadata TEXT);
    CREATE TABLE user (id TEXT PRIMARY KEY, name TEXT, email TEXT);
    CREATE TABLE member (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      created_at INTEGER NOT NULL
    );
  `);

  ({ AuthRepository } = await import("./AuthRepository"));
});

afterAll(() => {
  client.close();
});

beforeEach(async () => {
  await client.execute("DELETE FROM member");
});

async function insertMember(input: {
  organizationId: string;
  userId: string;
  role: string;
  createdAt: number;
}) {
  await client.execute({
    sql: "INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)",
    args: [
      `${input.organizationId}:${input.userId}`,
      input.organizationId,
      input.userId,
      input.role,
      input.createdAt,
    ],
  });
}

it.each(["signup", "workspace"])(
  "keeps both halves of attribution when %s comes first",
  async (first) => {
    const signup = () =>
      AuthRepository.saveSignupCampaign(first, {
        entry: "app",
        wasGuest: false,
        agent: null,
        landingPage: "/backlink-checker",
        lastPage: "/pricing",
        referrerDomain: null,
        utmSource: null,
        utmMedium: null,
        utmCampaign: null,
        utmContent: null,
      });
    const workspace = () =>
      AuthRepository.saveSignupCampaign(first, { organizationId: "org" });
    const steps =
      first === "signup" ? [signup, workspace] : [workspace, signup];
    for (const step of steps) await step();
    const { rows } = await client.execute({
      sql: "SELECT landing_page, organization_id FROM user_signup_campaigns WHERE user_id = ?",
      args: [first],
    });
    expect(rows[0]).toMatchObject({
      landing_page: "/backlink-checker",
      organization_id: "org",
    });
  },
);

describe("findFirstFoundedOrganizationIdForUser", () => {
  it("returns the org where the user is the founding owner", async () => {
    await insertMember({
      organizationId: "org_own",
      userId: "u1",
      role: "owner",
      createdAt: 1000,
    });
    await insertMember({
      organizationId: "org_own",
      userId: "u2",
      role: "member",
      createdAt: 2000,
    });

    expect(
      await AuthRepository.findFirstFoundedOrganizationIdForUser("u1"),
    ).toBe("org_own");
  });

  it("excludes an org the user joined by invite and was later promoted to owner in", async () => {
    await insertMember({
      organizationId: "org_theirs",
      userId: "founder",
      role: "owner",
      createdAt: 1000,
    });
    await insertMember({
      organizationId: "org_theirs",
      userId: "promoted_invitee",
      role: "owner",
      createdAt: 2000,
    });

    expect(
      await AuthRepository.findFirstFoundedOrganizationIdForUser(
        "promoted_invitee",
      ),
    ).toBeNull();
  });
});

describe("transferOwnership", () => {
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- existing nested helper
  async function roleOf(userId: string, organizationId = "org") {
    return (await AuthRepository.getMembership(userId, organizationId))?.role;
  }

  beforeEach(async () => {
    await insertMember({
      organizationId: "org",
      userId: "owner",
      role: "owner",
      createdAt: 1000,
    });
    await insertMember({
      organizationId: "org",
      userId: "teammate",
      role: "admin",
      createdAt: 2000,
    });
  });

  it("makes the teammate the owner and the previous owner an admin", async () => {
    await AuthRepository.transferOwnership({
      organizationId: "org",
      ownerUserId: "owner",
      newOwnerMemberId: "org:teammate",
    });

    expect(await roleOf("owner")).toBe("admin");
    expect(await roleOf("teammate")).toBe("owner");
  });

  it("changes nothing when the caller is not the owner", async () => {
    await insertMember({
      organizationId: "org",
      userId: "other_admin",
      role: "admin",
      createdAt: 3000,
    });

    await AuthRepository.transferOwnership({
      organizationId: "org",
      ownerUserId: "teammate",
      newOwnerMemberId: "org:other_admin",
    });

    expect(await roleOf("owner")).toBe("owner");
    expect(await roleOf("other_admin")).toBe("admin");
  });

  it("leaves ownership unchanged when the new owner is not a member of the org", async () => {
    await insertMember({
      organizationId: "other_org",
      userId: "outsider",
      role: "owner",
      createdAt: 3000,
    });

    await AuthRepository.transferOwnership({
      organizationId: "org",
      ownerUserId: "owner",
      newOwnerMemberId: "other_org:outsider",
    });

    expect(await roleOf("owner")).toBe("owner");
    expect(await roleOf("outsider", "other_org")).toBe("owner");
  });
});
