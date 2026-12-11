import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/client/components/ui/combobox";

// The list leaves out UTC, which sites are often set to.
const TIME_ZONES = ["UTC", ...Intl.supportedValuesOf("timeZone")];

// Matches any part of the name, so "york" finds America/New_York.
function matchesTimeZone(timeZone: string, query: string) {
  const needle = query.trim().toLowerCase().replace(/\s+/g, "_");
  return timeZone.toLowerCase().includes(needle);
}

/** A searchable IANA time zone picker. */
export function TimeZoneCombobox({
  id,
  value,
  onChange,
}: {
  id?: string;
  value: string;
  onChange: (timeZone: string) => void;
}) {
  return (
    <Combobox
      items={TIME_ZONES}
      value={value}
      autoHighlight
      filter={matchesTimeZone}
      onValueChange={(timeZone) => {
        if (timeZone) onChange(timeZone);
      }}
    >
      <ComboboxInput
        id={id}
        className="w-full"
        placeholder="Search time zones"
      />
      <ComboboxContent>
        <ComboboxEmpty>No time zones match.</ComboboxEmpty>
        <ComboboxList>
          {(timeZone: string) => (
            <ComboboxItem key={timeZone} value={timeZone}>
              {timeZone}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
