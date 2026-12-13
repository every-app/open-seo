import { AppError } from "@/server/lib/errors";
import type { KeywordResearchRow, SerpResultItem } from "@/types/keywords";
import type { ResolvedResearchKeywordsInput } from "@/types/schemas/keywords";

const MONTHLY_SEARCHES = [
  { year: 2025, month: 4, searchVolume: 1200 },
  { year: 2025, month: 5, searchVolume: 1600 },
  { year: 2025, month: 6, searchVolume: 2400 },
  { year: 2025, month: 7, searchVolume: 3200 },
  { year: 2025, month: 8, searchVolume: 4200 },
  { year: 2025, month: 9, searchVolume: 3600 },
  { year: 2025, month: 10, searchVolume: 3000 },
  { year: 2025, month: 11, searchVolume: 2600 },
  { year: 2025, month: 12, searchVolume: 2200 },
  { year: 2026, month: 1, searchVolume: 2100 },
  { year: 2026, month: 2, searchVolume: 2300 },
  { year: 2026, month: 3, searchVolume: 2800 },
];

function makeRow(
  keyword: string,
  index: number,
  overrides: Partial<KeywordResearchRow> = {},
): KeywordResearchRow {
  return {
    keyword,
    searchVolume: 20_000 - index * 750,
    trend: MONTHLY_SEARCHES,
    keywordDifficulty: 40 + (index % 40),
    cpc: Number((1.25 + index * 0.15).toFixed(2)),
    competition: Number((0.05 + (index % 10) * 0.04).toFixed(2)),
    intent: index % 3 === 0 ? "commercial" : "informational",
    ...overrides,
  };
}

export async function getKeywordResearchFixture(
  data: ResolvedResearchKeywordsInput,
  onPreview?: (rows: KeywordResearchRow[]) => void,
) {
  const seedKeyword = data.keywords[0] ?? "keyword research";
  const rows = [
    makeRow(seedKeyword, 0, {
      searchVolume: 288_431,
      keywordDifficulty: 78,
      cpc: 11.93,
      competition: 0.07,
      intent: "informational",
    }),
    makeRow(`${seedKeyword} tools`, 1),
    makeRow(`${seedKeyword} software`, 2),
    makeRow(`${seedKeyword} checklist`, 3),
    makeRow(`${seedKeyword} template`, 4),
    makeRow(`${seedKeyword} examples`, 5),
    makeRow(`${seedKeyword} guide`, 6),
    makeRow(`${seedKeyword} strategy`, 7),
    makeRow(`${seedKeyword} platform`, 8),
    makeRow(`${seedKeyword} generator`, 9),
  ];

  if (data.resultLimit === 500) {
    for (let i = rows.length; i < 500; i++)
      rows.push(
        makeRow(`${seedKeyword} example ${i}`, i, { searchVolume: 10000 - i }),
      );
  }

  if (data.mode === "auto" && onPreview) {
    // Controlled fast and slow providers. Leave enough separation that a
    // client waiting for the final rows always misses the first-paint budget.
    await new Promise((resolve) => setTimeout(resolve, 250));
    onPreview(rows.slice(0, 10));
    await new Promise((resolve) => setTimeout(resolve, 1250));
    if (seedKeyword === "partial failure")
      throw new AppError("INSUFFICIENT_CREDITS");
  }
  return {
    rows,
    source: "blended" as const,
    usedFallback: false,
  };
}

export function getRankingFixture(keyword: string, depth: number) {
  const items: SerpResultItem[] = Array.from({ length: depth }, (_, index) => ({
    rank: index + 1,
    title: `Result ${index + 1} for ${keyword}`,
    url: `https://example.org/${index + 1}`,
    domain: "example.org",
    description: "",
    etv: null,
    estimatedPaidTrafficCost: null,
    referringDomains: null,
    backlinks: null,
    isNew: false,
    rankChange: null,
  }));
  return { requestedKeyword: keyword, items, depth };
}
