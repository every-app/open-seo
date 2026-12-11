import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { DomEvent, type Map } from "leaflet";
import { MapPinIcon, ArrowClockwiseIcon } from "@phosphor-icons/react";
import { TileLayer, useMap, useMapEvents } from "react-leaflet";
import { getLocalMapCopyright } from "@/serverFunctions/google-maps";
import type { GoogleMapsViewport } from "@/types/schemas/google-maps";
import googleMapsLogo from "./google-maps-logo.svg";

function readViewport(map: Map): GoogleMapsViewport {
  const bounds = map.getBounds();
  const southWest = map.wrapLatLng(bounds.getSouthWest());
  const northEast = map.wrapLatLng(bounds.getNorthEast());
  return {
    // Tiles are drawn at the nearest whole zoom, which is what the copyright covers.
    zoom: Math.round(map.getZoom()),
    north: Math.min(85.0511287798, northEast.lat),
    south: Math.max(-85.0511287798, southWest.lat),
    east: northEast.lng,
    west: southWest.lng,
  };
}

/**
 * Google's tiles, logo and copyright line. When the tiles can't load, the pins
 * stay where they are over a plain field, with a note saying why.
 */
export function GoogleMapsTiles({ projectId }: { projectId: string }) {
  const map = useMap();
  const note = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState(() => readViewport(map));
  // The map only moves when its container resizes and the grid is refitted.
  useMapEvents({ moveend: () => setViewport(readViewport(map)) });
  const copyright = useQuery({
    queryKey: ["localSeo", projectId, "map-copyright", viewport],
    queryFn: () => getLocalMapCopyright({ data: { projectId, viewport } }),
    // Copyright is used only for the current viewport; do not retain old views,
    // but keep showing the last one so the tiles stay mounted while it loads.
    gcTime: 0,
    placeholderData: keepPreviousData,
    retry: false,
  });

  // A click on the note's button must not reach the map, where it would
  // move the grid's center.
  useEffect(() => {
    if (note.current) DomEvent.disableClickPropagation(note.current);
  }, [copyright.isError]);

  if (copyright.isError) {
    // In the room kept for Google's logo, so it never covers a pin.
    return (
      <div
        ref={note}
        className="o-ls-map-note"
        role="status"
        title="Google Maps tiles couldn't load. Check the map key's access and quota."
      >
        <MapPinIcon aria-hidden />
        <span>
          <b>Map unavailable</b> Google Maps tiles couldn't load.
        </span>
        <button
          type="button"
          className="o-ls-x"
          aria-label="Try loading the map again"
          title="Try again"
          disabled={copyright.isFetching}
          onClick={() => void copyright.refetch()}
        >
          <ArrowClockwiseIcon aria-hidden />
        </button>
      </div>
    );
  }
  if (copyright.isPending) return null;

  return (
    <>
      <TileLayer
        url={`/api/local-seo/maps/${encodeURIComponent(projectId)}/{z}/{x}/{y}`}
        maxZoom={22}
      />
      <div className="leaflet-bottom leaflet-left">
        <div className="leaflet-control o-ls-gmaps-logo">
          <img src={googleMapsLogo} alt="Google Maps" />
        </div>
      </div>
      <div className="leaflet-bottom leaflet-right o-ls-gmaps-attribution">
        <div className="leaflet-control o-ls-gmaps-copyright">
          {copyright.data}
        </div>
      </div>
    </>
  );
}
