import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  upsert: vi.fn(),
  connection: vi.fn(),
  performance: vi.fn(),
}));

vi.mock("../repositories/CannibalizationCaseRepository", () => ({
  CannibalizationCaseRepository: { list: mocks.list, upsert: mocks.upsert },
}));
vi.mock("../repositories/GscConnectionRepository", () => ({
  GscConnectionRepository: { getByProjectId: mocks.connection },
}));
vi.mock("./GscService", () => ({
  GscService: { getPerformance: mocks.performance },
}));

import { CanibalizationService } from "./CanibalizationService";

describe("CanibalizationService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.list.mockResolvedValue([]);
    mocks.connection.mockResolvedValue(null);
    mocks.upsert.mockImplementation(async (input: unknown) => input);
  });

  it("mantém revisões acessíveis mesmo sem conexão ativa com Search Console", async () => {
    mocks.list.mockResolvedValue([{ query: "jaleco feminino" }]);
    const result = await CanibalizationService.getCandidates("project-1");
    expect(result.decisions).toEqual([{ query: "jaleco feminino" }]);
    expect(result.connected).toBe(false);
    expect(mocks.performance).not.toHaveBeenCalled();
  });

  it("normaliza a consulta e grava a decisão no projeto correto", async () => {
    await CanibalizationService.saveDecision({
      projectId: "project-1",
      domain: "jaleca.com.br",
      query: "  Jaleco   Feminino ",
      classification: "probable_conflict",
      primaryUrl: "https://www.jaleca.com.br/jalecos",
      notes: "  Intenção comercial  ",
      userId: "user-1",
    });
    expect(mocks.upsert).toHaveBeenCalledWith({
      projectId: "project-1",
      query: "jaleco feminino",
      classification: "probable_conflict",
      primaryUrl: "https://www.jaleca.com.br/jalecos",
      notes: "Intenção comercial",
      reviewedByUserId: "user-1",
    });
  });

  it("impede URL de outro domínio antes de gravar", async () => {
    await expect(
      CanibalizationService.saveDecision({
        projectId: "project-1",
        domain: "jaleca.com.br",
        query: "jaleco feminino",
        classification: "probable_conflict",
        primaryUrl: "https://concorrente.com.br/jalecos",
        notes: "",
        userId: "user-1",
      }),
    ).rejects.toThrow(/pertencer ao projeto/);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("exige URL principal para conflito ou duplicação", async () => {
    await expect(
      CanibalizationService.saveDecision({
        projectId: "project-1",
        domain: "jaleca.com.br",
        query: "jaleco feminino",
        classification: "technical_duplicate",
        primaryUrl: null,
        notes: "",
        userId: "user-1",
      }),
    ).rejects.toThrow(/URL principal/);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});
