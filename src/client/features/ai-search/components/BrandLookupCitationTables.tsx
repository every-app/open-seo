import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import { fmtInt, type GridColumn, Favicon } from "@/client/components/optic";
import { safeHttpUrl } from "@/shared/safe-url";
import {
  formatPlatformLabel,
  PLATFORM_SHORT_LABEL,
} from "@/client/features/ai-search/platformLabels";
import type { BrandLookupResult } from "@/types/schemas/ai-search";
import { ModelIcon } from "./marks";

export type TopPageRow = BrandLookupResult["topPages"][number];
export type TopQueryRow = BrandLookupResult["topQueries"][number];
type Platform = TopPageRow["platform"];

function platformColumn<T extends { platform: Platform }>(): GridColumn<T> {
  return {
    id: "platform",
    header: "Platform",
    width: "112px",
    hideBelow: 640,
    cell: (row) => (
      <span className="bl-platform" title={formatPlatformLabel(row.platform)}>
        <ModelIcon k={row.platform} />
        {PLATFORM_SHORT_LABEL[row.platform]}
      </span>
    ),
  };
}

function count(value: number | null) {
  return value == null ? <span className="o-nil">–</span> : fmtInt(value);
}

function urlPath(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    const path = `${url.pathname}${url.search}`;
    return path === "/" ? "" : path;
  } catch {
    return "";
  }
}

function normalizeDomain(value: string): string {
  return value.replace(/^www\./i, "").toLowerCase();
}

/**
 * The lookup targets a domain with include_subdomains, so the target's own
 * pages can surface under any subdomain (docs.acme.com for acme.com): those
 * are marked as yours too.
 */
function isTargetDomain(domain: string, targetDomain: string): boolean {
  const candidate = normalizeDomain(domain);
  const target = normalizeDomain(targetDomain);
  return candidate === target || candidate.endsWith(`.${target}`);
}

/** A cited page: site first, then its path, linking out. */
function PageCell({
  row,
  targetDomain,
}: {
  row: TopPageRow;
  targetDomain: string | null;
}) {
  // Provider URLs are untrusted: only http(s) links become clickable.
  const href = safeHttpUrl(row.url);
  const domain = normalizeDomain(row.domain ?? "");
  const path = urlPath(row.url);
  const own =
    targetDomain != null &&
    row.domain != null &&
    isTargetDomain(row.domain, targetDomain);
  const body = (
    <>
      <span className="bl-page-top">
        <Favicon domain={domain} />
        <b>{domain || row.url}</b>
        {own ? <span className="bl-you">You</span> : null}
        {href ? <ArrowSquareOutIcon className="bl-ext" aria-hidden /> : null}
      </span>
      {path ? <span className="bl-page-path">{path}</span> : null}
    </>
  );
  return href ? (
    <a
      className="bl-page"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={row.url}
    >
      {body}
    </a>
  ) : (
    <span className="bl-page" title={row.url}>
      {body}
    </span>
  );
}

const SHOWN_PROMPTS = 2;

/**
 * The sampled prompts whose answers cited this page, each one click from
 * Prompt Explorer. Two show; the rest open in place.
 */
function CitedForCell({
  keywords,
  projectId,
  brand,
}: {
  keywords: TopPageRow["keywords"];
  projectId: string;
  brand: string;
}) {
  const [open, setOpen] = useState(false);
  if (keywords.length === 0) return <span className="o-nil">–</span>;
  const shown = open ? keywords : keywords.slice(0, SHOWN_PROMPTS);
  const hidden = keywords.length - shown.length;
  return (
    <ul className="bl-cited">
      {shown.map((keyword) => (
        <li key={keyword.question}>
          <Link
            to="/p/$projectId/prompt-explorer"
            params={{ projectId }}
            search={{ q: keyword.question, hb: brand || undefined }}
            title="Ask this prompt in Prompt Explorer"
          >
            {keyword.question}
          </Link>
          {keyword.aiSearchVolume != null ? (
            <span
              className="bl-cited-vol"
              title="AI search volume of this prompt"
            >
              {fmtInt(keyword.aiSearchVolume)}
            </span>
          ) : null}
        </li>
      ))}
      {hidden > 0 || open ? (
        <li>
          <button
            type="button"
            className="bl-more"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? "Show fewer" : `${hidden} more`}
          </button>
        </li>
      ) : null}
    </ul>
  );
}

export function pageColumns({
  showPlatform,
  targetDomain,
  projectId,
  brand,
}: {
  showPlatform: boolean;
  targetDomain: string | null;
  projectId: string;
  brand: string;
}): GridColumn<TopPageRow>[] {
  return [
    {
      id: "url",
      header: "Cited page",
      width: "minmax(200px, 1.1fr)",
      help: "A page cited as a source in AI answers where the searched brand or domain appears.",
      cell: (row) => <PageCell row={row} targetDomain={targetDomain} />,
    },
    ...(showPlatform ? [platformColumn<TopPageRow>()] : []),
    {
      id: "keywords",
      header: "Cited for",
      width: "minmax(200px, 1fr)",
      help: "Example prompts from the fetched sample where this page was cited.",
      hideBelow: 720,
      cell: (row) => (
        <CitedForCell
          keywords={row.keywords}
          projectId={projectId}
          brand={brand}
        />
      ),
    },
    {
      id: "mentions",
      header: "Mentions",
      width: "100px",
      align: "end",
      sortable: true,
      help: "How many AI answers cite this page, as the provider reports it.",
      hideBelow: 520,
      cell: (row) => count(row.mentions),
    },
    {
      id: "capturedVolume",
      header: "AI search volume",
      width: "144px",
      align: "end",
      sortable: true,
      help: "Estimated monthly prompt demand the provider reports for this cited page, across prompts where the searched brand or domain appears.",
      cell: (row) => count(row.capturedVolume),
    },
  ];
}

export function queryColumns({
  showPlatform,
  projectId,
  brand,
}: {
  showPlatform: boolean;
  projectId: string;
  brand: string;
}): GridColumn<TopQueryRow>[] {
  return [
    {
      id: "question",
      header: "Prompt",
      width: "minmax(220px, 1fr)",
      help: "A sampled prompt whose AI answer cited the searched brand or domain in its text or sources. The prompt itself may not name the brand.",
      cell: (row) => (
        <span className="bl-q">
          <Link
            className="bl-q-text"
            to="/p/$projectId/prompt-explorer"
            params={{ projectId }}
            search={{ q: row.question, hb: brand || undefined }}
            title="Ask this prompt in Prompt Explorer"
          >
            {row.question}
          </Link>
          {row.brandsMentioned.length > 0 ? (
            <span className="bl-q-sub">
              Brands named: {row.brandsMentioned.slice(0, 5).join(", ")}
            </span>
          ) : null}
        </span>
      ),
    },
    ...(showPlatform ? [platformColumn<TopQueryRow>()] : []),
    {
      id: "aiSearchVolume",
      header: "AI search volume",
      width: "144px",
      align: "end",
      sortable: true,
      help: "Estimated monthly search demand for this prompt's topic. This is prompt demand, not the number of brand mentions.",
      cell: (row) => count(row.aiSearchVolume),
    },
  ];
}
