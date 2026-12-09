import { useMemo } from "react";
import { divIcon, type LatLngBoundsExpression } from "leaflet";
import { MapContainer, Marker } from "react-leaflet";
import { GoogleMapsTiles } from "./GoogleMapsTiles";
import type { Listing } from "./LocalListingChoices";

function listingIcon(number: number, on: boolean) {
  return divIcon({
    className: "o-ls-pin-wrap",
    iconSize: [28, 28],
    html: `<span class="o-ls-pin" data-state="listing"${on ? " data-on" : ""} aria-hidden="true">${number}</span>`,
  });
}

/** The listings a lookup found as numbered pins; a click picks one. */
export default function LocalListingMap({
  projectId,
  listings,
  selected,
  onSelectedChange,
}: {
  projectId: string;
  listings: Listing[];
  selected: number;
  onSelectedChange: (index: number) => void;
}) {
  const bounds = useMemo<LatLngBoundsExpression>(
    () =>
      listings.map(({ business }) => [business.latitude, business.longitude]),
    [listings],
  );
  return (
    <MapContainer
      bounds={bounds}
      boundsOptions={{ padding: [36, 36], maxZoom: 15 }}
      scrollWheelZoom={false}
      attributionControl={false}
      className="o-ls-leaflet"
      aria-label="Matching listings on a Google Maps basemap"
    >
      <GoogleMapsTiles projectId={projectId} />
      {listings.map(({ business }, index) => (
        <Marker
          key={business.cid ?? business.placeId ?? index}
          position={[business.latitude, business.longitude]}
          // The list beside the map is the keyboard path; pins are a shortcut.
          keyboard={false}
          title={business.title}
          icon={listingIcon(index + 1, index === selected)}
          zIndexOffset={index === selected ? 1000 : 0}
          eventHandlers={{ click: () => onSelectedChange(index) }}
        />
      ))}
    </MapContainer>
  );
}
