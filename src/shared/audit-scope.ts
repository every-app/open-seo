/**
 * Crawl scope for a site audit: either the whole hostname or a single
 * subfolder (the entered path and everything under it).
 */
import { z } from "zod";

export const AUDIT_CRAWL_SCOPES = ["domain", "subfolder"] as const;

export type AuditCrawlScope = (typeof AUDIT_CRAWL_SCOPES)[number];

export const auditCrawlScopeSchema = z.enum(AUDIT_CRAWL_SCOPES);

export const AUDIT_SCOPE_SUBFOLDER_PATH_ERROR =
  "Add a path to use Subfolder (e.g. example.com/blog)";

function parseAuditUrl(input: string): URL | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const withScheme = /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    return new URL(withScheme);
  } catch {
    return null;
  }
}

/**
 * Normalized subfolder prefix from a URL or bare host/path, without a trailing
 * slash. Returns null for root inputs (`example.com`, `https://example.com/`).
 */
export function extractAuditPathPrefix(input: string): string | null {
  const parsed = parseAuditUrl(input);
  if (!parsed) return null;
  const trimmed = parsed.pathname.replace(/\/+$/, "");
  return trimmed === "" ? null : trimmed;
}

/** Root URLs default to domain scope; URLs with a path default to subfolder. */
export function defaultAuditCrawlScope(input: string): AuditCrawlScope {
  return extractAuditPathPrefix(input) ? "subfolder" : "domain";
}

/**
 * True when `url`'s path is the prefix itself or a descendant of it.
 * Segment-bounded so `/lincoln` matches `/lincoln/about`, not `/lincoln-newark`.
 */
export function isUrlWithinPathPrefix(
  url: string,
  pathPrefix: string,
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const normalized = pathPrefix.replace(/\/+$/, "");
  if (!normalized) return true;
  return (
    parsed.pathname === normalized ||
    parsed.pathname.startsWith(`${normalized}/`)
  );
}

/**
 * Relates a sitemap's directory to a scoped subfolder per the Sitemaps
 * protocol: a sitemap at `/a/sitemap.xml` governs `/a/*`, so sitemaps inside
 * the subfolder or in an ancestor directory (like `/sitemap.xml`) are relevant,
 * while sitemaps in a sibling directory (like `/other-branch/sitemap.xml`)
 * belong to a different section.
 */
export function classifySitemapForPathPrefix(
  sitemapUrl: string,
  pathPrefix: string,
): "inside" | "ancestor" | "outside" {
  let parsed: URL;
  try {
    parsed = new URL(sitemapUrl);
  } catch {
    return "outside";
  }
  const normalized = pathPrefix.replace(/\/+$/, "");
  if (!normalized) return "inside";
  const scopeDir = `${normalized}/`;
  const lastSlash = parsed.pathname.lastIndexOf("/");
  const sitemapDir =
    lastSlash >= 0 ? parsed.pathname.slice(0, lastSlash + 1) : "/";

  if (sitemapDir.startsWith(scopeDir)) return "inside";
  if (scopeDir.startsWith(sitemapDir)) return "ancestor";
  return "outside";
}
