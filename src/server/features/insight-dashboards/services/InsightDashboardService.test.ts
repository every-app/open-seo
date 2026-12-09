import { beforeEach, describe, expect, it, vi } from "vitest";

const repository = vi.hoisted(() => ({
  get: vi.fn(),
  list: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("../repositories/InsightDashboardRepository", () => ({
  InsightDashboardRepository: repository,
}));

import { InsightDashboardService } from "./InsightDashboardService";

const base = {
  projectId: "project-1",
  userId: "user-1",
  name: "Comercial",
  metricIds: ["gsc.clicks"] as Array<"gsc.clicks" | "ga4.purchaseRevenue">,
  canReadCommercial: true,
};

describe("InsightDashboardService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repository.get.mockResolvedValue(null);
    repository.list.mockResolvedValue([]);
  });

  it("recusa receita para quem não tem permissão comercial", async () => {
    await expect(
      InsightDashboardService.save({
        ...base,
        metricIds: ["ga4.purchaseRevenue"],
        canReadCommercial: false,
      }),
    ).rejects.toThrow();
    expect(repository.save).not.toHaveBeenCalled();
  });

  it("não permite editar painel de outra pessoa", async () => {
    repository.get.mockResolvedValue({
      id: "view-1",
      createdByUserId: "user-2",
    });
    await expect(
      InsightDashboardService.save({ ...base, id: "view-1" }),
    ).rejects.toThrow();
    expect(repository.save).not.toHaveBeenCalled();
  });

  it("limita novos painéis sem bloquear atualização existente", async () => {
    repository.list.mockResolvedValue(
      Array.from({ length: 20 }, (_, id) => ({ id })),
    );
    await expect(InsightDashboardService.save(base)).rejects.toThrow();
    repository.get.mockResolvedValue({
      id: "view-1",
      createdByUserId: "user-1",
    });
    repository.save.mockResolvedValue({ id: "view-1" });
    await expect(
      InsightDashboardService.save({ ...base, id: "view-1" }),
    ).resolves.toEqual({ id: "view-1" });
  });
});
