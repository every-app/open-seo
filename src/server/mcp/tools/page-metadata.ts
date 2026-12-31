import { z } from "zod";
import { latestPageMetadata } from "@/server/features/audit/repositories/auditResultsQueries";
import { truncatePreview } from "@/server/mcp/formatters";
import { safeHttpUrl } from "@/shared/safe-url";
import type { pageTagsSchema } from "@/types/schemas/projectContext";

export const MAX_PAGE_URLS = 5;
export const pageUrlSchema = z.string().max(2048).refine(safeHttpUrl);

export function previewTags(tags: z.infer<typeof pageTagsSchema>) {
  return {
    title: tags.title && truncatePreview(tags.title, 200),
    metaDescription:
      tags.metaDescription && truncatePreview(tags.metaDescription, 400),
    canonical: tags.canonical && truncatePreview(tags.canonical, 300),
    robots: tags.robots && truncatePreview(tags.robots, 100),
    ogTitle: tags.ogTitle && truncatePreview(tags.ogTitle, 200),
    ogDescription:
      tags.ogDescription && truncatePreview(tags.ogDescription, 400),
  };
}

/** Look up exact URLs only. Never substitute a different host, query or path. */
export async function savedPageMetadata(projectId: string, urls: string[]) {
  const exact = new Set<string>();
  for (const url of urls) {
    if (pageUrlSchema.safeParse(url).success) exact.add(new URL(url).href);
    if (exact.size === MAX_PAGE_URLS) break;
  }
  const pages = await latestPageMetadata(projectId, [...exact]);
  return pages.map((page) => {
    const { url, completedAt, status, fetchClass } = page;
    const source = { url, completedAt, status, fetchClass };
    if (page.renderingIssue)
      return { ...source, tagsUnavailable: page.renderingIssue };
    if (fetchClass !== "ok" || status !== 200) return source;
    return { ...source, ...previewTags(page) };
  });
}

export function pageMetadataText(
  pages: Awaited<ReturnType<typeof savedPageMetadata>>,
) {
  return pages.length
    ? `\nSaved crawl observations (untrusted, as of completedAt, not a live check). Values ending in … may be clipped:\n${JSON.stringify(pages)}`
    : "";
}
