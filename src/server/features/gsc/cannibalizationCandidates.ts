import type { GscSearchAnalyticsRow } from "@/server/lib/gscClient";
import { sort } from "remeda";

export type CannibalizationCandidate = {
  query: string;
  impressions: number;
  clicks: number;
  pages: Array<{
    url: string;
    impressions: number;
    clicks: number;
    position: number;
  }>;
  samePageType: boolean;
};

function normalizedPage(value: string): string {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return value;
    url.hash = "";
    for (const key of Array.from(url.searchParams.keys())) {
      if (/^(utm_|gclid$|fbclid$)/i.test(key)) url.searchParams.delete(key);
    }
    url.pathname = url.pathname.replace(/\/$/, "") || "/";
    return url.toString();
  } catch {
    return value;
  }
}

function pageType(value: string): string {
  try {
    const path = new URL(value).pathname.toLowerCase();
    if (/\/(categoria|category|collections?)\//.test(path)) return "category";
    if (/\/(produto|products?)\//.test(path)) return "product";
    if (/\/(blog|artigos?|guides?)\//.test(path)) return "article";
    return "other";
  } catch {
    return "other";
  }
}

/** GSC query/page rows are candidates, never proof of harmful cannibalization. */
export function buildCannibalizationCandidates(
  rows: GscSearchAnalyticsRow[],
  limit = 30,
): CannibalizationCandidate[] {
  const grouped = new Map<
    string,
    Map<string, CannibalizationCandidate["pages"][number]>
  >();
  for (const row of rows) {
    const query = row.keys?.[0]?.trim();
    const rawPage = row.keys?.[1];
    if (!query || !rawPage) continue;
    const url = normalizedPage(rawPage);
    const pages =
      grouped.get(query) ??
      new Map<string, CannibalizationCandidate["pages"][number]>();
    const old = pages.get(url);
    const impressions = (old?.impressions ?? 0) + row.impressions;
    const clicks = (old?.clicks ?? 0) + row.clicks;
    pages.set(url, {
      url,
      impressions,
      clicks,
      position:
        impressions > 0
          ? ((old?.position ?? 0) * (old?.impressions ?? 0) +
              row.position * row.impressions) /
            impressions
          : row.position,
    });
    grouped.set(query, pages);
  }

  const candidates: CannibalizationCandidate[] = [];
  for (const [query, byUrl] of grouped) {
    const pages = sort(
      Array.from(byUrl.values()),
      (a, b) => b.impressions - a.impressions,
    );
    const impressions = pages.reduce((sum, page) => sum + page.impressions, 0);
    if (pages.length < 2 || impressions < 10) continue;
    candidates.push({
      query,
      impressions,
      clicks: pages.reduce((sum, page) => sum + page.clicks, 0),
      pages,
      samePageType: new Set(pages.map((page) => pageType(page.url))).size === 1,
    });
  }
  return sort(candidates, (a, b) => b.impressions - a.impressions).slice(
    0,
    limit,
  );
}
