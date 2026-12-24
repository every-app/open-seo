import { MozAttribution } from "@/client/components/MozAttribution";
import { fmtInt } from "@/client/components/optic";
import type { MozBacklinksOverviewResult } from "@/server/features/backlinks/services/mozBacklinksSchema";
import { SeenDate } from "../optic/cells";
import { BacklinksOverview, Fact } from "../optic/OverviewPanel";

export const MOZ_DA_HELP =
  "Domain Authority estimates how likely a site is to rank on a scale of 0 to 100.";
export const MOZ_PA_HELP =
  "Page Authority estimates how likely a page is to rank on a scale of 0 to 100.";
export const MOZ_SPAM_HELP =
  "Spam Score is the share of sites with similar features that Google penalized or banned. Under 30% is low.";

export function MozOverviewPanel({
  data,
}: {
  data: MozBacklinksOverviewResult;
}) {
  const { metrics, scope } = data;
  const page = scope === "exact_url";
  return (
    <BacklinksOverview
      data={data}
      attribution={<MozAttribution />}
      linkUnit="pages"
      referringDomains={metrics.linkingDomains}
      linkCount={metrics.externalLinks}
      authority={page ? metrics.pageAuthority : metrics.domainAuthority}
      authorityHelp={page ? MOZ_PA_HELP : MOZ_DA_HELP}
      spamLabel="Spam score"
      spamHelp={MOZ_SPAM_HELP}
      spam={
        metrics.spamScore == null ? (
          <span className="o-v o-nil">–</span>
        ) : (
          <span className="o-v">{Math.round(metrics.spamScore)}%</span>
        )
      }
      historyNote={
        <span>
          {data.historyErrorCode
            ? "Couldn’t load monthly history."
            : "No monthly history is available for this target."}
        </span>
      }
    >
      <Fact label="Nofollow pages">{fmtInt(metrics.nofollowLinks)}</Fact>
      <Fact label="Lost linking pages">{fmtInt(metrics.lostLinks)}</Fact>
      <Fact label={page ? "Domain authority" : "Homepage authority"}>
        {fmtInt(page ? metrics.domainAuthority : metrics.pageAuthority)}
      </Fact>
      <Fact label="Last crawled">
        <SeenDate value={metrics.lastCrawled?.slice(0, 10)} />
      </Fact>
    </BacklinksOverview>
  );
}
