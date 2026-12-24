import { useReadOnly } from "@/client/features/team/readOnly";
import { Tool } from "@/client/navigation/items";
import { ToolPageHead } from "@/client/navigation/ToolPageHead";
import { localTrackersQueryOptions } from "./queries";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  WarningIcon,
  CaretRightIcon,
  MapPinIcon,
  PlusIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  ConfirmAction,
  PageFrame,
  Panel,
  SectionMessage,
  Spinner,
  StartSteps,
} from "@/client/components/optic";
import {
  deleteLocalTracker,
  type listLocalTrackers,
} from "@/serverFunctions/local-seo";
import { formatNextCheck } from "@/client/features/rank-tracking/scheduleTime";
import { localAreaLabel, localGridLocation } from "@/shared/local-seo";
import { scheduleLabel } from "@/shared/rank-tracking";
import { LOCAL_AREAS, localAreaOf } from "./localAreas";
import {
  LocalListSkipNotices,
  ScheduledLocalChecksPausedNotice,
} from "./LocalNotices";
import { checkDay, GridGlyph } from "./LocalParts";
import { useDistanceUnit } from "./useDistanceUnit";

type Tracker = Awaited<ReturnType<typeof listLocalTrackers>>[number];

const DESCRIPTION =
  "See where each business shows up on Google Maps, point by point across the area around it.";

/** The tracked businesses, or how to start when there are none. */
export function LocalTrackerList({
  projectId,
  onAdd,
}: {
  projectId: string;
  onAdd: () => void;
}) {
  const readOnly = useReadOnly();
  const query = useQuery(localTrackersQueryOptions(projectId));
  const [deleteTarget, setDeleteTarget] = useState<Tracker | null>(null);
  const firstVisit = query.isSuccess && query.data.length === 0;
  const trackers = query.data ?? [];
  const hasScheduledCheck = trackers.some(
    (tracker) => tracker.scheduleInterval !== "manual",
  );
  const creditSkips = trackers.filter(
    (tracker) => tracker.lastSkipReason === "insufficient_credits",
  ).length;
  const planSkips = trackers.filter(
    (tracker) => tracker.lastSkipReason === "plan_required",
  ).length;

  return (
    <PageFrame
      head={
        <ToolPageHead
          tool={Tool.RankTracking}
          description={DESCRIPTION}
          actions={
            readOnly || firstVisit ? null : (
              <button
                type="button"
                className="o-btn o-btn-primary"
                onClick={onAdd}
              >
                <PlusIcon aria-hidden />
                Add business
              </button>
            )
          }
        />
      }
    >
      {!readOnly && (
        <>
          <ScheduledLocalChecksPausedNotice
            hasScheduledCheck={hasScheduledCheck}
          />
          <LocalListSkipNotices
            creditSkips={creditSkips}
            planSkips={planSkips}
          />
        </>
      )}
      {firstVisit ? (
        readOnly ? (
          <section className="o-panel o-thick o-cast">
            <SectionMessage size="page" title="No tracked businesses yet" />
          </section>
        ) : (
          <StartPanel onAdd={onAdd} />
        )
      ) : (
        <section
          key={query.isPending ? "loading" : "loaded"}
          className="o-panel o-thick o-cast"
          aria-labelledby="ls-list-title"
        >
          <header className="o-res-head">
            <h2 className="o-panel-title" id="ls-list-title">
              Tracked businesses
              {query.data ? (
                <span className="o-count">{query.data.length}</span>
              ) : null}
            </h2>
          </header>
          {query.isPending ? (
            <ListGhost />
          ) : query.isError ? (
            <SectionMessage
              icon={WarningIcon}
              tone="bad"
              title="Couldn't load your businesses"
              divider
              actions={
                <button
                  type="button"
                  className="o-btn o-btn-secondary o-sm"
                  disabled={query.isFetching}
                  onClick={() => void query.refetch()}
                >
                  {query.isFetching ? <Spinner size="xs" /> : null}
                  Try again
                </button>
              }
            >
              {getStandardErrorMessage(query.error, "Something went wrong.")}
            </SectionMessage>
          ) : (
            <ul className="o-ls-list">
              {query.data.map((tracker) => (
                <TrackerRow
                  key={tracker.id}
                  projectId={projectId}
                  tracker={tracker}
                  onDelete={
                    readOnly ? undefined : () => setDeleteTarget(tracker)
                  }
                />
              ))}
            </ul>
          )}
        </section>
      )}
      {deleteTarget ? (
        <DeleteDialog
          projectId={projectId}
          tracker={deleteTarget}
          onClose={() => setDeleteTarget(null)}
        />
      ) : null}
    </PageFrame>
  );
}

function TrackerRow({
  projectId,
  tracker,
  onDelete,
}: {
  projectId: string;
  tracker: Tracker;
  onDelete?: () => void;
}) {
  const unit = useDistanceUnit();
  const area = localAreaOf(tracker);
  const location = localGridLocation(tracker);
  const coverage = localAreaLabel(tracker, unit);
  const center = `${tracker.latitude}, ${tracker.longitude}`;
  const identity = [
    tracker.title,
    tracker.gridName,
    tracker.gridCity,
    center,
    coverage,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="o-ls-biz">
      <Link
        to="/p/$projectId/local-seo/$trackerId"
        params={{ projectId, trackerId: tracker.id }}
        search={{}}
        className="o-ls-biz-link"
        aria-label={`Open ${identity}`}
      >
        <span className="o-ls-biz-art">
          <GridGlyph size={tracker.gridSize} />
        </span>
        <span className="o-ls-biz-main">
          <b title={tracker.title}>{tracker.title}</b>
          <small>{tracker.address ?? "No public address"}</small>
        </span>
        <span className="o-ls-biz-main o-ls-biz-location">
          <b>
            <MapPinIcon aria-hidden />
            {tracker.gridName ?? location}
          </b>
          {tracker.gridName || tracker.gridCity ? (
            <small>{tracker.gridName ? location : center}</small>
          ) : null}
        </span>
        <span className="o-ls-biz-area">
          {area ? <b>{LOCAL_AREAS[area].name}</b> : null}
          <small>{coverage}</small>
        </span>
        <span className="o-ls-biz-sched">
          {tracker.lastSkipReason ? (
            <>
              <span
                className="o-ls-biz-skip"
                title={
                  tracker.lastSkipReason === "plan_required"
                    ? "The last scheduled check was skipped: scheduled checks need a paid plan"
                    : tracker.lastSkipReason === "no_keywords"
                      ? "The last scheduled check was skipped: no keywords tracked"
                      : "The last scheduled check was skipped: not enough credits"
                }
              >
                <WarningIcon aria-hidden />
                Skipped
              </span>
              <small>{scheduleLabel(tracker.scheduleInterval)}</small>
            </>
          ) : (
            <>
              <b>{scheduleLabel(tracker.scheduleInterval)}</b>
              {tracker.scheduleInterval !== "manual" && tracker.nextCheckAt ? (
                <small
                  title={`Next check ${formatNextCheck(tracker.nextCheckAt)}`}
                >
                  Next {checkDay(tracker.nextCheckAt)}
                </small>
              ) : null}
            </>
          )}
        </span>
        {/* Room for the delete button, which can't sit inside the link. */}
        <span aria-hidden />
        <CaretRightIcon className="o-ls-chev" aria-hidden />
      </Link>
      {onDelete && (
        <button
          type="button"
          className="o-btn o-btn-quiet o-sm o-icon-btn o-ls-biz-del"
          aria-label={`Delete grid for ${identity}`}
          title="Delete grid"
          onClick={onDelete}
        >
          <TrashIcon aria-hidden />
        </button>
      )}
    </li>
  );
}

function ListGhost() {
  return (
    <ul className="o-ls-list" aria-busy aria-label="Loading businesses">
      {[180, 240, 150].map((width) => (
        <li key={width} className="o-ls-biz o-ls-biz-ghost">
          <span className="o-ls-biz-link">
            <span className="o-ls-biz-art">
              <span className="o-ghost" style={{ width: 20, height: 20 }} />
            </span>
            <span className="o-ls-biz-main">
              <span className="o-ghost" style={{ width, height: 10 }} />
              <span
                className="o-ghost"
                style={{ width: width + 60, height: 8, marginTop: 8 }}
              />
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** First visit: the action, then what local tracking does in three steps. */
function StartPanel({ onAdd }: { onAdd: () => void }) {
  return (
    <Panel labelledBy="ls-start-title">
      <SectionMessage
        size="page"
        icon={MapPinIcon}
        title="Track where you rank on Google Maps"
        titleId="ls-start-title"
        actions={
          <button type="button" className="o-btn o-btn-primary" onClick={onAdd}>
            <PlusIcon aria-hidden />
            Add business
          </button>
        }
      />
      <StartSteps
        steps={[
          {
            title: "Find the listing",
            body: "Search the business name and its city.",
          },
          {
            title: "Choose keywords and an area",
            body: "From a neighborhood to a whole metro area.",
          },
          {
            title: "Check rankings",
            body: "Each check runs one search per keyword at every point.",
          },
        ]}
      />
    </Panel>
  );
}

function DeleteDialog({
  projectId,
  tracker,
  onClose,
}: {
  projectId: string;
  tracker: Tracker;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const unit = useDistanceUnit();
  const remove = useMutation({
    mutationFn: () =>
      deleteLocalTracker({ data: { projectId, trackerId: tracker.id } }),
    onSuccess: async ({ deleted }) => {
      if (!deleted) {
        toast.error(
          "Wait for the current check to finish, then delete this grid.",
        );
        return;
      }
      // Drop the detail entry too, or a later visit to that URL renders the
      // deleted business from cache before the refetch fails.
      queryClient.removeQueries({
        queryKey: ["localSeo", projectId, "tracker", tracker.id],
      });
      await queryClient.invalidateQueries({
        queryKey: ["localSeo", projectId, "trackers"],
      });
      onClose();
      toast.success("Grid deleted");
    },
  });
  return (
    <ConfirmAction
      title={`Delete ${tracker.gridName ? `“${tracker.gridName}”` : "this grid"} for ${tracker.title}?`}
      confirmLabel="Delete grid"
      pending={remove.isPending}
      onClose={onClose}
      onConfirm={() => remove.mutate()}
    >
      <p>
        <b>{localGridLocation(tracker)}</b> · {localAreaLabel(tracker, unit)}
      </p>
      {tracker.gridCity && (
        <p>
          Google Maps · {tracker.latitude}, {tracker.longitude}
        </p>
      )}
      <p>This permanently deletes the grid’s keywords and ranking history.</p>
    </ConfirmAction>
  );
}
