import { safeHttpUrl } from "@/shared/safe-url";
import type { Activity } from "@/types/schemas/agent";

export function isChatLink(href?: string): href is string {
  return !!href && (/^\/[a-z0-9]/i.test(href) || safeHttpUrl(href) !== null);
}

export function projectChangeUrl(item: Activity) {
  // Older turns also marked paid lookups as project changes.
  if (
    !item.changesProject ||
    item.failed ||
    item.startedAt ||
    !isChatLink(item.url) ||
    /^(Read|Get|Search|Research|Explore|Find|Crawl|Map|Generate|Enrich|Who) /.test(
      item.title,
    )
  )
    return;
  return item.url;
}
