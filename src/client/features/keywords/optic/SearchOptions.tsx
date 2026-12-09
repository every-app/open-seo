import { useId, useRef } from "react";
import { CheckIcon, SlidersHorizontalIcon } from "@phosphor-icons/react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/client/components/ui/popover";
import {
  RESULT_LIMITS,
  type KeywordMode,
} from "@/client/features/keywords/keywordResearchTypes";
import { isLabsLocationCode } from "@/client/features/keywords/locations";
import type { KeywordResearchControllerState } from "@/client/features/keywords/page/types";
import { Seg, Switch } from "@/client/components/optic";

const MODE_ITEMS: { value: KeywordMode; label: string; help: string }[] = [
  {
    value: "auto",
    label: "Auto",
    help: "Phrase matches and category ideas, blended",
  },
  {
    value: "suggestions",
    label: "Phrase match",
    help: "Keywords that contain your words",
  },
  {
    value: "ideas",
    label: "Category ideas",
    help: "Keywords from the same topic category",
  },
  {
    value: "related",
    label: "People also search for",
    help: "Searches Google shows as related",
  },
];

const GOOGLE_ADS_ONLY_NOTE =
  "Not available for countries served from Google Ads data.";

/** The settings most people leave at their defaults. They apply to the next search. */
export function SearchOptions({
  controller,
}: {
  controller: KeywordResearchControllerState;
}) {
  const {
    controlsForm,
    preferredGroupKeywords: groupKeywords,
    setPreferredGroupKeywords: setGroupKeywords,
  } = controller;
  const clickstreamId = useId();
  const groupId = useId();
  const popupRef = useRef<HTMLDivElement>(null);

  return (
    <controlsForm.Subscribe selector={(state) => state.values}>
      {(values) => {
        // Google-Ads-only countries ignore source, clickstream and grouping.
        const labs = isLabsLocationCode(values.locationCode);
        const local = Boolean(values.locationName);
        // Options that don't apply to this search don't count.
        const changedCount = [
          values.resultLimit !== RESULT_LIMITS[0],
          labs && values.mode !== "auto",
          labs && !local && values.clickstream,
          labs && groupKeywords,
        ].filter(Boolean).length;

        return (
          <Popover>
            <PopoverTrigger
              render={
                <button
                  type="button"
                  className="o-btn o-btn-quiet"
                  aria-label={
                    changedCount > 0
                      ? `Search options, ${changedCount} changed`
                      : "Search options"
                  }
                />
              }
            >
              <SlidersHorizontalIcon aria-hidden />
              <span className="o-lbl">Options</span>
              {changedCount > 0 ? (
                <span className="o-badge">{changedCount}</span>
              ) : null}
            </PopoverTrigger>
            <PopoverContent
              ref={popupRef}
              align="end"
              sideOffset={10}
              className="o-pop gap-0"
              // A click opens onto the popup, so no control lights a focus
              // ring nobody asked for; the keyboard still lands on the first.
              initialFocus={(type) => type === "keyboard" || popupRef.current}
            >
              <div className="o-pop-h">
                <b>Search options</b>
                <span>Apply to your next search</span>
              </div>

              <div className="o-pop-field">
                <span className="o-pop-label">Keyword ideas to fetch</span>
                <controlsForm.Field name="resultLimit">
                  {(field) => (
                    <Seg
                      block
                      label="Keyword ideas to fetch"
                      value={field.state.value}
                      onChange={(limit) => field.handleChange(limit)}
                      options={RESULT_LIMITS.map((limit) => ({
                        value: limit,
                        label: `${limit}`,
                      }))}
                    />
                  )}
                </controlsForm.Field>
              </div>

              <div className="o-pop-field">
                <span className="o-pop-label" id={`${clickstreamId}-source`}>
                  Keyword source{labs ? "" : ` · ${GOOGLE_ADS_ONLY_NOTE}`}
                </span>
                <controlsForm.Field name="mode">
                  {(field) => (
                    <div
                      className="o-radio-list"
                      role="radiogroup"
                      aria-labelledby={`${clickstreamId}-source`}
                    >
                      {MODE_ITEMS.map((item) => (
                        <button
                          key={item.value}
                          type="button"
                          role="radio"
                          className="o-radio"
                          aria-checked={
                            labs
                              ? field.state.value === item.value
                              : item.value === "auto"
                          }
                          disabled={!labs}
                          onClick={() => field.handleChange(item.value)}
                        >
                          <span>
                            <b>{item.label}</b>
                            <small>{item.help}</small>
                          </span>
                          <CheckIcon aria-hidden />
                        </button>
                      ))}
                    </div>
                  )}
                </controlsForm.Field>
              </div>

              <div className="o-pop-sep" />

              <controlsForm.Field name="clickstream">
                {(field) => (
                  <ToggleRow
                    id={clickstreamId}
                    label="Clickstream-refined volumes"
                    help={
                      !labs
                        ? GOOGLE_ADS_ONLY_NOTE
                        : local
                          ? "Not available for local results."
                          : "Google reports one combined volume for similar keywords. This estimates each keyword's own. Uses 2× the credits."
                    }
                    // The saved choice returns when the option applies again.
                    checked={labs && !local && field.state.value}
                    disabled={!labs || local}
                    onChange={(checked) => field.handleChange(checked)}
                  />
                )}
              </controlsForm.Field>
              <ToggleRow
                id={groupId}
                label="Group similar keywords"
                help={
                  labs
                    ? "Keywords that share one reported volume sit under the first of them."
                    : GOOGLE_ADS_ONLY_NOTE
                }
                checked={labs && groupKeywords}
                disabled={!labs}
                onChange={setGroupKeywords}
              />
            </PopoverContent>
          </Popover>
        );
      }}
    </controlsForm.Subscribe>
  );
}

function ToggleRow({
  id,
  label,
  help,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  help: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="o-toggle-row" data-disabled={disabled ? "" : undefined}>
      <span>
        <b id={`${id}-label`}>{label}</b>
        <small id={`${id}-help`}>{help}</small>
      </span>
      <Switch
        id={id}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-help`}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </div>
  );
}
