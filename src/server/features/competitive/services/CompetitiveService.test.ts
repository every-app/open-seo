import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  setup: vi.fn(),
  latestRun: vi.fn(),
  latestAttempt: vi.fn(),
  createRun: vi.fn(),
  getKeywordsPage: vi.fn(),
  listCompetitors: vi.fn(),
}));

vi.mock("../repositories/CompetitiveRepository", () => ({
  CompetitiveRepository: {
    setup: mocks.setup,
    latestRun: mocks.latestRun,
    latestAttempt: mocks.latestAttempt,
    createRun: mocks.createRun,
  },
}));
vi.mock("@/server/features/domain/services/DomainService", () => ({
  DomainService: { getKeywordsPage: mocks.getKeywordsPage },
}));
vi.mock(
  "@/server/features/project-context/repositories/ProjectContextRepository",
  () => ({
    ProjectContextRepository: { listCompetitors: mocks.listCompetitors },
  }),
);

import { CompetitiveService } from "./CompetitiveService";

describe("CompetitiveService", () => {
  beforeEach(() => {
    mocks.setup.mockResolvedValue({
      rivals: [{ domain: "rival.com.br", kind: "direct" }],
      clusters: [
        {
          id: "cluster-1",
          name: "Jalecos",
          targetUrl: null,
          keywords: ["jaleco feminino"],
        },
      ],
    });
    mocks.latestRun.mockResolvedValue(null);
    mocks.latestAttempt.mockResolvedValue(null);
    mocks.listCompetitors.mockResolvedValue([]);
  });

  it("verifica o teto antes de criar a coleta ou consultar o provedor", async () => {
    await expect(
      CompetitiveService.collect({
        projectId: "project-1",
        ownDomain: "jaleca.com.br",
        market: { locationCode: 2076, languageCode: "pt" },
        maxCredits: 1,
        billingCustomer: {
          organizationId: "org-1",
          userId: "user-1",
          userEmail: "owner@example.com",
        },
      }),
    ).rejects.toThrow(/créditos/);
    expect(mocks.createRun).not.toHaveBeenCalled();
    expect(mocks.getKeywordsPage).not.toHaveBeenCalled();
  });

  it("abrir a matriz não consulta o provedor pago", async () => {
    const overview = await CompetitiveService.getOverview(
      "project-1",
      "jaleca.com.br",
      { locationCode: 2076, languageCode: "pt" },
    );
    expect(overview.run).toBeNull();
    expect(mocks.getKeywordsPage).not.toHaveBeenCalled();
  });

  it("reutiliza um retrato recente do mesmo mercado sem cobrar outra coleta", async () => {
    mocks.latestRun.mockResolvedValue({
      locationCode: 2076,
      languageCode: "pt",
      startedAt: new Date().toISOString(),
    });
    await expect(CompetitiveService.collect({
      projectId: "project-1",
      ownDomain: "jaleca.com.br",
      market: { locationCode: 2076, languageCode: "pt" },
      maxCredits: 1000,
      billingCustomer: { organizationId: "org-1", userId: "user-1", userEmail: "owner@example.com" },
    })).rejects.toThrow(/retrato recente/);
    expect(mocks.createRun).not.toHaveBeenCalled();
    expect(mocks.getKeywordsPage).not.toHaveBeenCalled();
  });
});
