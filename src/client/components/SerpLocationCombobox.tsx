import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapPinIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { Spinner } from "@/client/components/optic";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@/client/components/ui/combobox";
import { InputGroupAddon } from "@/client/components/ui/input-group";
import { searchSerpLocations } from "@/serverFunctions/serp-locations";
import { formatLocationLabel } from "@/shared/keyword-locations";
import type { SerpLocationResult } from "@/server/lib/dataforseo/serp-locations";

// The selected value is only a location name, so it has no type badge.
type LocationItem = Pick<SerpLocationResult, "locationName" | "displayLabel"> &
  Partial<Pick<SerpLocationResult, "locationType">>;

type Props = {
  value: string | undefined;
  onChange: (locationName: string | undefined) => void;
  /** ISO 3166-1 alpha-2 country code, e.g. "us". */
  countryCode: string;
};

function useDebounce<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export function useSerpLocationSearch(countryCode: string) {
  const [query, setQuery] = useState("");
  const trimmed = query.trim();
  const debounced = useDebounce(trimmed, 350);

  const searchQuery = useQuery({
    queryKey: ["serpLocations", countryCode, debounced],
    queryFn: () =>
      searchSerpLocations({ data: { query: debounced, countryCode } }),
    enabled: debounced !== "",
    staleTime: 5 * 60 * 1000,
  });
  const searching =
    trimmed !== "" && (trimmed !== debounced || searchQuery.isFetching);
  // Only show matches for the text in the field right now.
  const results = searching || !trimmed ? [] : (searchQuery.data ?? []);

  const emptyMessage = !trimmed
    ? "Type a city, county, or region"
    : searching
      ? "Searching..."
      : searchQuery.isError
        ? "Unable to load locations"
        : `No locations found for "${trimmed}"`;

  return { query, setQuery, searching, results, emptyMessage };
}

export function selectedItem(locationName: string): LocationItem {
  return { locationName, displayLabel: formatLocationLabel(locationName) };
}

export function LocationResults({ tracked }: { tracked?: Set<string> }) {
  return (
    <ComboboxList>
      {(item: LocationItem) => {
        const disabled = tracked?.has(item.locationName);
        const detail = disabled ? "Already tracked" : item.locationType;
        return (
          <ComboboxItem
            key={item.locationName}
            value={item}
            disabled={disabled}
          >
            <span className="truncate" title={item.displayLabel}>
              {tracked
                ? formatLocationLabel(item.locationName, 2)
                : item.displayLabel}
            </span>
            {detail ? (
              <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                {detail}
              </span>
            ) : null}
          </ComboboxItem>
        );
      }}
    </ComboboxList>
  );
}

/**
 * A compact button that searches the cities, counties and regions of one
 * country, with its search inside the list.
 */
export function SerpLocationChip({
  value,
  onChange,
  countryCode,
  label,
  trigger,
  renderClear,
}: Props & {
  label: string;
  /** The trigger element. */
  trigger: ReactElement;
  /** The clear control shown while a location is chosen. */
  renderClear: (props: { onClick: () => void; label: string }) => ReactNode;
}) {
  const { setQuery, searching, results, emptyMessage } =
    useSerpLocationSearch(countryCode);

  return (
    <div className="flex min-w-0">
      <Combobox
        items={results}
        value={value ? selectedItem(value) : null}
        // The server already matched the query.
        filter={null}
        itemToStringLabel={(item: LocationItem) => item.displayLabel}
        isItemEqualToValue={(item, current) =>
          item.locationName === current.locationName
        }
        onValueChange={(item) => {
          setQuery("");
          onChange(item?.locationName);
        }}
        // A closed list drops its search, so the next open starts fresh.
        onOpenChange={(open) => {
          if (!open) setQuery("");
        }}
        onInputValueChange={(text, { reason }) => {
          if (reason === "input-change") setQuery(text);
        }}
      >
        <ComboboxTrigger
          aria-label={value ? `${label}: ${formatLocationLabel(value)}` : label}
          render={trigger}
        >
          <MapPinIcon />
          <span className="max-w-40 truncate">
            {value ? formatLocationLabel(value, 2) : label}
          </span>
        </ComboboxTrigger>
        <ComboboxContent className="w-80">
          <ComboboxInput
            showTrigger={false}
            placeholder="Search"
            aria-label={`Search ${label.toLowerCase()}`}
          >
            <InputGroupAddon>
              {searching ? (
                <Spinner label="Loading" />
              ) : (
                <MagnifyingGlassIcon />
              )}
            </InputGroupAddon>
          </ComboboxInput>
          <ComboboxEmpty>{emptyMessage}</ComboboxEmpty>
          <LocationResults />
        </ComboboxContent>
      </Combobox>
      {value
        ? renderClear({
            onClick: () => onChange(undefined),
            label: `Clear ${label.toLowerCase()}`,
          })
        : null}
    </div>
  );
}
