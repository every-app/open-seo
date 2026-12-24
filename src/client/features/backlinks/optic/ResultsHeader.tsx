import type { ReactNode } from "react";
import { copyLines, ExportMenu, fmtInt, Seg } from "@/client/components/optic";
import type { BacklinksTab } from "@/types/schemas/backlinks";
import { exportRows } from "@/client/lib/exportRows";
import { buildBacklinksTabFilename, type BacklinksExport } from "../export";
import { plural, rowNoun } from "./shared";

export const VIEW_LABEL: Record<BacklinksTab, string> = {
  backlinks: "Links",
  domains: "Referring domains",
  pages: "Top pages",
};

export function ResultsHeader({
  tab,
  views,
  onTabChange,
  button,
  chips,
  allLinks,
  onAllLinksChange,
  status,
  exportTarget,
  shown,
  getExportTable,
}: {
  tab: BacklinksTab;
  views: BacklinksTab[];
  onTabChange: (tab: BacklinksTab) => void;
  button: ReactNode;
  chips: ReactNode;
  allLinks: boolean;
  onAllLinksChange: (all: boolean) => void;
  status?: ReactNode;
  exportTarget: string;
  shown: number;
  getExportTable: () => BacklinksExport;
}) {
  const noun = rowNoun(tab, allLinks);
  return (
    <>
      <header className="o-res-head bl-res-head">
        <h2 className="o-sr" id="bl-res-title">
          {VIEW_LABEL[tab]}
        </h2>
        <div className="bl-head-main">
          <Seg
            label="Show"
            value={tab}
            onChange={onTabChange}
            options={views.map((view) => ({
              value: view,
              label: VIEW_LABEL[view],
            }))}
          />
          <span className="bl-head-sep" aria-hidden />
          {button}
        </div>
        <div className="bl-head-tools">
          {status}
          {tab === "backlinks" ? (
            <Seg
              size="sm"
              label="Links per domain"
              value={allLinks ? "all" : "one"}
              onChange={(value) => onAllLinksChange(value === "all")}
              options={[
                { value: "one", label: "One per domain" },
                { value: "all", label: "All links" },
              ]}
            />
          ) : null}
          <ExportMenu
            disabled={shown === 0}
            label={`Export ${fmtInt(shown)} ${plural(shown, noun)} on this page`}
            onExport={(format) =>
              void exportRows({
                format,
                feature: `backlinks_${tab}`,
                ...getExportTable(),
                filename: buildBacklinksTabFilename(tab, exportTarget),
              })
            }
            onCopy={() =>
              void copyLines(
                getExportTable()
                  .rows.map((row) => row[0])
                  .filter(
                    (value): value is string => typeof value === "string",
                  ),
                tab === "pages"
                  ? { one: "URL", many: "URLs" }
                  : { one: "domain", many: "domains" },
              )
            }
            copyLabel={tab === "pages" ? "Copy URLs" : "Copy domains"}
          />
        </div>
      </header>
      {chips ? <div className="o-filters bl-chips">{chips}</div> : null}
    </>
  );
}
