import { MAX_HTML_BYTES, readTextUpTo } from "@/server/lib/audit/html-response";
import { classifyFetch } from "@/server/lib/audit/classify-fetch";
import type { CrawledPageResult } from "@/server/lib/audit/types";
import type { RenderedPage } from "@/server/lib/audit/rendered-page";
import type { PageFetchClass } from "@/shared/audit-fetch-class";
import { deterministicAuditRowId, sha256Hex } from "@/server/lib/audit/ids";
import { normalizeUrl } from "@/server/lib/audit/url-utils";
import type { CrawlThrottle } from "@/server/lib/audit/crawl-throttle";
import { publicFetch } from "@/server/lib/public-fetch";
import { crawlerHeadersFor, type CrawlerAccess } from "@/shared/crawler-access";
import { auditRequestHeaders } from "@/server/lib/audit/web-bot-auth";

/** Parse `Link: <url>; rel="canonical"` response headers. */
function parseLinkHeaderCanonical(
  linkHeader: string | null,
  pageUrl: string,
): string | null {
  if (!linkHeader) return null;
  for (const part of linkHeader.split(",")) {
    const match = part.match(/<([^>]+)>\s*;([^]*)/);
    if (!match) continue;
    if (/rel\s*=\s*"?canonical"?/i.test(match[2])) {
      return normalizeUrl(match[1].trim(), pageUrl, {
        keepTrackingParams: true,
      });
    }
  }
  return null;
}

/**
 * One warning per 429 so production shows what the edge answers: the
 * Retry-After, how fast it came back (Shopify refuses at its edge within
 * milliseconds), whether the request carried a crawler signature, and the
 * body's first words (Shopify writes `local_rate_limited`).
 */
async function logRateLimited(input: {
  url: string;
  response: Response;
  responseTimeMs: number;
  attempt: number;
  signed: boolean;
}) {
  const { url, response, responseTimeMs, attempt, signed } = input;
  let body = "";
  try {
    body = (await readTextUpTo(response.clone(), 80)).trim();
  } catch {
    // The snippet is only context for the log line.
  }
  console.warn("site_audit:rate_limited", {
    url,
    attempt,
    signed,
    responseTimeMs,
    retryAfter: response.headers.get("retry-after"),
    // Shopify's edge answers warm pages from Cloudflare's cache without
    // consulting its limiter; a HIT here would mean the 429 was cached.
    cfCacheStatus: response.headers.get("cf-cache-status"),
    // The two ids Shopify support asks for before it looks into a refusal.
    xRequestId: response.headers.get("x-request-id"),
    cfRay: response.headers.get("cf-ray"),
    body,
  });
}

async function logPage525(input: {
  auditId: string;
  url: string;
  attempt: number;
  startedAt: number;
  endedAt: number;
  headers: Headers;
}) {
  const { auditId, url, attempt, startedAt, endedAt, headers } = input;
  try {
    // Any site can supply these headers. cf-error-origin has no documented
    // list of safe values, so leave it out entirely.
    const cfRay = headers.get("cf-ray");
    const cfErrorType = headers.get("cf-error-type");
    console.warn("site_audit:page_525", {
      auditId,
      pageId: await deterministicAuditRowId(auditId, url),
      phase: "crawl",
      method: "GET",
      attempt,
      startedAt: new Date(startedAt).toISOString(),
      endedAt: new Date(endedAt).toISOString(),
      durationMs: endedAt - startedAt,
      status: 525,
      ...(cfRay && /^[0-9a-fA-F]{16}-[A-Z]{3}$/.test(cfRay) && { cfRay }),
      ...((cfErrorType === "525" || cfErrorType === "52x") && { cfErrorType }),
    });
  } catch {
    // A diagnostic failure must never turn the response into a crawl error.
  }
}

/**
 * Fetch one URL, pausing the whole chunk and retrying once while the site
 * 429s (see crawl-throttle.ts). `responseTimeMs` is measured from the last
 * attempt so backoff waiting never looks like a slow server.
 */
async function fetchPage(
  url: string,
  throttle: CrawlThrottle,
  access: CrawlerAccess | null | undefined,
  /** Hand a 429 straight back instead of backing off. */
  skipBackoff: boolean,
  hostedAuditId: string | undefined,
) {
  for (let attempt = 1; ; attempt++) {
    if (!(await throttle.ready())) return null;
    const startedAt = Date.now();
    const headers = await auditRequestHeaders(url, access);
    const fetchStartedAt = Date.now();
    // Manual redirect handling: each hop is recorded as its own page row and
    // its target is enqueued by the frontier, so redirect chains and loops are
    // detectable from the recorded rows. Trailing-slash redirects (/docs ->
    // /docs/) need no special handling: normalizeUrl preserves trailing
    // slashes, so /docs and /docs/ are distinct URLs and the redirect resolves
    // to its canonical target instead of cycling back to its own source.
    const response = await publicFetch(url, {
      headers: {
        Accept: "text/html,application/xhtml+xml",
        ...headers,
      },
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    const endedAt = Date.now();
    const result = {
      response,
      responseTimeMs: endedAt - startedAt,
      // A retry means an earlier attempt was 429'd; a 429 handed back after
      // the last retry is already classified rate_limited and needs no flag.
      rateLimited: attempt > 1,
    };
    if (response.status === 525 && hostedAuditId) {
      await logPage525({
        auditId: hostedAuditId,
        url,
        attempt,
        startedAt: fetchStartedAt,
        endedAt,
        headers: response.headers,
      });
    }
    if (response.status !== 429) {
      await throttle.recovered(url);
      return result;
    }
    await logRateLimited({
      url,
      response,
      responseTimeMs: result.responseTimeMs,
      attempt,
      signed: Object.keys(crawlerHeadersFor(url, access)).length > 0,
    });
    if (skipBackoff) return result;

    const retry = await throttle.backoff(
      url,
      response.headers.get("retry-after"),
    );
    // The shared cooldown applies even when this URL has no retries left.
    if (!retry) return result;
    await response.body?.cancel();
  }
}

/** Null leaves this URL deferred when the shared cooldown stops its fetch. */
export async function crawlPage(
  url: string,
  crawlDepth: number | null,
  inSitemap: boolean,
  throttle: CrawlThrottle,
  options: {
    /** Correlate hosted page fetch diagnostics with the persisted audit. */
    hostedAuditId?: string;
    /** Crawler-access headers for the audited host, when the org has one. */
    access?: CrawlerAccess | null;
    render?: (url: string) => Promise<RenderedPage>;
    /**
     * Shopify's edge throttles Cloudflare Workers before the store sees the
     * request, and waiting rarely helps. A rendered audit of a Shopify store
     * reads a throttled page through the renderer instead of backing off.
     */
    renderThrottled?: boolean;
  } = {},
): Promise<CrawledPageResult | null> {
  const { access, render } = options;
  const renderThrottled = Boolean(render && options.renderThrottled);
  const startTime = Date.now();

  try {
    const fetched = await fetchPage(
      url,
      throttle,
      access,
      renderThrottled,
      options.hostedAuditId,
    );
    if (!fetched) return null;
    const { response, responseTimeMs, rateLimited } = fetched;
    let statusCode = response.status;
    const xRobotsTag = response.headers.get("x-robots-tag");
    const headerCanonicalUrl = parseLinkHeaderCanonical(
      response.headers.get("link"),
      url,
    );

    if (statusCode >= 300 && statusCode < 400) {
      const location = response.headers.get("location");
      const redirectUrl = location ? normalizeUrl(location, url) : null;
      return emptyPageResult({
        url,
        statusCode,
        fetchClass: "ok",
        redirectUrl,
        responseTimeMs,
        xRobotsTag,
        headerCanonicalUrl,
        crawlDepth,
        inSitemap,
        rateLimited,
      });
    }

    const contentType = response.headers.get("content-type") ?? "";
    let isHtml = contentType.includes("text/html");
    let body = isHtml ? await readTextUpTo(response, MAX_HTML_BYTES) : "";
    let fetchClass = classifyFetch(
      statusCode,
      Boolean(response.headers.get("cf-mitigated")),
      body.slice(0, 4_000),
    );

    // Rendering replaces the body of a readable HTML page, a bot challenge, or
    // a throttled Shopify page with what the browser loaded. A block can be
    // any content type: a host's firewall need not answer with HTML. Redirects,
    // non-HTML files, origin errors, login walls and other rate limits keep
    // their existing paths. The direct response's timing and headers stay
    // authoritative.
    const challenged = fetchClass === "blocked" && statusCode !== 401;
    const throttled = renderThrottled && statusCode === 429;
    if (
      render &&
      (throttled ||
        challenged ||
        (isHtml && fetchClass === "ok" && statusCode < 400))
    ) {
      // Nothing reads a non-HTML refusal, and a render can take many seconds.
      if (!isHtml) await response.body?.cancel();
      try {
        const page = await render(url);
        body = page.html;
        isHtml = true;
        // A challenge's or a 429's status was never the page's. Browser Run
        // reports the status it loaded; Context returns only pages that loaded.
        if (challenged || throttled) statusCode = page.status ?? 200;
        // The renderer can be challenged where the direct fetch was not.
        fetchClass = classifyFetch(statusCode, false, body.slice(0, 4_000));
      } catch (error) {
        // A challenge that neither renderer passed stays blocked.
        if (!challenged && !throttled) throw error;
        // A throttled page neither renderer read is given up on as rate
        // limited, which pauses or stops the crawl like any other refusal.
        if (throttled) {
          await throttle.refuse(url, response.headers.get("retry-after"));
        }
      }
    }

    if (!isHtml || fetchClass !== "ok" || statusCode >= 400) {
      return emptyPageResult({
        url,
        statusCode,
        fetchClass,
        redirectUrl: null,
        responseTimeMs,
        xRobotsTag,
        headerCanonicalUrl,
        crawlDepth,
        inSitemap,
        // The body was still fetched and buffered; report its size so the
        // crawl window's byte budget sees blocked/error pages too.
        htmlBytes: body.length,
        rateLimited,
      });
    }

    // Dynamic import keeps the HTML parser out of the worker's startup
    // module graph: SiteAuditWorkflow is re-exported from src/server.ts, so
    // a static import would evaluate it in every isolate's baseline heap,
    // not just when an audit actually crawls.
    const { analyzeHtml } = await import("@/server/lib/audit/page-analyzer");
    const analysis = analyzeHtml(body, url, statusCode, responseTimeMs);
    // Rendered HTML can still be the loading shell (a weak render), so the
    // same check applies whether or not the page was rendered.
    const javascriptShell = analysis.javascriptShell === true;
    const robotsDirectives = [analysis.robotsMeta, xRobotsTag]
      .filter(Boolean)
      .join(",")
      .toLowerCase();
    const isIndexable = !robotsDirectives.includes("noindex");
    const headingCount = (level: number) =>
      analysis.headingOrder.filter((h) => h === level).length;

    // Parser strings can be V8 slices backed by the entire HTML body. Detach
    // the finished result before persistence queues retain it: otherwise a
    // few KB of metadata can keep ~2 MiB of decoded HTML alive per page.
    return structuredClone({
      id: crypto.randomUUID(),
      url,
      statusCode,
      fetchClass,
      redirectUrl: null,
      title: analysis.title,
      metaDescription: analysis.metaDescription,
      canonicalUrl: analysis.canonical
        ? (normalizeUrl(analysis.canonical, url, {
            keepTrackingParams: true,
          }) ?? analysis.canonical)
        : null,
      robotsMeta: analysis.robotsMeta,
      xRobotsTag,
      headerCanonicalUrl,
      ogTitle: analysis.ogTitle,
      ogDescription: analysis.ogDescription,
      ogImage: analysis.ogImage,
      h1Count: analysis.h1s.filter((h) => h.length > 0).length,
      h2Count: headingCount(2),
      h3Count: headingCount(3),
      h4Count: headingCount(4),
      h5Count: headingCount(5),
      h6Count: headingCount(6),
      headingOrder: analysis.headingOrder,
      wordCount: analysis.wordCount,
      contentHash:
        analysis.bodyText && !javascriptShell
          ? await sha256Hex(analysis.bodyText)
          : null,
      isHtml: true,
      javascriptShell,
      htmlBytes: body.length,
      rateLimited,
      imagesTotal: analysis.images.length,
      // Only a truly absent alt attribute counts: alt="" is the correct
      // markup for decorative images.
      imagesMissingAlt: analysis.images.filter((img) => img.alt === null)
        .length,
      images: analysis.images,
      links: analysis.links,
      hasStructuredData: analysis.hasStructuredData,
      hreflangTags: analysis.hreflangTags,
      isIndexable,
      responseTimeMs,
      crawlDepth,
      inSitemap,
    });
  } catch (error) {
    // Losing a durable cooldown must fail the workflow, not become a page
    // error that lets the scheduler continue making requests.
    if (throttle.checkpointFailed) throw error;
    const responseTimeMs = Date.now() - startTime;
    console.warn(`Failed to crawl ${url}:`, error);
    return emptyPageResult({
      url,
      statusCode: 0,
      fetchClass: "error",
      redirectUrl: null,
      responseTimeMs,
      xRobotsTag: null,
      headerCanonicalUrl: null,
      crawlDepth,
      inSitemap,
    });
  }
}

function emptyPageResult(input: {
  url: string;
  statusCode: number;
  fetchClass: PageFetchClass;
  redirectUrl: string | null;
  responseTimeMs: number;
  xRobotsTag: string | null;
  headerCanonicalUrl: string | null;
  crawlDepth: number | null;
  inSitemap: boolean;
  htmlBytes?: number;
  rateLimited?: boolean;
}): CrawledPageResult {
  return {
    id: crypto.randomUUID(),
    url: input.url,
    statusCode: input.statusCode,
    fetchClass: input.fetchClass,
    redirectUrl: input.redirectUrl,
    title: "",
    metaDescription: "",
    canonicalUrl: null,
    robotsMeta: null,
    xRobotsTag: input.xRobotsTag,
    headerCanonicalUrl: input.headerCanonicalUrl,
    ogTitle: null,
    ogDescription: null,
    ogImage: null,
    h1Count: 0,
    h2Count: 0,
    h3Count: 0,
    h4Count: 0,
    h5Count: 0,
    h6Count: 0,
    headingOrder: [],
    wordCount: 0,
    contentHash: null,
    isHtml: false,
    htmlBytes: input.htmlBytes ?? 0,
    rateLimited: input.rateLimited ?? false,
    imagesTotal: 0,
    imagesMissingAlt: 0,
    images: [],
    links: [],
    hasStructuredData: false,
    hreflangTags: [],
    isIndexable: false,
    responseTimeMs: input.responseTimeMs,
    crawlDepth: input.crawlDepth,
    inSitemap: input.inSitemap,
  };
}
