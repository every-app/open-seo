import type { ModelMessage } from "ai";
import { reverse } from "remeda";
import { z } from "zod";
import {
  MAX_PAGE_URLS,
  pageUrlSchema,
  previewTags,
} from "@/server/mcp/tools/page-metadata";
import type { Activity, Turn } from "@/types/schemas/agent";
import { pageTagsSchema } from "@/types/schemas/projectContext";

// A tool result can include private query parameters and redirect targets.
// Only retain ordinary public paths. Never silently change which URL was read.
function publicPath(url: string) {
  return !/[?#]/.test(url) && pageUrlSchema.safeParse(url).success;
}

const scrape = z.object({
  finalUrl: z.string(),
  seo: pageTagsSchema.nullable(),
  content: z.string(),
});

export function rememberPages(
  name: string,
  data: Record<string, unknown>,
  item: Activity,
) {
  if (name === "scrape_page") {
    const page = scrape.safeParse(data).data;
    if (!page || !publicPath(page.finalUrl)) return;
    item.pageRead = {
      url: page.finalUrl,
      includedPageText: Boolean(page.content.trim()),
      tags: page.seo && previewTags(page.seo),
    };
    if (page.seo?.canonical && !publicPath(page.seo.canonical))
      delete item.pageRead.tags?.canonical;
  } else if (
    [
      "get_project_context",
      "get_audit_pages",
      "get_search_console_performance",
      "get_search_opportunities",
    ].includes(name) &&
    Array.isArray(data.pages)
  ) {
    const urls = data.pages.slice(0, MAX_PAGE_URLS).flatMap((value) => {
      const url = z.object({ url: z.string() }).safeParse(value).data?.url;
      return url && publicPath(url) ? [url] : [];
    });
    if (urls.length) item.pageUrls = urls;
  }
}

// The current question and explicit reply take precedence over older context.
export function conversationContext(
  turn: Turn,
  previous: Turn[],
  replyTo?: Turn,
) {
  const turns = [turn, ...(replyTo ? [replyTo] : []), ...reverse(previous)];
  const urls = new Set<string>();
  const reads = [];
  for (const { question, activity, updatedAt } of turns) {
    for (const link of question.match(/https?:\/\/[^\s<>"'`]+/gi) ?? []) {
      const url = link.replace(/[.,!;)\]]+$/, "");
      if (pageUrlSchema.safeParse(url).success) urls.add(url);
    }
    for (const action of reverse(activity)) {
      if (action.failed || action.startedAt) continue;
      for (const url of action.pageUrls ?? []) urls.add(url);
      if (action.pageRead && reads.length < MAX_PAGE_URLS) {
        const { url, tags, includedPageText } = action.pageRead;
        reads.push({
          url,
          tags,
          readAt: updatedAt,
          coverage: includedPageText
            ? "The check returned page text. Only tag previews are retained."
            : "The check returned no page text.",
        });
      }
    }
  }
  const messages: ModelMessage[] = [];
  for (const prior of previous) {
    messages.push({ role: "user", content: prior.question });
    const summary = [
      prior.answer.slice(-5000),
      ...prior.activity.map(
        (a) =>
          (a.quote ? "Reply to: " : "") +
          a.title +
          (a.startedAt ? " unconfirmed" : a.failed ? " failed" : "") +
          (a.url ? " " + a.url : ""),
      ),
    ].join("\n");
    if (summary) messages.push({ role: "assistant", content: summary });
  }
  return {
    messages,
    pageUrls: [...urls].slice(0, MAX_PAGE_URLS),
    recentPublicPageReads: reads,
  };
}
