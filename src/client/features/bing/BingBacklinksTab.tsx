import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { GridFoot } from "@/client/components/GridParts";
import {
  Btn,
  DataGrid,
  Pager,
  type GridColumn,
} from "@/client/components/optic";
import { QueryError } from "@/client/components/QueryState";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/client/components/ui/sheet";
import { BingConnectionLost } from "@/client/features/bing/BingConnectionNotices";
import {
  bingBacklinksOptions,
  bingErrorMessage,
  formatBingDay,
} from "@/client/features/bing/bingQueries";
import { formatCount } from "@/client/features/search-performance/SearchPerformanceColumns";
import { GhostRows } from "@/client/features/settings/optic/layout";
import { BING_PAGE_SIZES } from "@/types/schemas/bing";

type LinkedPage = { url: string; linkCount: number };

const COLUMNS: GridColumn<LinkedPage>[] = [
  {
    id: "url",
    header: "Page",
    width: "minmax(220px, 1fr)",
    cell: (row) => <span title={row.url}>{row.url}</span>,
  },
  {
    id: "links",
    header: "Inbound links",
    width: "128px",
    align: "end",
    cell: (row) => formatCount(row.linkCount),
  },
];

/** The site's pages ranked by the inbound links Bing counted in its newest
 *  weekly snapshot. A page opens the live list of pages linking to it. */
export function BingBacklinksTab({
  projectId,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: {
  projectId: string;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: (typeof BING_PAGE_SIZES)[number]) => void;
}) {
  const [linkedUrl, setLinkedUrl] = useState<string | null>(null);
  const pagesQuery = useQuery({
    ...bingBacklinksOptions(projectId, { page, pageSize }),
    placeholderData: keepPreviousData,
  });
  const result = pagesQuery.data;

  if (pagesQuery.isPending) {
    return (
      <div className="fk-wait">
        <GhostRows rows={6} label="Loading backlinks" />
      </div>
    );
  }
  if (!result) {
    return (
      <div className="fk-pad">
        <QueryError
          cause={pagesQuery.error}
          fallback={bingErrorMessage(
            pagesQuery.error,
            "Couldn't load Bing backlinks.",
          )}
          onRetry={() => void pagesQuery.refetch()}
          isRetrying={pagesQuery.isFetching}
        />
      </div>
    );
  }
  if (!result.connected) {
    return (
      <div className="fk-pad">
        <BingConnectionLost projectId={projectId} />
      </div>
    );
  }
  if (result.mode !== "pages") return null;

  return (
    <>
      <div className="fk-tools">
        {result.capturedOn
          ? `Pages with the most links from other sites, as Bing counted them on ${formatBingDay(result.capturedOn)}. OpenSEO refreshes this weekly.`
          : "Bing link counts arrive with the first sync and refresh weekly."}
      </div>
      {result.rows.length > 0 ? (
        <>
          <DataGrid
            label="Pages by inbound links"
            columns={COLUMNS}
            rows={result.rows}
            getRowId={(row) => row.url}
            actionsWidth="132px"
            actionsVisible
            rowActions={(row) => (
              <Btn
                variant="quiet"
                size="sm"
                onClick={() => setLinkedUrl(row.url)}
              >
                Linking pages
              </Btn>
            )}
          />
          <GridFoot
            page={page}
            pageSize={pageSize}
            pageSizes={BING_PAGE_SIZES}
            totalCount={result.totalCount}
            busy={pagesQuery.isFetching}
            onPage={onPageChange}
            onPageSize={onPageSizeChange}
          />
        </>
      ) : null}
      <LinkingPagesSheet
        projectId={projectId}
        url={linkedUrl}
        onClose={() => setLinkedUrl(null)}
      />
    </>
  );
}

function LinkingPagesSheet({
  projectId,
  url,
  onClose,
}: {
  projectId: string;
  url: string | null;
  onClose: () => void;
}) {
  const [page, setPage] = useState(1);
  const linksQuery = useQuery({
    ...bingBacklinksOptions(projectId, {
      url: url ?? undefined,
      page,
      pageSize: 50,
    }),
    enabled: url !== null,
    placeholderData: keepPreviousData,
  });
  const result = linksQuery.data;

  return (
    <Sheet
      open={url !== null}
      onOpenChange={(open) => {
        if (open) return;
        setPage(1);
        onClose();
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle className="break-all pr-8">{url}</SheetTitle>
          <SheetDescription>
            Pages on other sites linking here, live from Bing.
          </SheetDescription>
        </SheetHeader>
        <div className="fk-sheet">
          {linksQuery.isPending ? (
            <GhostRows rows={4} label="Loading linking pages" />
          ) : linksQuery.isError ? (
            <QueryError
              cause={linksQuery.error}
              fallback={bingErrorMessage(
                linksQuery.error,
                "Couldn't load linking pages from Bing.",
              )}
              onRetry={() => void linksQuery.refetch()}
              isRetrying={linksQuery.isFetching}
            />
          ) : !result?.connected ? (
            <BingConnectionLost
              projectId={projectId}
              reason={result && "reason" in result ? result.reason : undefined}
            />
          ) : result.mode !== "links" ? null : result.rows.length === 0 ? (
            <p className="text-(--o-ink-2)">
              Bing lists no linking pages for this URL.
            </p>
          ) : (
            <>
              <ul className="fk-links">
                {result.rows.map((link) => (
                  <li key={`${link.sourceUrl} ${link.anchorText ?? ""}`}>
                    <SafeExternalLink
                      url={link.sourceUrl}
                      label={link.sourceUrl}
                      className="fk-link"
                    />
                    {link.anchorText ? (
                      <small>Anchor: {link.anchorText}</small>
                    ) : null}
                  </li>
                ))}
              </ul>
              {result.totalPages > 1 ? (
                <footer className="o-res-foot">
                  <span className="o-tnum">
                    Page {page} of {result.totalPages}
                  </span>
                  <Pager
                    page={page}
                    pageCount={result.totalPages}
                    onPage={setPage}
                  />
                </footer>
              ) : null}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
