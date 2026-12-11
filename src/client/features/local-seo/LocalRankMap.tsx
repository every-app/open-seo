import { useEffect, useMemo, useRef } from "react";
import {
  divIcon,
  type LatLngBoundsExpression,
  type Marker as LeafletMarker,
} from "leaflet";
import { MapContainer, Marker, useMap, useMapEvents } from "react-leaflet";
import { LocalPointStatus, localPointLabel } from "@/shared/local-seo";
import { GoogleMapsTiles } from "./GoogleMapsTiles";
import { rankBand } from "./LocalParts";
import type { LocalGridDisplayPoint } from "./LocalRankGrid";

// Room around the pin centres. The bottom clears the Google Maps logo and
// copyright line plus a pin's radius, so corner pins are never covered.
const GRID_PADDING = {
  paddingTopLeft: [36, 32] as [number, number],
  paddingBottomRight: [36, 60] as [number, number],
};

/** Keeps the whole grid in view when the map's container changes size. */
function FitGridOnResize({ bounds }: { bounds: LatLngBoundsExpression }) {
  const map = useMap();
  useMapEvents({ resize: () => map.fitBounds(bounds, GRID_PADDING) });
  return null;
}

/**
 * The search grid on a Google Maps basemap: one pin per point, coloured by
 * where the business ranked there. The view is fixed to the grid. Pins take
 * keyboard focus; Enter picks one.
 */
export default function LocalRankMap({
  projectId,
  points,
  selectedPointId,
  onSelect,
  preview,
  live,
}: {
  projectId: string;
  points: LocalGridDisplayPoint[];
  selectedPointId?: string;
  onSelect: (id: string) => void;
  preview: boolean;
  live: boolean;
}) {
  const bounds = useMemo<LatLngBoundsExpression>(
    () => points.map((point) => [point.latitude, point.longitude]),
    [points],
  );
  return (
    <MapContainer
      bounds={bounds}
      boundsOptions={GRID_PADDING}
      // Whole zoom steps double the grid's size, so the next step often
      // doesn't fit and the pins overlap. Any zoom lets the grid fill the map.
      zoomSnap={0}
      dragging={false}
      zoomControl={false}
      scrollWheelZoom={false}
      doubleClickZoom={false}
      touchZoom={false}
      boxZoom={false}
      keyboard={false}
      attributionControl={false}
      className="o-ls-leaflet"
      aria-label="Ranking at each search point, on a Google Maps basemap"
    >
      <FitGridOnResize bounds={bounds} />
      <GoogleMapsTiles projectId={projectId} />
      {points.map((point) => (
        <RankPin
          key={point.id}
          point={point}
          preview={preview}
          live={live}
          on={!preview && selectedPointId === point.id}
          onSelect={onSelect}
        />
      ))}
    </MapContainer>
  );
}

type PinState = "ranked" | "pending" | "failed" | "preview";

function RankPin({
  point,
  preview,
  live,
  on,
  onSelect,
}: {
  point: LocalGridDisplayPoint;
  preview: boolean;
  live: boolean;
  on: boolean;
  onSelect: (id: string) => void;
}) {
  const marker = useRef<LeafletMarker>(null);
  const state: PinState = preview
    ? "preview"
    : point.status === LocalPointStatus.Pending
      ? "pending"
      : point.status === LocalPointStatus.Failed
        ? "failed"
        : "ranked";
  const label =
    state === "ranked"
      ? point.rank == null
        ? "–"
        : String(point.rank)
      : state === "failed"
        ? "!"
        : "";
  const band = rankBand(point.rank);
  const name = preview
    ? ""
    : `Row ${point.row + 1}, column ${point.col + 1}: ${localPointLabel(point)}`;
  // A new icon replaces the pin's element and drops keyboard focus, so it is
  // rebuilt only when what the pin says changes, not when it is picked. While
  // a check runs, a pin that just got its rank pops in: the map fills in as
  // the progress, with no spinner per point.
  const pop = live && state !== "pending";
  const icon = useMemo(
    () =>
      divIcon({
        className: "o-ls-pin-wrap",
        iconSize: state === "preview" ? [16, 16] : [32, 32],
        html: `<span class="o-ls-pin" data-state="${state}" data-band="${band}"${pop ? " data-pop" : ""} aria-hidden="true">${label}</span>${name ? `<span class="o-sr">${name}</span>` : ""}`,
      }),
    [state, band, label, name, pop],
  );
  useEffect(() => {
    const element = marker.current?.getElement();
    element?.toggleAttribute("data-on", on);
    if (on) element?.setAttribute("aria-current", "true");
    else element?.removeAttribute("aria-current");
  }, [on, icon]);
  return (
    <Marker
      ref={marker}
      position={[point.latitude, point.longitude]}
      icon={icon}
      keyboard={!preview}
      interactive={!preview}
      title={preview ? undefined : localPointLabel(point)}
      zIndexOffset={on ? 1000 : 0}
      eventHandlers={{ click: () => onSelect(point.id) }}
    />
  );
}
