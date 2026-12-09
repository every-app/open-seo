import { CatalogRepository } from "../repositories/CatalogRepository";
import { parseCatalog } from "../catalogCsv";

async function importCsv(input: {
  projectId: string;
  domain: string;
  userId: string;
  fileName: string;
  csv: string;
}) {
  const parsed = parseCatalog(input.csv, input.domain);
  const saved = await CatalogRepository.createImport({
    id: crypto.randomUUID(),
    projectId: input.projectId,
    fileName: input.fileName,
    userId: input.userId,
    items: parsed.items,
    rejectedRows: parsed.rejectedRows,
  });
  return { ...saved, rejectedRows: parsed.rejectedRows, errors: parsed.errors };
}

async function getCatalogSummary(projectId: string) {
  const latest = await CatalogRepository.latestImport(projectId);
  if (!latest) return { import: null, categories: [] };
  const categories = await CatalogRepository.categorySummary(
    projectId,
    latest.id,
  );
  return { import: latest, categories };
}

export const CatalogService = { importCsv, getCatalogSummary };
