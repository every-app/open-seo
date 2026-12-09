import { useQuery } from "@tanstack/react-query";
import { getAuditCapabilities } from "@/serverFunctions/audit";
import { parseDbTimestamp } from "@/client/lib/db-timestamp";

export function extractPathname(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

export function extractHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function formatStartedAt(dateStr: string): string {
  return parseDbTimestamp(dateStr).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Whether this deployment can render JavaScript in site audits. */
export function useAuditCapabilities(projectId: string) {
  return useQuery({
    queryKey: ["audit-capabilities", projectId],
    queryFn: () => getAuditCapabilities({ data: { projectId } }),
  });
}

/** What to do when a site's bot protection blocked the crawler. */
export function BotProtectionAdvice({
  projectId,
  rendered,
}: {
  projectId: string;
  /** Whether this audit already rendered JavaScript. */
  rendered: boolean;
}) {
  const canRender =
    useAuditCapabilities(projectId).data?.canRenderJavaScript === true;
  const desktopCrawlers = (
    <>
      <a
        href="https://github.com/PhialsBasement/LibreCrawl"
        target="_blank"
        rel="noreferrer"
      >
        LibreCrawl
      </a>{" "}
      or{" "}
      <a
        href="https://www.screamingfrog.co.uk/seo-spider/"
        target="_blank"
        rel="noreferrer"
      >
        Screaming Frog
      </a>
    </>
  );

  if (!rendered && canRender) {
    return (
      <>
        Turn on Render JavaScript and run the audit again. To avoid the extra
        cost, use a free desktop crawler like {desktopCrawlers}.
      </>
    );
  }
  return (
    <>
      {rendered ? "Rendering couldn't get past it. " : null}
      Try a free desktop crawler like {desktopCrawlers}.
    </>
  );
}
