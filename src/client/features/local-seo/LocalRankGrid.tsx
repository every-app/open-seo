import { lazy, Suspense } from "react";
import { ClientOnly } from "@tanstack/react-router";
import { LocalPointStatus, type LocalGridPoint } from "@/shared/local-seo";
import { RANK_BANDS } from "./LocalParts";

const MapView = lazy(() => import("./LocalRankMap"));
export type LocalGridDisplayPoint = LocalGridPoint & {
  id: string;
  status: LocalPointStatus;
  rank: number | null;
  resultsCount: number | null;
};

/** The pins' key, for the map's header row. Pending and failed pins are
 *  named only while the map shows one. */
export function RankLegend({ points }: { points: LocalGridDisplayPoint[] }) {
  const pending = points.some(
    (point) => point.status === LocalPointStatus.Pending,
  );
  const failed = points.some(
    (point) => point.status === LocalPointStatus.Failed,
  );
  return (
    <ul className="o-ls-legend" aria-label="Pin colours">
      {RANK_BANDS.map(({ band, label }) => (
        <li key={band}>
          <i className="o-ls-swatch" data-band={band} aria-hidden />
          {label}
        </li>
      ))}
      {pending ? (
        <li>
          <i className="o-ls-swatch" data-state="pending" aria-hidden />
          Pending
        </li>
      ) : null}
      {failed ? (
        <li>
          <i className="o-ls-swatch" data-state="failed" aria-hidden />
          Search failed
        </li>
      ) : null}
    </ul>
  );
}

/**
 * The map well: a window cut into the panel, with the basemap and pins inside.
 * Server render and the lazy map chunk show the empty well, so nothing jumps.
 */
export function LocalRankGrid({
  projectId,
  points,
  selectedPointId,
  onSelect,
  preview,
  live = false,
}: {
  projectId: string;
  points: LocalGridDisplayPoint[];
  selectedPointId?: string;
  onSelect: (id: string) => void;
  preview: boolean;
  /** A check is running: pins pop in as their searches finish. */
  live?: boolean;
}) {
  return (
    <div className="o-ls-well">
      <ClientOnly fallback={null}>
        <Suspense fallback={null}>
          <MapView
            // The map fits the grid when it mounts. A preview's point ids
            // stay the same when the tracker's area moves, so key on place.
            key={points
              .map((point) => `${point.latitude},${point.longitude}`)
              .join("|")}
            projectId={projectId}
            points={points}
            selectedPointId={selectedPointId}
            onSelect={onSelect}
            preview={preview}
            live={live}
          />
        </Suspense>
      </ClientOnly>
    </div>
  );
}
