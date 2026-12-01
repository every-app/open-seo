import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import { safeHttpUrl } from "@/shared/safe-url";
import {
  DEFAULT_BACKLINKS_SPAM_THRESHOLD,
  type BacklinksTab,
} from "@/types/schemas/backlinks";

export const AUTHORITY_HELP =
  "DataForSEO's score, 0–100, from the links pointing to it.";

export const SPAM_HELP = `${DEFAULT_BACKLINKS_SPAM_THRESHOLD} or higher is likely spam.`;

/** What one row of each view is, for counts, exports and messages. */
export const ROW_NOUN: Record<
  BacklinksTab | "allLinks",
  { one: string; many: string }
> = {
  backlinks: { one: "linking domain", many: "linking domains" },
  allLinks: { one: "link", many: "links" },
  domains: { one: "referring domain", many: "referring domains" },
  pages: { one: "page", many: "pages" },
};

export function rowNoun(tab: BacklinksTab, allLinks: boolean) {
  return ROW_NOUN[tab === "backlinks" && allLinks ? "allLinks" : tab];
}

export function plural(count: number, noun: { one: string; many: string }) {
  return count === 1 ? noun.one : noun.many;
}

/** A quiet row button that opens a page from the provider's data, http(s) only. */
export function OpenLink({
  url,
  label,
}: {
  url: string | null;
  label: string;
}) {
  const safe = url ? safeHttpUrl(url) : null;
  if (!safe) return null;
  return (
    <a
      className="o-btn o-btn-quiet o-sm o-icon-btn"
      href={safe}
      target="_blank"
      rel="noreferrer"
      aria-label={label}
      title={label}
      tabIndex={-1}
    >
      <ArrowSquareOutIcon aria-hidden />
    </a>
  );
}
