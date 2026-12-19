import { KeywordResearchRepository } from "@/server/features/keywords/repositories/KeywordResearchRepository";
import { normalizeIntent } from "@/server/features/keywords/services/research/helpers";
import {
  createDataforseoClient,
  fetchKeywordMetricsForList,
} from "@/server/lib/dataforseo";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import type { RefreshSavedKeywordMetricsInput } from "@/types/schemas/keywords";

export async function refreshSavedKeywordMetrics(
  input: RefreshSavedKeywordMetricsInput,
  billingCustomer: BillingCustomerContext,
): Promise<{ updated: number }> {
  const { rows: allRows } =
    await KeywordResearchRepository.listSavedKeywordsByProject({
      projectId: input.projectId,
    });
  const onlyIds = input.savedKeywordIds && new Set(input.savedKeywordIds);
  const rows = onlyIds ? allRows.filter((r) => onlyIds.has(r.row.id)) : allRows;

  if (rows.length === 0) return { updated: 0 };

  const client = createDataforseoClient(billingCustomer);
  let updated = 0;

  // Group by (locationCode, languageCode) so each provider call is homogeneous.
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = `${row.row.locationCode}:${row.row.languageCode}`;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }

  for (const groupRows of groups.values()) {
    const { locationCode, languageCode } = groupRows[0].row;
    const metrics = await fetchKeywordMetricsForList(client, {
      keywords: groupRows.map((r) => r.row.keyword),
      locationCode,
      languageCode,
      creditFeature: "keyword_research",
    });
    const byKeyword = new Map(
      metrics.map((metric) => [metric.keyword.toLowerCase(), metric]),
    );

    await KeywordResearchRepository.upsertKeywordMetrics(
      { projectId: input.projectId, locationCode, languageCode },
      groupRows.flatMap(({ row }) => {
        const metric = byKeyword.get(row.keyword.toLowerCase());
        if (!metric) return [];
        return [
          {
            keyword: row.keyword,
            searchVolume: metric.searchVolume,
            cpc: metric.cpc,
            competition: metric.competition,
            keywordDifficulty: metric.keywordDifficulty,
            intent: normalizeIntent(metric.intent),
            monthlySearches: JSON.stringify(metric.monthlySearches),
          },
        ];
      }),
    );

    updated += byKeyword.size;
  }

  return { updated };
}
