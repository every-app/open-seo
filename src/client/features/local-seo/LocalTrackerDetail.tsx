import { useReadOnly } from "@/client/features/team/readOnly";
import { localTrackerQueryOptions } from "./queries";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  WarningIcon,
  GearSixIcon,
  GridNineIcon,
  PlayIcon,
  MagnifyingGlassMinusIcon,
} from "@phosphor-icons/react";
import type { getLocalTracker } from "@/serverFunctions/local-seo";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";
import {
  PageFrame,
  PageHead,
  SectionMessage,
  Spinner,
} from "@/client/components/optic";
import { formatNextCheck } from "@/client/features/rank-tracking/scheduleTime";
import {
  isLocalScanActive,
  localAreaLabel,
  localGridLocation,
  LocalScanStatus,
} from "@/shared/local-seo";
import { scheduleLabel } from "@/shared/rank-tracking";
import { LocalAreaDialog } from "./LocalAreaDialog";
import { LocalConfigureDialog } from "./LocalConfigureDialog";
import { LocalKeywordMap } from "./LocalKeywordMap";
import { LocalKeywordsDialog } from "./LocalKeywordsDialog";
import { LocalKeywordsTable, latestKeywordScan } from "./LocalKeywordsTable";
import { CheckDialog, CheckMeter } from "./LocalCheck";
import { DetailHead, DetailLoading } from "./LocalDetailHead";
import {
  LocalTrackerSkipNotice,
  ScheduledLocalChecksPausedNotice,
} from "./LocalNotices";
import { LOCAL_AREAS, localAreaOf } from "./localAreas";
import { useDistanceUnit } from "./useDistanceUnit";
import type { LocalSeoSearch } from "@/types/schemas/local-seo-search";

type TrackerData = Awaited<ReturnType<typeof getLocalTracker>>;

export function LocalTrackerDetail({
  projectId,
  trackerId,
  search,
  onSearchChange,
}: {
  projectId: string;
  trackerId: string;
  search: LocalSeoSearch;
  onSearchChange: (search: LocalSeoSearch) => void;
}) {
  const query = useQuery({
    ...localTrackerQueryOptions(projectId, trackerId),
    refetchInterval: (state) =>
      state.state.data?.checks.some((check) => isLocalScanActive(check.status))
        ? 4000
        : false,
  });
  if (query.data)
    return (
      <TrackerContent
        projectId={projectId}
        data={query.data}
        search={search}
        onSearchChange={onSearchChange}
      />
    );
  if (query.isError) {
    // The only check the server makes on a well-formed link: the business
    // belongs to this project. Deleted, or a link from another project.
    const missing = getErrorCode(query.error) === "VALIDATION_ERROR";
    return (
      <PageFrame head={<PageHead title="Local SEO" />}>
        <section className="o-panel o-thick o-cast">
          <SectionMessage
            icon={missing ? MagnifyingGlassMinusIcon : WarningIcon}
            tone={missing ? "neutral" : "bad"}
            title={
              missing
                ? "This business isn't tracked in this project"
                : "Couldn't open this business"
            }
            actions={
              <>
                {missing ? null : (
                  <button
                    type="button"
                    className="o-btn o-btn-secondary o-sm"
                    disabled={query.isFetching}
                    onClick={() => void query.refetch()}
                  >
                    {query.isFetching ? <Spinner size="xs" /> : null}
                    Try again
                  </button>
                )}
                <Link
                  className={
                    missing
                      ? "o-btn o-btn-secondary o-sm"
                      : "o-btn o-btn-quiet o-sm"
                  }
                  to="/p/$projectId/local-seo"
                  params={{ projectId }}
                >
                  All businesses
                </Link>
              </>
            }
          >
            {missing
              ? "It may have been deleted, or the link is from another project."
              : getStandardErrorMessage(query.error, "Something went wrong.")}
          </SectionMessage>
        </section>
      </PageFrame>
    );
  }
  return <DetailLoading projectId={projectId} />;
}

function TrackerContent({
  projectId,
  data,
  search,
  onSearchChange,
}: {
  projectId: string;
  data: TrackerData;
  search: LocalSeoSearch;
  onSearchChange: (search: LocalSeoSearch) => void;
}) {
  const { tracker, keywords, checks, scans, estimate } = data;
  const unit = useDistanceUnit();
  const area = localAreaOf(tracker);
  const areaLabel = area
    ? LOCAL_AREAS[area].name
    : localAreaLabel(tracker, unit);
  const [confirming, setConfirming] = useState(false);
  const readOnly = useReadOnly();
  const [managingKeywords, setManagingKeywords] = useState(false);
  const [configuring, setConfiguring] = useState(false);
  const [changingArea, setChangingArea] = useState(false);
  const keyword =
    keywords.find((row) => row.id === search.keyword) ?? keywords[0];
  const latestScan = keyword && latestKeywordScan(scans, keyword.id);
  const selectedScan =
    scans.find(
      (scan) => scan.keywordId === keyword?.id && scan.id === search.scan,
    ) ?? latestScan;
  const active = checks.find((check) => isLocalScanActive(check.status));
  // Latest falls back to each keyword's newest results, so say when the map
  // shows an older check because the newest one returned none.
  const failedCheck =
    checks[0]?.status === LocalScanStatus.Failed &&
    selectedScan?.checkId !== checks[0].id
      ? checks[0]
      : null;
  const historyAvailable =
    checks.filter((check) => !isLocalScanActive(check.status)).length >= 2;
  const history = historyAvailable && search.view === "history";
  const openCheck =
    !readOnly && keywords.length && !active ? () => setConfirming(true) : null;
  const openKeywords =
    readOnly || active ? null : () => setManagingKeywords(true);

  return (
    <PageFrame
      head={
        <DetailHead
          projectId={projectId}
          title={tracker.title}
          description={
            <>
              {tracker.address ?? "No public address"}
              <span className="o-ls-sep" aria-hidden>
                ·
              </span>
              <wbr />
              <b className="o-ls-grid-name">
                {tracker.gridName ?? "Grid"} · {localGridLocation(tracker)}
              </b>
              <span className="o-ls-sep" aria-hidden>
                ·
              </span>
              <wbr />
              <span className="o-ls-nowrap">{areaLabel}</span>
              <span className="o-ls-sep" aria-hidden>
                ·
              </span>
              <wbr />
              <span className="o-ls-nowrap">
                {scheduleLabel(tracker.scheduleInterval)}
              </span>
              {tracker.scheduleInterval !== "manual" && tracker.nextCheckAt ? (
                <>
                  <span className="o-ls-sep" aria-hidden>
                    ·
                  </span>
                  <wbr />
                  <span className="o-ls-nowrap">
                    Next {formatNextCheck(tracker.nextCheckAt)}
                  </span>
                </>
              ) : null}
            </>
          }
          actions={
            !readOnly && (
              <>
                <button
                  type="button"
                  className="o-btn o-btn-quiet"
                  aria-label="Configure"
                  onClick={() => setConfiguring(true)}
                >
                  <GearSixIcon aria-hidden />
                  <span className="o-ls-lbl">Configure</span>
                </button>
                <button
                  type="button"
                  className="o-btn o-btn-secondary"
                  disabled={Boolean(active)}
                  title={active ? "Wait for the check to finish" : undefined}
                  aria-label="Change area"
                  onClick={() => setChangingArea(true)}
                >
                  <GridNineIcon aria-hidden />
                  <span className="o-ls-lbl">Change area</span>
                </button>
                {active ? (
                  <CheckMeter data={data} checkId={active.id} />
                ) : (
                  <button
                    type="button"
                    className="o-btn o-btn-primary"
                    disabled={!openCheck}
                    title={
                      keywords.length
                        ? undefined
                        : "Add keywords to check rankings"
                    }
                    onClick={() => openCheck?.()}
                  >
                    <PlayIcon aria-hidden />
                    Check rankings
                  </button>
                )}
              </>
            )
          }
        />
      }
    >
      {!readOnly && (
        <ScheduledLocalChecksPausedNotice
          hasScheduledCheck={tracker.scheduleInterval !== "manual"}
        />
      )}
      {!readOnly && !active ? (
        <LocalTrackerSkipNotice
          reason={tracker.lastSkipReason}
          onManageKeywords={openKeywords}
        />
      ) : null}
      <LocalKeywordMap
        projectId={projectId}
        data={data}
        keyword={keyword}
        selectedScan={selectedScan}
        historical={Boolean(selectedScan && selectedScan.id !== latestScan?.id)}
        failedCheck={failedCheck}
        search={search}
        onSearchChange={onSearchChange}
        onCheck={openCheck}
        onManageKeywords={openKeywords}
      />
      {keywords.length ? (
        <LocalKeywordsTable
          data={data}
          history={history}
          onHistoryChange={
            historyAvailable
              ? (next) =>
                  onSearchChange({
                    keyword: keyword?.id,
                    view: next ? "history" : undefined,
                  })
              : null
          }
          selectedKeywordId={keyword?.id}
          selectedScanId={selectedScan?.id}
          onSelect={(keywordId, scanId) =>
            onSearchChange({
              view: search.view,
              keyword: keywordId,
              scan: scanId,
            })
          }
          onManage={openKeywords}
        />
      ) : null}
      {managingKeywords && (
        <LocalKeywordsDialog
          projectId={projectId}
          trackerId={tracker.id}
          keywords={keywords}
          points={estimate.points}
          scheduleInterval={tracker.scheduleInterval}
          onClose={() => setManagingKeywords(false)}
        />
      )}
      {configuring && (
        <LocalConfigureDialog
          projectId={projectId}
          tracker={tracker}
          keywordCount={keywords.length}
          points={estimate.points}
          onClose={() => setConfiguring(false)}
        />
      )}
      {changingArea && (
        <LocalAreaDialog
          projectId={projectId}
          tracker={tracker}
          keywordCount={keywords.length}
          checkActive={Boolean(active)}
          onClose={() => setChangingArea(false)}
        />
      )}
      {confirming && (
        <CheckDialog
          projectId={projectId}
          data={data}
          onClose={() => setConfirming(false)}
          onStarted={() => {
            setConfirming(false);
            onSearchChange({ view: search.view, keyword: keyword?.id });
          }}
        />
      )}
    </PageFrame>
  );
}
