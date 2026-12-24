import { useReadOnly } from "@/client/features/team/readOnly";
import type { ReactNode } from "react";
import {
  FileCodeIcon,
  ShieldWarningIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { fmtInt } from "@/client/components/optic";
import type { AuditResultsData } from "@/client/features/audit/results/types";
import { ShopifyCrawlWarning } from "@/client/features/audit/results/ShopifyCrawlWarning";
import { ShopifyRateLimitAlert } from "@/client/features/audit/results/ShopifyRateLimitAlert";
import { BotProtectionAdvice } from "@/client/features/audit/shared";
import { Notice } from "@/client/features/audit/display";
import { SUPPORT_EMAIL } from "@/client/lib/support";
import { AuditStatus } from "@/shared/audit-status";

/* ═══════════════ Notices ═══════════════ */

export function Notices({
  projectId,
  data,
  stoppedEarly,
}: {
  projectId: string;
  data: AuditResultsData;
  stoppedEarly: boolean;
}) {
  const readOnly = useReadOnly();
  const { audit, issueGroups } = data;
  const blockedCount = data.fetchClassCounts.blocked;
  const rateLimitedCount = data.fetchClassCounts.rate_limited;
  const unreadCount = data.fetchClassCounts.error;
  const rendered = audit.config.renderJavaScript === true;
  const crawlStopped = issueGroups.some(
    (group) => group.issueType === "crawl-rate-limited",
  );
  const hasShells = issueGroups.some(
    (group) => group.issueType === "javascript-rendering-suspected",
  );
  // Shopify stores get their own notices instead of the generic advice.
  const isShopify = audit.config.sitePlatform === "shopify";
  const shopifyRateLimited = isShopify && rateLimitedCount > 0;
  const shopifyBlocked = isShopify && !shopifyRateLimited && blockedCount > 0;
  const shopifyNotice = shopifyRateLimited || shopifyBlocked;

  const rows: ReactNode[] = [];
  if (stoppedEarly) {
    rows.push(
      <Notice
        key="stopped"
        tone="bad"
        icon={<WarningIcon />}
        title={`This audit stopped early, after ${fmtInt(data.pageCount)} ${data.pageCount === 1 ? "page" : "pages"}`}
      >
        The results cover everything it crawled before it stopped. Run it again,
        or email{" "}
        <a className="o-link" href={`mailto:${SUPPORT_EMAIL}`}>
          {SUPPORT_EMAIL}
        </a>{" "}
        if this keeps happening.
      </Notice>,
    );
  }
  if (!readOnly && shopifyRateLimited) {
    rows.push(
      <ShopifyRateLimitAlert
        key="shopify-429"
        projectId={projectId}
        audit={audit}
        rateLimitedCount={rateLimitedCount}
      />,
    );
  }
  if (!readOnly && shopifyBlocked) {
    rows.push(
      <ShopifyCrawlWarning key="shopify" projectId={projectId} audit={audit} />,
    );
  }
  if (!shopifyNotice && blockedCount > 0) {
    rows.push(
      <Notice
        key="blocked"
        icon={<ShieldWarningIcon />}
        title={
          audit.status === AuditStatus.Refused && rateLimitedCount === 0
            ? "This site's bot protection blocked our crawler"
            : `Bot protection blocked our crawler on ${fmtInt(blockedCount)} ${blockedCount === 1 ? "page" : "pages"}`
        }
      >
        <BotProtectionAdvice projectId={projectId} rendered={rendered} />
      </Notice>,
    );
  }
  if (!shopifyNotice && (rateLimitedCount > 0 || crawlStopped)) {
    rows.push(
      <Notice
        key="rate"
        icon={<ShieldWarningIcon />}
        title={
          crawlStopped
            ? "The crawl stopped early because of the site's rate limit"
            : `The site rate limited us on ${fmtInt(rateLimitedCount)} ${rateLimitedCount === 1 ? "page" : "pages"}`
        }
      >
        {crawlStopped
          ? "The site kept refusing pages, so some URLs were left unvisited and this report is incomplete. "
          : "Pages that answered 429 Too Many Requests couldn't be audited. "}
        Run it again after the limit resets, or ask the site owner to allow the{" "}
        <a
          className="o-link"
          href="https://openseo.so/docs/crawler"
          target="_blank"
          rel="noreferrer"
        >
          OpenSEO-Audit crawler
        </a>
        .
      </Notice>,
    );
  }
  if (hasShells) {
    rows.push(
      <Notice
        key="shells"
        icon={<FileCodeIcon />}
        title="Some pages may need JavaScript to show their content"
      >
        {rendered
          ? "They were still loading after rendering, so we couldn't check them."
          : "Turn on Render JavaScript and run the audit again to check them."}
      </Notice>,
    );
  }
  if (rendered && unreadCount > 0) {
    rows.push(
      <Notice
        key="unread"
        icon={<FileCodeIcon />}
        title={`We couldn't read ${fmtInt(unreadCount)} ${unreadCount === 1 ? "page" : "pages"}`}
      >
        To see them, open Pages and filter Crawl result by Failed.
      </Notice>,
    );
  }
  if (rows.length === 0) return null;
  return (
    <section
      className="o-panel o-thick o-cast o-notices"
      aria-label="Notes on this report"
    >
      {rows}
    </section>
  );
}
