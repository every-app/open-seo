import { lazy, Suspense, useId, useState, type ReactNode } from "react";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { PlusIcon, XIcon } from "@phosphor-icons/react";
import { SerpLocationChip } from "@/client/components/SerpLocationCombobox";
import { cn } from "cn";
import { cleanKeywords } from "@/client/components/KeywordFields";
import { MAX_GRID_NAME_LENGTH } from "@/types/schemas/local-seo";
import { GridGlyph } from "./LocalParts";
import type { LocalCenter } from "./LocalCenterMap";
import { isLocalArea, localAreaOptions, type LocalArea } from "./localAreas";
import { useDistanceUnit } from "./useDistanceUnit";

const CenterMap = lazy(() => import("./LocalCenterMap"));

/**
 * A label row (label left, a count or note right) over a control, and a hint
 * or error under it. Without `htmlFor` it labels the block as a group.
 */
export function FieldBlock({
  label,
  htmlFor,
  aside,
  description,
  hint,
  error,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  aside?: ReactNode;
  /** A line under the label, before the control. */
  description?: ReactNode;
  /** Sits 10px under the control, in line with its text. */
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
}) {
  const labelId = useId();
  return (
    <div
      className="o-ls-fieldblock"
      role={htmlFor ? undefined : "group"}
      aria-labelledby={htmlFor ? undefined : labelId}
      data-invalid={error ? "" : undefined}
    >
      <div className="o-ls-label-row">
        {htmlFor ? (
          <label className="o-ls-label" htmlFor={htmlFor}>
            {label}
          </label>
        ) : (
          <span className="o-ls-label" id={labelId}>
            {label}
          </span>
        )}
        {aside ? <span className="o-ls-aside">{aside}</span> : null}
      </div>
      {description ? <p className="o-ls-desc">{description}</p> : null}
      {children}
      {error ? (
        <p className="o-ls-hint o-ls-error" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="o-ls-hint">{hint}</p>
      ) : null}
    </div>
  );
}

export function GridNameField({
  value,
  onChange,
}: {
  value: string;
  onChange: (name: string) => void;
}) {
  const id = useId();
  return (
    <FieldBlock label="Grid name" htmlFor={id} aside="Optional">
      <input
        id={id}
        className="o-input"
        placeholder="e.g. Downtown"
        maxLength={MAX_GRID_NAME_LENGTH}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </FieldBlock>
  );
}

/**
 * One field per keyword, each with its own remove button inside it. Pasting
 * several lines fills several rows. The list scrolls past a few rows, so the
 * add button stays in view.
 */
export function KeywordList({
  value,
  onChange,
  label,
  description,
  placeholder,
  max,
  maxLength,
}: {
  value: string[];
  onChange: (rows: string[]) => void;
  label: string;
  description?: ReactNode;
  placeholder: string;
  max: number;
  maxLength: number;
}) {
  const id = useId();
  // The row "Add keyword" just created, so typing can start right away.
  const [addedRow, setAddedRow] = useState<number | null>(null);
  const setRows = (rows: string[]) => onChange(rows.length ? rows : [""]);
  const filled = cleanKeywords(value).length;
  return (
    <FieldBlock
      label={label}
      htmlFor={`${id}-0`}
      aside={`${filled} of ${max}`}
      description={description}
    >
      <div className="o-ls-kw-list">
        {value.map((keyword, index) => (
          <div key={index} className="o-field o-ls-kw-row">
            <input
              id={`${id}-${index}`}
              aria-label={index === 0 ? undefined : `Keyword ${index + 1}`}
              placeholder={placeholder}
              maxLength={maxLength}
              autoFocus={index === addedRow}
              value={keyword}
              onChange={(event) =>
                setRows(
                  value.map((row, position) =>
                    position === index ? event.target.value : row,
                  ),
                )
              }
              onPaste={(event) => {
                const lines = event.clipboardData
                  .getData("text/plain")
                  .split(/\r?\n/)
                  .map((line) => line.trim())
                  .filter(Boolean);
                if (lines.length < 2) return;
                event.preventDefault();
                setRows(
                  [
                    ...value.slice(0, index),
                    ...lines,
                    ...value.slice(index + 1),
                  ].slice(0, max),
                );
              }}
            />
            {value.length > 1 || keyword ? (
              <button
                type="button"
                className="o-ls-x"
                aria-label={`Remove keyword ${index + 1}`}
                onClick={() =>
                  setRows(value.filter((_, position) => position !== index))
                }
              >
                <XIcon aria-hidden />
              </button>
            ) : null}
          </div>
        ))}
      </div>
      <button
        type="button"
        className="o-btn o-btn-quiet o-sm o-ls-add"
        disabled={value.length >= max}
        onClick={() => {
          setAddedRow(value.length);
          onChange([...value, ""]);
        }}
      >
        <PlusIcon aria-hidden />
        Add keyword
      </button>
    </FieldBlock>
  );
}

/** A city picker shaped like a field: once a city is chosen, its clear button
 *  takes the chevron's place. */
export function CityField({
  value,
  onChange,
  countryCode,
  error,
}: {
  value: string | undefined;
  onChange: (locationName: string | undefined) => void;
  countryCode: string;
  error?: string;
}) {
  return (
    <FieldBlock label="City" error={error}>
      <div
        className={cn(
          "o-field o-ls-city",
          value ? "o-city-set" : "o-city-empty",
        )}
        data-invalid={error ? "" : undefined}
      >
        <SerpLocationChip
          value={value}
          onChange={onChange}
          countryCode={countryCode}
          label="City"
          trigger={<button type="button" className="o-ls-city-btn" />}
          renderClear={({ onClick, label }) => (
            <button
              type="button"
              className="o-ls-x"
              aria-label={label}
              onClick={onClick}
            >
              <XIcon aria-hidden />
            </button>
          )}
        />
      </div>
    </FieldBlock>
  );
}

/** The four areas as cards, each with a picture of its grid. */
export function AreaPicker({
  value,
  onChange,
}: {
  value: LocalArea | null;
  onChange: (area: LocalArea) => void;
}) {
  const unit = useDistanceUnit();
  return (
    <FieldBlock label="Area to check">
      <RadioGroup
        className="o-ls-areas"
        value={value}
        onValueChange={(next) => {
          if (isLocalArea(next)) onChange(next);
        }}
      >
        {localAreaOptions(unit).map((option) => (
          <Radio.Root
            key={option.value}
            value={option.value}
            className="o-ls-area"
          >
            <GridGlyph size={option.gridSize} />
            <span className="o-ls-area-text">
              <b>{option.name}</b>
              <small>
                {option.width} · {option.points} points
              </small>
            </span>
          </Radio.Root>
        ))}
      </RadioGroup>
    </FieldBlock>
  );
}

/** Where the grid is centered, moved by dragging its pin or clicking the map. */
export function CenterField({
  projectId,
  center,
  grid,
  onChange,
  note,
  className,
}: {
  projectId: string;
  center: LocalCenter;
  grid: { gridSize: number; spacingKm: number };
  onChange: (center: LocalCenter) => void;
  /** A second line under the instructions. */
  note?: string;
  className?: string;
}) {
  return (
    <FieldBlock
      label="Grid center"
      hint={
        <>
          Drag the pin, or click the map, to move the grid.
          {note ? <span className="o-ls-note-line">{note}</span> : null}
        </>
      }
    >
      <div className={cn("o-ls-well o-ls-well-sm", className)}>
        <Suspense fallback={null}>
          <CenterMap
            // Refit the view when the area changes; moving the center keeps it.
            key={`${grid.gridSize}-${grid.spacingKm}`}
            projectId={projectId}
            center={center}
            gridSize={grid.gridSize}
            spacingKm={grid.spacingKm}
            onCenterChange={onChange}
          />
        </Suspense>
      </div>
    </FieldBlock>
  );
}
