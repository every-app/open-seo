import { useMemo } from "react";
import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { CountryFlag } from "@/client/components/CountryFlag";
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxTrigger,
} from "@/client/components/ui/combobox";
import { InputGroupAddon } from "@/client/components/ui/input-group";
import { LABS_LOCATION_OPTIONS } from "@/client/features/keywords/locations";

type Option = (typeof LABS_LOCATION_OPTIONS)[number];
type Group = { value: string; items: Option[] };

// The ten countries with the most projects, as in the shared country chip.
const POPULAR = new Set([
  2036, 2076, 2124, 2250, 2276, 2356, 2528, 2724, 2826, 2840,
]);

function matches(option: Option, query: string) {
  const needle = query.trim().toLowerCase();
  return (
    !needle ||
    option.label.toLowerCase().includes(needle) ||
    option.shortLabel.toLowerCase().includes(needle)
  );
}

/**
 * The country for a lookup, as a quiet button in the search bar. Domain data
 * exists only for DataForSEO Labs countries, so the list is that subset; the
 * shared `LocationChipSelect` always lists every country.
 */
export function LabsCountryChip({
  value,
  onChange,
}: {
  value: number;
  onChange: (locationCode: number) => void;
}) {
  const selected =
    LABS_LOCATION_OPTIONS.find((option) => option.code === value) ?? null;
  const groups = useMemo<Group[]>(() => {
    const rest = LABS_LOCATION_OPTIONS.filter((option) => option !== selected);
    return [
      { value: "", items: selected ? [selected] : [] },
      { value: "Popular", items: rest.filter((o) => POPULAR.has(o.code)) },
      {
        value: "All countries",
        items: rest.filter((o) => !POPULAR.has(o.code)),
      },
    ].filter((group) => group.items.length > 0);
  }, [selected]);
  const label = selected?.label ?? "Select country";

  return (
    <Combobox
      items={groups}
      value={selected}
      itemToStringLabel={(option: Option) => option.label}
      autoHighlight
      filter={matches}
      onValueChange={(option: Option | null) => {
        if (option) onChange(option.code);
      }}
    >
      <ComboboxTrigger
        aria-label={`Country: ${label}`}
        render={
          <button type="button" className="o-btn o-btn-quiet o-country" />
        }
      >
        <CountryFlag locationCode={value} />
        <span className="truncate">{label}</span>
      </ComboboxTrigger>
      <ComboboxContent
        className="w-64"
        // The chip sits near the bar's right end: open leftwards, inside it.
        align="end"
        sideOffset={10}
      >
        <ComboboxInput
          showTrigger={false}
          placeholder="Search"
          aria-label="Search countries"
        >
          <InputGroupAddon>
            <MagnifyingGlassIcon />
          </InputGroupAddon>
        </ComboboxInput>
        <ComboboxEmpty>No countries match.</ComboboxEmpty>
        <ComboboxList>
          {(group: Group) => (
            <ComboboxGroup key={group.value} items={group.items}>
              {group.value ? (
                <ComboboxLabel>{group.value}</ComboboxLabel>
              ) : null}
              <ComboboxCollection>
                {(option: Option) => (
                  <ComboboxItem key={option.code} value={option}>
                    <CountryFlag locationCode={option.code} />
                    {option.label}
                  </ComboboxItem>
                )}
              </ComboboxCollection>
            </ComboboxGroup>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
