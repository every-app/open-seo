import { useRef } from "react";
import {
  EraserIcon,
  MapPinIcon,
  MagnifyingGlassIcon,
  XIcon,
} from "@phosphor-icons/react";
import { Spinner } from "@/client/components/optic";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxTrigger,
} from "@/client/components/ui/combobox";
import { InputGroupAddon } from "@/client/components/ui/input-group";
import {
  LocationResults,
  selectedItem,
  useSerpLocationSearch,
} from "@/client/components/SerpLocationCombobox";
import { formatLocationLabel } from "@/shared/keyword-locations";
import { plural } from "./positions";

export function TrackerLocationSelect({
  value,
  onChange,
  countryCode,
  tracked,
  error,
}: {
  value: string[];
  onChange: (names: string[]) => void;
  countryCode: string;
  tracked: Set<string>;
  error?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const { query, setQuery, searching, results, emptyMessage } =
    useSerpLocationSearch(countryCode);
  const selected = value.map(selectedItem);
  function removeLocations(remaining: string[]) {
    onChange(remaining);
    trigger.current?.focus();
  }

  return (
    <div className="mt-2 flex min-w-0 flex-col gap-2">
      {value.length > 0 ? (
        <div role="group" aria-label="Selected locations">
          <div className="rt-location-summary">
            <span aria-live="polite">
              {plural(value.length, "location")} selected
            </span>
            {value.length > 1 ? (
              <button
                type="button"
                className="o-btn o-btn-quiet o-sm"
                onClick={() => removeLocations([])}
              >
                <EraserIcon aria-hidden />
                Clear locations
              </button>
            ) : null}
          </div>
          <div className="rt-locations flex min-w-0 flex-wrap items-center gap-1.5">
            {selected.map(({ locationName, displayLabel }) => (
              <span key={locationName} className="o-chip max-w-full">
                <span className="truncate" title={displayLabel}>
                  {formatLocationLabel(locationName, 2)}
                </span>
                <button
                  type="button"
                  className="o-x shrink-0"
                  aria-label={`Remove ${displayLabel}`}
                  onClick={() =>
                    removeLocations(
                      value.filter((name) => name !== locationName),
                    )
                  }
                >
                  <XIcon aria-hidden />
                </button>
              </span>
            ))}
          </div>
        </div>
      ) : null}
      <Combobox
        multiple
        items={query.trim() ? results : selected}
        value={selected}
        filter={null}
        itemToStringLabel={(item) => item.displayLabel}
        isItemEqualToValue={(item, current) =>
          item.locationName === current.locationName
        }
        onValueChange={(items) => {
          onChange(items.map((item) => item.locationName));
          // Keep matches visible for another pick. Typing starts a new search.
          input.current?.select();
        }}
        inputValue={query}
        onInputValueChange={(text, { reason }) => {
          if (reason === "input-change") setQuery(text);
        }}
        onOpenChange={(open) => {
          if (!open) setQuery("");
        }}
      >
        <ComboboxTrigger
          ref={trigger}
          render={
            <button
              type="button"
              className="rt-select-btn"
              aria-invalid={error ? true : undefined}
            />
          }
        >
          <MapPinIcon />
          <span>
            {value.length
              ? "Add another city or region"
              : "Search cities or regions"}
          </span>
        </ComboboxTrigger>
        <ComboboxContent className="min-w-0 rt-location-options">
          <ComboboxInput
            ref={input}
            showTrigger={false}
            placeholder="Search cities, counties or regions"
            aria-label="Search cities or regions"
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
          <LocationResults tracked={tracked} />
        </ComboboxContent>
      </Combobox>
    </div>
  );
}
