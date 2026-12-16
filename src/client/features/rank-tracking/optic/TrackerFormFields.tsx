import { SERP_LANGUAGE_OPTIONS } from "@/shared/keyword-locations";
import { pagesToDepth } from "@/shared/rank-tracking";
import { MAX_SERP_DEPTH } from "@/shared/serp-depth";
import { domainField } from "@/types/schemas/domain";
import { useId, type ReactNode } from "react";
import { GlobeIcon, XIcon } from "@phosphor-icons/react";
import { Seg } from "@/client/components/optic";
import { SerpLocationChip } from "@/client/components/SerpLocationCombobox";
import { usePrewarmSerpLocations } from "@/client/components/usePrewarmSerpLocations";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import type { RankTrackingConfig } from "@/types/schemas/rank-tracking";
import {
  browserTimeZoneLabel,
  describeSchedule,
  WEEKDAYS,
  type LocalScheduleTime,
} from "../scheduleTime";
import { type SaveConfigInput } from "../useSaveConfigMutations";

export const LANGUAGE_ITEMS = SERP_LANGUAGE_OPTIONS.map((language) => ({
  value: language.code,
  label: language.label,
}));

export const DEPTH_ITEMS = Array.from(
  { length: MAX_SERP_DEPTH / 10 },
  (_, i) => i + 1,
).map((pages) => ({
  value: pagesToDepth(pages),
  label: `Top ${pages * 10} results · ${pages} ${pages === 1 ? "page" : "pages"}`,
}));

export function validate(values: FormValues) {
  const fields: Partial<Record<keyof FormValues, string>> = {};
  if (!values.domain.trim()) {
    fields.domain = "Enter a domain";
  } else if (!domainField.safeParse(values.domain).success) {
    fields.domain = "Enter a valid domain, like example.com";
  }
  if (values.targetingMode === "local" && !values.locationName) {
    fields.locationName =
      "Pick a city or region, or search from the whole country";
  }
  return Object.keys(fields).length > 0 ? { fields } : undefined;
}

export type FormValues = Omit<SaveConfigInput, "scheduleTime"> & {
  scheduleTime: LocalScheduleTime;
};

type Schedule = RankTrackingConfig["scheduleInterval"];

const WEEKDAY_ITEMS = WEEKDAYS.map((day, index) => ({
  value: index,
  label: day,
}));

export function FieldRow({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="rt-field" data-invalid={error ? "" : undefined}>
      {htmlFor ? (
        <label className="rt-label" htmlFor={htmlFor}>
          {label}
        </label>
      ) : (
        <span className="rt-label">{label}</span>
      )}
      {children}
      {error ? (
        <p
          className="rt-hint"
          data-tone="bad"
          role="alert"
          id={htmlFor ? `${htmlFor}-hint` : undefined}
        >
          {error}
        </p>
      ) : hint ? (
        <p className="rt-hint" id={htmlFor ? `${htmlFor}-hint` : undefined}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function TargetingField({
  mode,
  onMode,
  locationName,
  onLocationName,
  countryCode,
  error,
}: {
  mode: "national" | "local";
  onMode: (mode: "national" | "local") => void;
  locationName: string | undefined;
  onLocationName: (locationName: string | undefined) => void;
  countryCode: string;
  error?: string;
}) {
  // Warm the city list the moment local targeting is in play.
  usePrewarmSerpLocations(countryCode, mode === "local");
  return (
    <FieldRow
      label="Where to search from"
      error={error}
      hint={
        mode === "local"
          ? undefined
          : "A city can understate rankings for searches without a place in them."
      }
    >
      <div className="rt-targeting">
        <Seg
          label="Where to search from"
          value={mode}
          onChange={onMode}
          options={[
            { value: "national", label: "Whole country" },
            { value: "local", label: "A city or region" },
          ]}
        />
        {mode === "local" ? (
          <div className="rt-city" data-set={locationName ? "" : undefined}>
            <SerpLocationChip
              value={locationName}
              onChange={onLocationName}
              countryCode={countryCode}
              label="City or region"
              trigger={
                <button
                  type="button"
                  className="rt-select-btn"
                  aria-invalid={error ? true : undefined}
                />
              }
              renderClear={({ onClick, label }) => (
                <button
                  type="button"
                  className="rt-field-clear"
                  aria-label={label}
                  onClick={onClick}
                >
                  <XIcon aria-hidden />
                </button>
              )}
            />
          </div>
        ) : null}
      </div>
    </FieldRow>
  );
}

const SCHEDULES: { value: Schedule; label: string }[] = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "manual", label: "By hand" },
];

export function ScheduleRow({
  schedule,
  onSchedule,
  time,
  onTime,
  showTime,
  onShowTime,
}: {
  schedule: Schedule;
  onSchedule: (schedule: Schedule) => void;
  time: LocalScheduleTime;
  onTime: (time: LocalScheduleTime) => void;
  showTime: boolean;
  onShowTime: () => void;
}) {
  const id = useId();
  return (
    <div className="rt-field">
      <span className="rt-label">Schedule</span>
      <Seg
        block
        label="Schedule"
        value={schedule}
        onChange={onSchedule}
        options={SCHEDULES}
      />
      {schedule === "manual" ? (
        <p className="rt-hint">
          Positions are only checked when you press Check now.
        </p>
      ) : (
        <>
          <p className="rt-hint">
            {describeSchedule(schedule, time)}
            {showTime ? null : (
              <>
                {" · "}
                <button type="button" className="rt-link" onClick={onShowTime}>
                  Change time
                </button>
              </>
            )}
          </p>
          {showTime ? (
            <div className="rt-time">
              {schedule === "weekly" ? (
                <Select
                  items={WEEKDAY_ITEMS}
                  value={time.weekday}
                  onValueChange={(weekday) => {
                    if (weekday !== null) onTime({ ...time, weekday });
                  }}
                >
                  <SelectTrigger
                    aria-label="Day of the week"
                    className="rt-select"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WEEKDAY_ITEMS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
              <span className="o-field rt-time-field">
                <input
                  id={`${id}-time`}
                  type="time"
                  aria-label="Time of day"
                  value={`${String(time.hour).padStart(2, "0")}:${String(time.minute).padStart(2, "0")}`}
                  onChange={(event) => {
                    const [hour, minute] = event.target.value
                      .split(":")
                      .map(Number);
                    // Clearing the field yields "", which has no time to keep.
                    if (Number.isNaN(hour) || Number.isNaN(minute)) return;
                    onTime({ ...time, hour, minute });
                  }}
                />
              </span>
              <span className="rt-time-zone">{browserTimeZoneLabel()}</span>
            </div>
          ) : null}
          {schedule === "daily" ? (
            <p className="rt-hint" data-tone="warn">
              Daily checks use 7× the credits of weekly ones.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

export function DomainInputRow({
  id,
  value,
  error,
  autoFocus,
  onChange,
  onBlur,
}: {
  id: string;
  value: string;
  error: string | null;
  autoFocus: boolean;
  onChange: (value: string) => void;
  onBlur: () => void;
}) {
  return (
    <FieldRow
      label="Domain"
      htmlFor={id}
      error={error}
      hint="Subdomains count separately."
    >
      <span className="o-field" data-invalid={error ? "" : undefined}>
        <GlobeIcon aria-hidden />
        <input
          id={id}
          name="domain"
          value={value}
          placeholder="example.com"
          autoComplete="off"
          spellCheck={false}
          autoFocus={autoFocus}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-hint`}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
        />
      </span>
    </FieldRow>
  );
}

/** A labelled glass select, full width, with an optional hint. */
export function SelectRow<T extends string | number>({
  label,
  id,
  items,
  value,
  onChange,
  hint,
}: {
  label: string;
  id: string;
  items: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  hint?: string;
}) {
  return (
    <FieldRow label={label} htmlFor={id} hint={hint}>
      <Select
        items={items}
        value={value}
        onValueChange={(next) => {
          if (next !== null) onChange(next);
        }}
      >
        <SelectTrigger id={id} className="rt-select">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FieldRow>
  );
}
