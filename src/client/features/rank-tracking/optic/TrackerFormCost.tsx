import { CountryFlag } from "@/client/components/CountryFlag";
import { Checkbox } from "@/client/components/optic";
import { parseDbTimestamp } from "@/client/lib/db-timestamp";
import {
  getLocationCountryCode,
  isSupportedLocationCode,
  LOCATION_OPTIONS,
  SERP_LANGUAGE_OPTIONS,
} from "@/shared/keyword-locations";
import {
  estimateRankCheckCredits,
  RANK_CHECK_DURATION_COPY,
} from "@/shared/rank-tracking";
import type { ProjectMarket } from "@/client/features/projects/types";
import type { RankTrackingConfig } from "@/types/schemas/rank-tracking";
import { localScheduleTimeFrom, randomScheduleDate } from "../scheduleTime";
import { marketLabel, plural } from "./positions";
import { FieldRow, type FormValues } from "./TrackerFormFields";

function formatUsd(amount: number) {
  return amount < 0.01 ? amount.toFixed(4) : amount.toFixed(2);
}

export function buildTrackerFormDefaults({
  existingConfig,
  sourceConfig,
  initialMarket,
}: {
  existingConfig?: RankTrackingConfig | null;
  sourceConfig: RankTrackingConfig | null;
  initialMarket: ProjectMarket;
}): FormValues {
  const isAddLocation = !existingConfig && !!sourceConfig;
  const sourceCountryCode = sourceConfig
    ? getLocationCountryCode(sourceConfig)
    : 2840;
  const sourceLocationCode = isSupportedLocationCode(sourceCountryCode)
    ? sourceCountryCode
    : 2840;
  return {
    domain: existingConfig?.domain ?? sourceConfig?.domain ?? "",
    locationCode:
      existingConfig?.locationCode ??
      (isAddLocation ? sourceLocationCode : initialMarket.locationCode),
    languageCode:
      existingConfig?.languageCode ??
      sourceConfig?.languageCode ??
      initialMarket.languageCode,
    targetingMode: isAddLocation
      ? "local"
      : existingConfig?.locationName
        ? "local"
        : "national",
    locationName: existingConfig?.locationName ?? undefined,
    devices: existingConfig?.devices ?? sourceConfig?.devices ?? "mobile",
    schedule:
      existingConfig?.scheduleInterval ??
      sourceConfig?.scheduleInterval ??
      "weekly",
    // Shown and edited in the browser's timezone; the server converts it to UTC.
    scheduleTime: localScheduleTimeFrom(
      existingConfig?.nextCheckAt
        ? parseDbTimestamp(existingConfig.nextCheckAt)
        : randomScheduleDate(),
    ),
    serpDepth: existingConfig?.serpDepth ?? sourceConfig?.serpDepth ?? 40,
  };
}

export function LockedMarketRow({
  config,
  onAddLocation,
}: {
  config: RankTrackingConfig;
  onAddLocation?: () => void;
}) {
  const countryCode = getLocationCountryCode(config);
  const country =
    LOCATION_OPTIONS.find((option) => option.code === countryCode)?.label ??
    String(countryCode);
  const language =
    SERP_LANGUAGE_OPTIONS.find((option) => option.code === config.languageCode)
      ?.label ?? config.languageCode;
  const searchArea = config.locationName
    ? marketLabel(config)
    : "Whole country";

  return (
    <FieldRow
      label="Location & language"
      hint={
        onAddLocation ? (
          <>
            <button type="button" className="rt-link" onClick={onAddLocation}>
              Add a new location
            </button>{" "}
            to track somewhere else.
          </>
        ) : undefined
      }
    >
      <dl className="rt-cost rt-locked-market">
        <div>
          <dt>Country</dt>
          <dd className="rt-locked-country">
            <CountryFlag locationCode={countryCode} className="o-flag" />
            {country}
          </dd>
        </div>
        <div>
          <dt>Language</dt>
          <dd>{language}</dd>
        </div>
        <div>
          <dt>Where to search from</dt>
          <dd title={config.locationName ?? undefined}>{searchArea}</dd>
        </div>
      </dl>
    </FieldRow>
  );
}

export function CopyKeywordsRow({
  sourceConfig,
  keywordCount,
  checked,
  onChange,
}: {
  sourceConfig: RankTrackingConfig;
  keywordCount: number;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const label = `Copy ${plural(keywordCount, "keyword")} from ${marketLabel(sourceConfig)}`;
  return (
    <div className="rt-check-row" onClick={() => onChange(!checked)}>
      <Checkbox label={label} checked={checked} onChange={onChange} />
      <span>
        <b>{label}</b>
        <small>
          Keep the same keywords and pins, with local search volumes for this
          location.
        </small>
      </span>
    </div>
  );
}

export function CostEstimate({
  devices,
  serpDepth,
  schedule,
  keywordCount,
}: Pick<FormValues, "devices" | "serpDepth" | "schedule"> & {
  keywordCount?: number;
}) {
  const { costUsd: perKeyword } = estimateRankCheckCredits(
    ["plain keyword"],
    devices,
    serpDepth,
  );
  const checksPerMonth =
    schedule === "daily" ? 30 : schedule === "weekly" ? 4 : 1;
  const copiedCost =
    keywordCount && keywordCount > 0
      ? estimateRankCheckCredits(
          Array<string>(keywordCount).fill("plain keyword"),
          devices,
          serpDepth,
        ).costUsd
      : null;
  return (
    <dl className="rt-cost rt-cost-form">
      {copiedCost !== null && keywordCount ? (
        <div>
          <dt>{plural(keywordCount, "keyword")}, each check</dt>
          <dd>up to ${formatUsd(copiedCost)}</dd>
        </div>
      ) : (
        <div>
          <dt>Each keyword, each check</dt>
          <dd>up to ${perKeyword.toFixed(4)}</dd>
        </div>
      )}
      {schedule !== "manual" ? (
        <div>
          <dt>
            {copiedCost !== null && keywordCount
              ? `${plural(keywordCount, "keyword")}, a month`
              : "50 keywords, a month"}
          </dt>
          <dd>
            up to ${formatUsd((copiedCost ?? perKeyword * 50) * checksPerMonth)}
          </dd>
        </div>
      ) : null}
      <p>{RANK_CHECK_DURATION_COPY}</p>
    </dl>
  );
}
