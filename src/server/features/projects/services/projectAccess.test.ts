import { MemberScope } from "@/types/schemas/team";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { TeamAccessRepository } from "@/server/auth/repositories/TeamAccessRepository";
import {
  resolveTeamAccess,
  setInvitationAccess,
} from "@/server/auth/team-access";
import { getAccessibleProject, listProjects } from "./projects";

const state = vi.hoisted(() => ({ database: null as DatabaseSync | null }));
vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/lib/runtime-env", () => ({
  usesBetterAuthServer: async () => true,
}));
vi.mock("@/db/runBatch", () => ({
  // Sequential is enough for these single-writer tests.
  runBatch: async (build: (tx: typeof db) => Promise<unknown>[]) => {
    for (const statement of build(db)) await statement;
  },
}));
vi.mock("@/db", () => ({
  db: drizzle(async (query, params, method) => {
    if (!state.database) throw new Error("Database not initialized");
    const statement = state.database.prepare(query);
    const values = params.map((value: unknown): SQLInputValue => {
      if (
        value === null ||
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "bigint"
      )
        return value;
      throw new Error("Unexpected SQL parameter");
    });
    if (method === "run") {
      statement.run(...values);
      return { rows: [] };
    }
    return { rows: statement.all(...values).map((row) => Object.values(row)) };
  }),
}));

beforeEach(() => {
  state.database?.close();
  state.database = new DatabaseSync(":memory:");
  state.database.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE projects (id text PRIMARY KEY, organization_id text NOT NULL, name text NOT NULL, brand_name text, domain text, location_code integer NOT NULL DEFAULT 2840, language_code text NOT NULL DEFAULT 'en', created_at text NOT NULL DEFAULT '2026-01-01', archived_at text, ai_research_keywords text, indexnow_key text, analytics_provider text);
    CREATE TABLE member (id text PRIMARY KEY, organization_id text NOT NULL, user_id text NOT NULL, role text NOT NULL);
    CREATE TABLE invitation (id text PRIMARY KEY, organization_id text NOT NULL, role text);
    INSERT INTO projects (id, organization_id, name) VALUES ('acme', 'org-a', 'Acme'), ('beta', 'org-a', 'Beta'), ('other', 'org-b', 'Other');
    INSERT INTO member VALUES ('m-admin', 'org-a', 'admin', 'admin'), ('m-pat', 'org-a', 'pat', 'member'), ('m-sam', 'org-a', 'sam', 'member');
    INSERT INTO invitation VALUES ('inv-pat', 'org-a', 'admin');
  `);
  state.database.exec(
    readFileSync("drizzle/sqlite/0075_member_projects.sql", "utf8"),
  );
});

const pat = { organizationId: "org-a", userId: "pat", role: "member" };

describe("project access", () => {
  it("opens every project to an admin and only picked ones to a member", async () => {
    state.database?.exec(
      `INSERT INTO member_projects VALUES ('m-pat', 'acme'), ('m-sam', 'beta')`,
    );
    const admin = { organizationId: "org-a", userId: "admin", role: "admin" };

    expect(await getAccessibleProject(admin, "beta")).toMatchObject({
      id: "beta",
    });
    expect(await getAccessibleProject(pat, "acme")).toMatchObject({
      id: "acme",
    });
    // Another member's pick, and another organization's project.
    expect(await getAccessibleProject(pat, "beta")).toBeNull();
    expect(
      await getAccessibleProject({ ...pat, organizationId: "org-b" }, "other"),
    ).toBeNull();
    expect((await listProjects(pat)).map((project) => project.id)).toEqual([
      "acme",
    ]);
  });

  it("gives an accepted invitation's picks to the new member", async () => {
    await setInvitationAccess(
      "inv-pat",
      await resolveTeamAccess("org-a", {
        projectIds: ["beta"],
        scope: MemberScope.Full,
      }),
    );
    await TeamAccessRepository.grantInvitationProjects("inv-pat", "m-pat");

    expect(await getAccessibleProject(pat, "beta")).toMatchObject({
      id: "beta",
    });
    expect(await getAccessibleProject(pat, "acme")).toBeNull();
  });

  it("refuses to pick a project from another organization", async () => {
    await expect(
      resolveTeamAccess("org-a", {
        projectIds: ["other"],
        scope: MemberScope.Full,
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
