import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { LockIcon, WarningIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { GlassDialog, Seg, Spinner } from "@/client/components/optic";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import { useHostedPlanGate } from "@/client/features/billing/HostedPlanGate";
import {
  browserTimeZoneLabel,
  describeSchedule,
  localScheduleTimeFrom,
  randomScheduleDate,
  WEEKDAYS,
  withBrowserTimeZone,
  type LocalScheduleTime,
} from "@/client/features/rank-tracking/scheduleTime";
import { parseDbTimestamp } from "@/client/lib/db-timestamp";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import {
  type getLocalTracker,
  updateLocalSettings,
} from "@/serverFunctions/local-seo";
import { SUBSCRIBE_ROUTE } from "@/shared/billing";
import {
  estimateLocalScheduledCheckCost,
  localGridLocation,
  type LocalScheduleInterval,
} from "@/shared/local-seo";
import { scheduledChecksPerMonth } from "@/shared/rank-tracking";
import { FieldBlock, GridNameField } from "./LocalFields";
import { formatLocalCost, plural } from "./LocalParts";

const SCHEDULES: { value: LocalScheduleInterval; label: string }[] = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "manual", label: "Manual" },
];

const WEEKDAY_ITEMS = WEEKDAYS.map((day, index) => ({
  value: index,
  label: day,
}));

export function LocalScheduleField({
  schedule,
  onSchedule,
  time,
  onTime,
  showTime,
  onShowTime,
}: {
  schedule: LocalScheduleInterval;
  onSchedule: (schedule: LocalScheduleInterval) => void;
  time: LocalScheduleTime;
  onTime: (time: LocalScheduleTime) => void;
  showTime: boolean;
  onShowTime: () => void;
}) {
  const id = useId();
  return (
    <FieldBlock label="Schedule">
      <Seg
        block
        label="Schedule"
        value={schedule}
        onChange={onSchedule}
        options={SCHEDULES}
      />
      {schedule === "manual" ? (
        <p className="o-ls-hint">
          Rankings are only checked when you press Check rankings.
        </p>
      ) : (
        <>
          <p className="o-ls-hint">
            {describeSchedule(schedule, time)}
            {showTime ? null : (
              <>
                {" · "}
                <button
                  type="button"
                  className="o-ls-link"
                  onClick={onShowTime}
                >
                  Change time
                </button>
              </>
            )}
          </p>
          {showTime ? (
            <div className="o-ls-time">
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
                    className="o-ls-select"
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
              <span className="o-field o-ls-time-field">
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
              <span className="o-ls-time-zone">{browserTimeZoneLabel()}</span>
            </div>
          ) : null}
        </>
      )}
    </FieldBlock>
  );
}

/** Per-check and monthly estimate text for dialog footers when scheduled. */
export function scheduledEstimateNote(
  schedule: Exclude<LocalScheduleInterval, "manual">,
  searches: number,
) {
  const estimate = estimateLocalScheduledCheckCost(searches);
  const perCheckUsd = isHostedClientAuthMode()
    ? estimate.costUsd
    : estimate.rawUsd;
  const checksPerMonth = scheduledChecksPerMonth(schedule);
  return `Each ${schedule} check: ${plural(searches, "search", "searches")} (up to ${formatLocalCost(perCheckUsd)} · ~${formatLocalCost(perCheckUsd * checksPerMonth)}/mo).`;
}

export function LocalConfigureDialog({
  projectId,
  tracker,
  keywordCount,
  points,
  onClose,
}: {
  projectId: string;
  tracker: Awaited<ReturnType<typeof getLocalTracker>>["tracker"];
  keywordCount: number;
  points: number;
  onClose: () => void;
}) {
  const planStatus = useHostedPlanGate();
  const queryClient = useQueryClient();
  const [gridName, setGridName] = useState(tracker.gridName ?? "");
  const nameChanged = gridName.trim() !== (tracker.gridName ?? "");
  const [schedule, setSchedule] = useState<LocalScheduleInterval>(
    tracker.scheduleInterval,
  );
  const [time, setTime] = useState<LocalScheduleTime>(() =>
    localScheduleTimeFrom(
      tracker.nextCheckAt
        ? parseDbTimestamp(tracker.nextCheckAt)
        : randomScheduleDate(),
    ),
  );
  const [timeEdited, setTimeEdited] = useState(false);
  const [showTime, setShowTime] = useState(false);

  const scheduleChanged =
    schedule !== tracker.scheduleInterval ||
    (schedule !== "manual" && timeEdited);

  const save = useMutation({
    mutationFn: () =>
      updateLocalSettings({
        data: {
          projectId,
          trackerId: tracker.id,
          gridName: nameChanged ? gridName : undefined,
          schedule: scheduleChanged
            ? {
                interval: schedule,
                time:
                  schedule === "manual" ? undefined : withBrowserTimeZone(time),
              }
            : undefined,
        },
      }),
    meta: { errorToast: false },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["localSeo", projectId],
      });
      onClose();
      toast.success("Changes saved");
    },
  });

  const searches = keywordCount * points;
  const estimate = estimateLocalScheduledCheckCost(searches);
  const perCheckUsd = isHostedClientAuthMode()
    ? estimate.costUsd
    : estimate.rawUsd;
  const checksPerMonth =
    schedule === "manual" ? 0 : scheduledChecksPerMonth(schedule);

  return (
    <GlassDialog
      className="o-area-local-seo"
      title="Tracker settings"
      description={`${tracker.title} · ${localGridLocation(tracker)}${tracker.gridCity ? " · Google Maps" : ""}`}
      onClose={onClose}
      busy={save.isPending}
      actions={
        <>
          <button
            type="button"
            className="o-btn o-btn-quiet"
            disabled={save.isPending}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="o-btn o-btn-primary"
            disabled={(!nameChanged && !scheduleChanged) || save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending ? <Spinner size="xs" /> : null}
            Save changes
          </button>
        </>
      }
    >
      <div className="o-ls-form">
        <GridNameField value={gridName} onChange={setGridName} />
        <LocalScheduleField
          schedule={schedule}
          onSchedule={setSchedule}
          time={time}
          onTime={(next) => {
            setTime(next);
            setTimeEdited(true);
          }}
          showTime={showTime}
          onShowTime={() => setShowTime(true)}
        />
        {schedule !== "manual" && searches > 0 ? (
          <dl className="o-ls-sum">
            <div>
              <dt>Searches</dt>
              <dd className="o-tnum">
                {keywordCount} {keywordCount === 1 ? "keyword" : "keywords"} ×{" "}
                {points} points = <b>{searches.toLocaleString()}</b>
              </dd>
            </div>
            <div>
              <dt>Per check</dt>
              <dd className="o-tnum">
                up to <b>{formatLocalCost(perCheckUsd)}</b>
              </dd>
            </div>
            <div>
              <dt>Est. monthly</dt>
              <dd className="o-tnum">
                up to <b>{formatLocalCost(perCheckUsd * checksPerMonth)}</b> (
                {plural(checksPerMonth, "check")})
              </dd>
            </div>
          </dl>
        ) : schedule !== "manual" ? (
          <p className="o-ls-hint">
            Scheduled checks start once you add keywords.
          </p>
        ) : null}
        {schedule !== "manual" && planStatus === "free" ? (
          <p className="o-notice o-ls-strip">
            <LockIcon aria-hidden />
            <span>
              Scheduled checks need a paid plan.{" "}
              <Link
                className="o-ls-link"
                to={SUBSCRIBE_ROUTE}
                search={{ upgrade: true }}
              >
                Upgrade plan
              </Link>
            </span>
          </p>
        ) : null}
      </div>
      {save.isError ? (
        <p className="o-error-strip o-ls-strip" role="alert">
          <WarningIcon aria-hidden />
          <span>
            {getStandardErrorMessage(
              save.error,
              "Could not save these settings.",
            )}
          </span>
        </p>
      ) : null}
    </GlassDialog>
  );
}
