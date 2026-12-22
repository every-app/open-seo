import {
  formatLocationLabel,
  SERP_LANGUAGE_OPTIONS,
} from "@/shared/keyword-locations";
import { MAX_ORGANIC_DEPTH, pagesToDepth } from "@/shared/rank-tracking";
import { domainField } from "@/types/schemas/domain";
import { useId, type ReactNode } from "react";
import { GlobeIcon } from "@phosphor-icons/react";
import { Seg } from "@/client/components/optic";
import { TrackerLocationSelect } from "./TrackerLocationSelect";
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
  { length: MAX_ORGANIC_DEPTH / 10 },
  (_, i) => i + 1,
).map((pages) => ({
  value: pagesToDepth(pages),
  label: `Top ${pages * 10} results · ${pages} ${pages === 1 ? "page" : "pages"}`,
}));

export function trackedLocations(
  values: FormValues,
  configs: RankTrackingConfig[],
) {
  const domain = domainField.safeParse(values.domain).data;
  return new Set(
    configs.flatMap((config) =>
      config.domain === domain &&
      config.locationCode === values.locationCode &&
      config.languageCode === values.languageCode &&
      config.locationName
        ? [config.locationName]
        : [],
    ),
  );
}

export function validate(values: FormValues, configs: RankTrackingConfig[]) {
  const fields: Partial<Record<keyof FormValues, string>> = {};
  if (!values.domain.trim()) {
    fields.domain = "Enter a domain";
  } else if (!domainField.safeParse(values.domain).success) {
    fields.domain = "Enter a valid domain, like example.com";
  }
  if (values.targetingMode === "local" && !values.locationNames.length) {
    fields.locationNames =
      "Pick a city or region, or search from the whole country";
  }
  const tracked = trackedLocations(values, configs);
  const duplicate = values.locationNames.find((name) => tracked.has(name));
  if (duplicate)
    fields.locationNames = `${formatLocationLabel(duplicate)} is already tracked in this language. Remove it to continue.`;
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
  locationNames,
  onLocationNames,
  tracked,
  countryCode,
  error,
}: {
  mode: "national" | "local";
  onMode: (mode: "national" | "local") => void;
  locationNames: string[];
  onLocationNames: (names: string[]) => void;
  tracked: Set<string>;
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
            { value: "local", label: "Cities or regions" },
          ]}
        />
        {mode === "local" ? (
          <TrackerLocationSelect
            key={countryCode}
            value={locationNames}
            onChange={onLocationNames}
            countryCode={countryCode}
            tracked={tracked}
            error={error}
          />
        ) : null}
      </div>
    </FieldRow>
  );
}

export function DevicesRow({
  value,
  onChange,
}: {
  value: FormValues["devices"];
  onChange: (devices: FormValues["devices"]) => void;
}) {
  return (
    <FieldRow
      label="Devices"
      hint={
        value === "both"
          ? "Checking both devices uses twice the credits per keyword."
          : undefined
      }
    >
      <Seg
        block
        label="Devices"
        value={value}
        onChange={onChange}
        options={[
          { value: "mobile", label: "Mobile" },
          { value: "desktop", label: "Desktop" },
          { value: "both", label: "Both" },
        ]}
      />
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
