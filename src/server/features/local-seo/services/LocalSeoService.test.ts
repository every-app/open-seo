import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalSeoService } from "./LocalSeoService";
import {
  finalizeLocalCheck,
  prepareLocalCheck,
  searchLocalPoints,
} from "./localSeoCollection";
import { LocalSeoRepository as repo } from "../repositories/LocalSeoRepository";
import {
  LocalPointStatus,
  LocalScanStatus,
  localPointLabel,
  localPointOffsetKm,
} from "@/shared/local-seo";

const mocks = vi.hoisted(() => ({
  createWorkflow: vi.fn(),
  workflowStatus: vi.fn(),
  search: vi.fn(),
  hosted: vi.fn(),
  credits: vi.fn(),
  mapsKey: vi.fn(),
  cities: new Map<string, string>(),
}));

const { client, db } = await vi.hoisted(async () => {
  const { createLocalSeoTestDb } = await import("./localSeoTestDb");
  return createLocalSeoTestDb();
});
vi.mock("@/db/d1/client", () => ({ d1Db: db }));
vi.mock("cloudflare:workers", () => ({
  env: {
    KV: {
      get: (k: string) => mocks.cities.get(k) ?? null,
      put: (k: string, value: string) => mocks.cities.set(k, value),
    },
    LOCAL_RANK_WORKFLOW: {
      create: mocks.createWorkflow,
      get: async () => ({ status: mocks.workflowStatus }),
    },
  },
}));
vi.mock("@/server/lib/dataforseo", () => ({
  createDataforseoClient: () => ({ serp: { localBatch: mocks.search } }),
}));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: mocks.hosted,
  getOptionalEnvValue: mocks.mapsKey,
}));
vi.mock("@/server/billing/subscription", () => ({
  getOrCreateOrganizationCustomer: async (customer: {
    organizationId: string;
  }) => ({ id: customer.organizationId }),
  getUsageCreditsRemaining: mocks.credits,
}));

function addressPart(type: string, name: string, short = name) {
  return { types: [type], long_name: name, short_name: short };
}

const customer = {
  projectId: "project-a",
  organizationId: "org-a",
  userId: "user-a",
  userEmail: "test@example.com",
};
const business = {
  title: "Branch Books",
  address: "Portland",
  cid: "own-listing",
  placeId: null,
  latitude: 45.52,
  longitude: -122.68,
};

afterAll(() => client.close());
beforeEach(async () => {
  mocks.mapsKey.mockResolvedValue(undefined);
  mocks.createWorkflow.mockResolvedValue({ id: "workflow" });
  mocks.workflowStatus.mockResolvedValue({ status: "running" });
  mocks.search.mockImplementation(async (searches: unknown[]) =>
    searches.map(() => ({ status: "fulfilled", value: [] })),
  );
  mocks.hosted.mockResolvedValue(false);
  mocks.credits.mockResolvedValue({ monthlyRemaining: 0, topupRemaining: 0 });
  await client.executeMultiple(
    "DELETE FROM projects; INSERT INTO projects VALUES ('project-a', 'org-a', NULL), ('project-b', 'org-b', NULL);",
  );
});

async function trackerAndInput(gridSize: 3 | 5 = 3, keywords = ["bookstore"]) {
  const tracker = await LocalSeoService.createTracker(
    {
      projectId: customer.projectId,
      business,
      keywords,
      gridSize,
      spacingKm: 2,
    },
    "en",
  );
  const state = await LocalSeoService.getTracker(customer, tracker.id);
  return {
    tracker,
    input: {
      projectId: customer.projectId,
      trackerId: tracker.id,
      requestId: crypto.randomUUID(),
      maxCostCredits: state.estimate.costCredits,
    },
  };
}

/** 5×5 points, 5 km apart, centered 11 km north of the listing. */
const movedCenter = { latitude: 45.62, longitude: -122.68 };
const changeToMetroArea = (projectId: string, trackerId: string) =>
  LocalSeoService.updateSettings({
    projectId,
    trackerId,
    area: { gridSize: 5, spacingKm: 5, ...movedCenter },
  });

async function startedScan() {
  const { input } = await trackerAndInput();
  const check = await LocalSeoService.startCheck(input, customer);
  const [scan] = await repo.getScansForCheck(customer.projectId, check.id);
  return scan;
}

async function searchedScan() {
  const scan = await startedScan();
  const { plans } = await prepareLocalCheck(customer.projectId, scan.checkId);
  await searchLocalPoints(plans[0], plans[0].points, customer);
  return scan;
}

describe("saved local SEO scans", () => {
  it.each([3, 5] as const)(
    "checks all keywords once for grid width %s across repeated requests",
    async (gridSize) => {
      const { input } = await trackerAndInput(gridSize, [
        "bookstore",
        "used books",
      ]);
      const first = await LocalSeoService.startCheck(input, customer);
      const same = await LocalSeoService.startCheck(input, customer);
      const otherClick = await LocalSeoService.startCheck(
        { ...input, requestId: crypto.randomUUID() },
        customer,
      );
      expect([same.id, otherClick.id]).toEqual([first.id, first.id]);
      expect(mocks.createWorkflow).toHaveBeenCalledTimes(1);
      const state = await LocalSeoService.getTracker(customer, input.trackerId);
      expect(state.scans.map((scan) => scan.keywordId)).toEqual(
        expect.arrayContaining(state.keywords.map((keyword) => keyword.id)),
      );
      expect(state.scans).toHaveLength(2);
      const saved = await LocalSeoService.getScan(
        customer.projectId,
        state.scans[0].id,
      );
      expect(saved.points).toHaveLength(gridSize ** 2);
      expect(saved.points[Math.floor(saved.points.length / 2)]).toMatchObject({
        latitude: business.latitude,
        longitude: business.longitude,
        status: LocalPointStatus.Pending,
      });
    },
  );

  it("uses the moved grid center for the city and reuses it in the list", async () => {
    const { tracker } = await trackerAndInput();
    await changeToMetroArea(customer.projectId, tracker.id);
    mocks.mapsKey.mockResolvedValue("test-key");
    const address_components = [
      addressPart("locality", "Vancouver"),
      addressPart("administrative_area_level_1", "Washington", "WA"),
    ];
    const request = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        Response.json({ status: "OK", results: [{ address_components }] }),
      );
    const saved = await LocalSeoService.getTracker(customer, tracker.id);
    expect(saved.tracker.gridCity).toBe("Vancouver, WA");
    const url = request.mock.calls[0][0];
    expect(url instanceof URL && url.searchParams.get("latlng")).toBe(
      "45.62,-122.68",
    );
    const [row] = await LocalSeoService.listTrackers(customer);
    expect(row.gridCity).toBe("Vancouver, WA");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("renames an existing grid without changing its listing or search area", async () => {
    const { tracker } = await trackerAndInput();
    const key = { projectId: tracker.projectId, trackerId: tracker.id };
    await changeToMetroArea(key.projectId, key.trackerId);
    await LocalSeoService.updateSettings({ ...key, gridName: "Midtown" });
    const saved = await LocalSeoService.getTracker(customer, tracker.id);
    expect(saved.tracker).toMatchObject({
      ...tracker,
      gridName: "Midtown",
      gridSize: 5,
      spacingKm: 5,
      ...movedCenter,
    });
  });

  it("prevents another project from reading, starting, changing or deleting a tracker or scan", async () => {
    const { input } = await trackerAndInput();
    const check = await LocalSeoService.startCheck(input, customer);
    const [scan] = await repo.getScansForCheck(customer.projectId, check.id);
    const other = {
      ...customer,
      projectId: "project-b",
      organizationId: "org-b",
    };
    await expect(
      LocalSeoService.getTracker(other, input.trackerId),
    ).rejects.toThrow("not found in this project");
    await expect(LocalSeoService.getScan("project-b", scan.id)).rejects.toThrow(
      "not found in this project",
    );
    await expect(
      LocalSeoService.startCheck({ ...input, projectId: "project-b" }, other),
    ).rejects.toThrow("not found in this project");
    await expect(
      changeToMetroArea("project-b", input.trackerId),
    ).rejects.toThrow("not found in this project");
    await expect(
      LocalSeoService.deleteTracker("project-b", input.trackerId),
    ).rejects.toThrow("not found in this project");
    expect(await LocalSeoService.listTrackers(other)).toEqual([]);
  });

  it("waits for a running check before deleting a business or changing its area", async () => {
    const scan = await startedScan();
    expect(
      await LocalSeoService.deleteTracker(customer.projectId, scan.trackerId),
    ).toBe(false);
    expect(await LocalSeoService.listTrackers(customer)).toHaveLength(1);
    await expect(
      changeToMetroArea(customer.projectId, scan.trackerId),
    ).rejects.toThrow("Wait for the current check");
  });

  it("deletes a business with its keywords, checks and results", async () => {
    mocks.search.mockImplementation(async (searches: unknown[]) =>
      searches.map(() => ({
        status: "fulfilled",
        value: [{ title: business.title, cid: business.cid, rank_absolute: 1 }],
      })),
    );
    const scan = await searchedScan();
    await finalizeLocalCheck(customer.projectId, scan.checkId);
    expect(
      await LocalSeoService.deleteTracker(customer.projectId, scan.trackerId),
    ).toBe(true);
    expect(await LocalSeoService.listTrackers(customer)).toEqual([]);
    const left = await client.execute(`
      SELECT (SELECT count(*) FROM local_rank_keywords)
        + (SELECT count(*) FROM local_rank_checks)
        + (SELECT count(*) FROM local_rank_scans)
        + (SELECT count(*) FROM local_rank_points)
        + (SELECT count(*) FROM local_rank_businesses)
        + (SELECT count(*) FROM local_rank_results) AS count`);
    expect(left.rows[0]?.count).toBe(0);
  });

  it("searches the new area and center after a change and keeps earlier checks' points", async () => {
    const scan = await searchedScan();
    await finalizeLocalCheck(customer.projectId, scan.checkId);
    await changeToMetroArea(customer.projectId, scan.trackerId);
    const state = await LocalSeoService.getTracker(customer, scan.trackerId);
    const check = await LocalSeoService.startCheck(
      {
        projectId: customer.projectId,
        trackerId: scan.trackerId,
        requestId: crypto.randomUUID(),
        maxCostCredits: state.estimate.costCredits,
      },
      customer,
    );
    const [next] = await repo.getScansForCheck(customer.projectId, check.id);
    // A scan's point count, and how far its north-west point is from a center.
    const northWest = async (scanId: string, center: typeof movedCenter) => {
      const saved = await LocalSeoService.getScan(customer.projectId, scanId);
      return [saved.points.length, localPointOffsetKm(center, saved.points[0])];
    };
    // 3×3 points 2 km apart, then 5×5 points 5 km apart around the new center.
    expect([
      await northWest(scan.id, business),
      await northWest(next.id, movedCenter),
    ]).toEqual([
      [9, { north: 2, east: -2 }],
      [25, { north: 10, east: -10 }],
    ]);
  });

  it("rejects a lower credit approval before submitting paid searches", async () => {
    const { input } = await trackerAndInput(3, ["bookstore", "used books"]);
    const belowTotal = input.maxCostCredits - 1;
    await expect(
      LocalSeoService.startCheck(
        { ...input, maxCostCredits: belowTotal },
        customer,
      ),
    ).rejects.toThrow("estimate changed");
    expect(mocks.createWorkflow).not.toHaveBeenCalled();
  });

  it("ranks the exact listing among unpaid results and stores each competitor once", async () => {
    const items = [
      { type: "maps_paid_item", title: "Sponsor", rank_absolute: 1 },
      { title: business.title, cid: "other-branch", rank_absolute: 2 },
      { title: "Second", cid: "second", rank_absolute: 3 },
      {
        title: business.title,
        cid: business.cid,
        rank_absolute: 4,
        rank_group: 3,
        rating: { value: 4.8, votes_count: 50 },
      },
      { title: business.title, cid: business.cid, rank_absolute: 5 },
    ];
    mocks.search.mockImplementation(async (searches: unknown[]) =>
      searches.map(() => ({ status: "fulfilled", value: items })),
    );
    const scan = await searchedScan();
    await finalizeLocalCheck(customer.projectId, scan.checkId);
    const saved = await LocalSeoService.getScan(customer.projectId, scan.id);
    expect(saved.scan.status).toBe(LocalScanStatus.Completed);
    const state = await LocalSeoService.getTracker(customer, scan.trackerId);
    expect(state.scans.find((row) => row.id === scan.id)).toMatchObject({
      summary: { completed: 9, found: 9, averageRank: 3, top3Percent: 100 },
    });
    const point = saved.points[0];
    expect(point.resultsCount).toBe(4);
    expect(
      saved.results.filter((result) => result.pointId === point.id),
    ).toMatchObject([
      { cid: "other-branch", rank: 1 },
      { cid: "second", rank: 2 },
      { cid: business.cid, rank: 3, rating: 4.8, reviews: 50 },
    ]);
    expect(
      (
        await client.execute(
          "SELECT count(*) AS count FROM local_rank_businesses",
        )
      ).rows[0]?.count,
    ).toBe(3);
  });

  it("distinguishes sparse results from failed searches and excludes failures from coverage", async () => {
    const values = [
      [
        {
          title: business.title,
          cid: business.cid,
          rank_absolute: null,
          rank_group: 2,
        },
      ],
      // An unusable result fails only its own point.
      [{ cid: "untitled" }],
      [{ type: "maps_paid_item", title: "Ad" }],
    ];
    mocks.search.mockImplementation(async (searches: unknown[]) =>
      searches.map((_, index) =>
        index === 0
          ? { status: "rejected", reason: new Error("Provider failure") }
          : { status: "fulfilled", value: values[index - 1] ?? [] },
      ),
    );
    const scan = await searchedScan();
    await finalizeLocalCheck(customer.projectId, scan.checkId);
    const saved = await LocalSeoService.getScan(customer.projectId, scan.id);
    expect(saved.scan.status).toBe(LocalScanStatus.Partial);
    const state = await LocalSeoService.getTracker(customer, scan.trackerId);
    expect(state.scans.find((row) => row.id === scan.id)).toMatchObject({
      summary: { completed: 7, found: 1, averageRank: 2, top3Percent: 14 },
    });
    expect(saved.points.slice(0, 4).map(localPointLabel)).toEqual([
      "Search failed",
      "#2",
      "Search failed",
      "Not found · 0 listings returned",
    ]);
  });

  it("rejects insufficient hosted credits before queuing a scan", async () => {
    const { input } = await trackerAndInput();
    mocks.hosted.mockResolvedValue(true);
    await expect(LocalSeoService.startCheck(input, customer)).rejects.toThrow(
      "INSUFFICIENT_CREDITS",
    );
    expect(mocks.createWorkflow).not.toHaveBeenCalled();
  });

  it("keeps a running check when its workflow lookup fails", async () => {
    const scan = await startedScan();
    // Past the startup grace, where a missing workflow would end the check.
    await client.execute({
      sql: "UPDATE local_rank_checks SET created_at = ?",
      args: [new Date(Date.now() - 5 * 60_000).toISOString()],
    });
    mocks.workflowStatus.mockRejectedValue(new Error("internal error"));
    const saved = await LocalSeoService.getScan(customer.projectId, scan.id);
    expect(saved.scan.status).toBe(LocalScanStatus.Queued);
  });

  it("marks unfinished points as failed when the workflow stops", async () => {
    const scan = await startedScan();
    mocks.workflowStatus.mockResolvedValue({ status: "errored" });
    const saved = await LocalSeoService.getScan(customer.projectId, scan.id);
    expect(saved.scan.status).toBe(LocalScanStatus.Failed);
    expect(
      saved.points.every((point) => point.status === LocalPointStatus.Failed),
    ).toBe(true);
  });
});
