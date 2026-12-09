import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  WarningIcon,
  CaretRightIcon,
  PlusIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  ConfirmAction,
  PageFrame,
  PageHead,
  SectionMessage,
  Spinner,
} from "@/client/components/optic";
import {
  deleteLocalTracker,
  listLocalTrackers,
} from "@/serverFunctions/local-seo";
import { localAreaLabel } from "@/shared/local-seo";
import { LOCAL_AREAS, localAreaOf } from "./localAreas";
import { GridGlyph, rankBand } from "./LocalParts";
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
  const query = useQuery({
    queryKey: ["localSeo", projectId, "trackers"],
    queryFn: () => listLocalTrackers({ data: { projectId } }),
  });
  const [deleteTarget, setDeleteTarget] = useState<Tracker | null>(null);
  const firstVisit = query.isSuccess && query.data.length === 0;

  return (
    <PageFrame
      head={
        <PageHead
          title="Local SEO"
          description={DESCRIPTION}
          actions={
            firstVisit ? null : (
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
      {firstVisit ? (
        <StartPanel onAdd={onAdd} />
      ) : (
        <section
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
                  onDelete={() => setDeleteTarget(tracker)}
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
  onDelete: () => void;
}) {
  const unit = useDistanceUnit();
  const area = localAreaOf(tracker);
  return (
    <li className="o-ls-biz">
      <Link
        to="/p/$projectId/local-seo/$trackerId"
        params={{ projectId, trackerId: tracker.id }}
        search={{}}
        className="o-ls-biz-link"
        aria-label={`Open ${tracker.title}`}
      >
        <span className="o-ls-biz-art">
          <GridGlyph size={tracker.gridSize} />
        </span>
        <span className="o-ls-biz-main">
          <b title={tracker.title}>{tracker.title}</b>
          <small>{tracker.address ?? "No public address"}</small>
        </span>
        <span className="o-ls-biz-area">
          {area ? <b>{LOCAL_AREAS[area].name}</b> : null}
          <small>{localAreaLabel(tracker, unit)}</small>
        </span>
        {/* Room for the delete button, which can't sit inside the link. */}
        <span aria-hidden />
        <CaretRightIcon className="o-ls-chev" aria-hidden />
      </Link>
      <button
        type="button"
        className="o-btn o-btn-quiet o-sm o-icon-btn o-ls-biz-del"
        aria-label={`Delete ${tracker.title}`}
        title="Delete business"
        onClick={onDelete}
      >
        <TrashIcon aria-hidden />
      </button>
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

// A made-up check, drawn the way the real map draws ranks.
const SAMPLE_RANKS = [
  9,
  6,
  5,
  7,
  12,
  6,
  3,
  2,
  4,
  8,
  4,
  2,
  1,
  2,
  6,
  7,
  3,
  2,
  3,
  9,
  14,
  8,
  6,
  11,
  null,
];

function StartPanel({ onAdd }: { onAdd: () => void }) {
  return (
    <section
      className="o-panel o-thick o-cast o-ls-start"
      aria-labelledby="ls-start-title"
    >
      <div className="o-ls-start-art" aria-hidden>
        <div className="o-ls-sample">
          {SAMPLE_RANKS.map((rank, index) => (
            <i key={index} data-band={rankBand(rank)}>
              {rank ?? "–"}
            </i>
          ))}
        </div>
      </div>
      <div className="o-ls-start-head">
        <h2 id="ls-start-title">Track where you rank on Google Maps</h2>
        <button type="button" className="o-btn o-btn-primary" onClick={onAdd}>
          <PlusIcon aria-hidden />
          Add business
        </button>
      </div>
      <ol className="o-ls-steps">
        <li>
          <b>Find the listing</b>
          <small>Search the business name and its city.</small>
        </li>
        <li>
          <b>Choose keywords and an area</b>
          <small>From a neighborhood to a whole metro area.</small>
        </li>
        <li>
          <b>Check rankings</b>
          <small>Each check runs one search per keyword at every point.</small>
        </li>
      </ol>
    </section>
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
  const remove = useMutation({
    mutationFn: () =>
      deleteLocalTracker({ data: { projectId, trackerId: tracker.id } }),
    onSuccess: async ({ deleted }) => {
      if (!deleted) {
        toast.error(
          "Wait for the current check to finish, then delete this business.",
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
      toast.success("Business deleted");
    },
  });
  return (
    <ConfirmAction
      title={`Delete ${tracker.title}?`}
      confirmLabel="Delete business"
      pending={remove.isPending}
      onClose={onClose}
      onConfirm={() => remove.mutate()}
    >
      Its keywords and ranking history are deleted too. This can't be undone.
    </ConfirmAction>
  );
}
