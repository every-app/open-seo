import { copyLines } from "@/client/components/optic";
import {
  ArrowSquareOutIcon,
  MagnifyingGlassIcon,
  CopyIcon,
} from "@phosphor-icons/react";
import { safeHttpUrl } from "@/shared/safe-url";
import {
  DEFAULT_BACKLINKS_SPAM_THRESHOLD,
  type BacklinksTab,
} from "@/types/schemas/backlinks";

export const AUTHORITY_HELP = "A score from 0 to 100 based on incoming links.";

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

export function LookUpButton({
  domain,
  onLookUp,
}: {
  domain: string;
  onLookUp: (domain: string) => void;
}) {
  return (
    <button
      type="button"
      className="o-btn o-btn-quiet o-sm o-icon-btn"
      aria-label={`Look up links to ${domain}`}
      title="Look up this site's backlinks in a new tab"
      tabIndex={-1}
      onClick={() => onLookUp(domain)}
    >
      <MagnifyingGlassIcon aria-hidden />
    </button>
  );
}

export function PageActions({ page }: { page: string }) {
  return (
    <>
      <button
        type="button"
        className="o-btn o-btn-quiet o-sm o-icon-btn"
        aria-label="Copy URL"
        title="Copy URL"
        tabIndex={-1}
        onClick={() => void copyLines([page], { one: "URL", many: "URLs" })}
      >
        <CopyIcon aria-hidden />
      </button>
      <OpenLink url={page} label="Open this page" />
    </>
  );
}
