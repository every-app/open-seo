import { CalendarDotsIcon, PauseIcon } from "@phosphor-icons/react";
import type { AiTracker } from "@/shared/ai-visibility";
import { scheduleLabel } from "@/shared/rank-tracking";
import { aiDate } from "./shared";

/** The schedule section of Tracking settings. Changes go through a cost review. */
export function TrackingScheduleSummary({
  tracker,
  canSchedule,
  pausePending,
  onSchedule,
  onPause,
}: {
  tracker: AiTracker;
  canSchedule: boolean;
  pausePending: boolean;
  onSchedule: () => void;
  onPause: () => void;
}) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold">Schedule</h3>
      {tracker.enabled ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-(--o-r-ctl) bg-(--o-fill) px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--o-line)]">
          <p className="text-sm">
            {scheduleLabel(tracker.scheduleInterval)}
            <span className="text-(--o-ink-2)">
              {" "}
              · Next run {aiDate(tracker.nextCheckAt)}
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="o-btn o-btn-quiet o-sm"
              disabled={pausePending}
              onClick={onPause}
            >
              <PauseIcon aria-hidden />
              Pause
            </button>
            <button
              type="button"
              className="o-btn o-btn-secondary o-sm"
              disabled={!canSchedule}
              onClick={onSchedule}
            >
              <CalendarDotsIcon aria-hidden />
              Change schedule
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-(--o-r-ctl) bg-(--o-fill) px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--o-line)]">
          <p className="text-sm text-(--o-ink-2)">
            Not scheduled. Prompts run only when you use Run now.
          </p>
          <button
            type="button"
            className="o-btn o-btn-secondary o-sm"
            disabled={!canSchedule}
            onClick={onSchedule}
          >
            <CalendarDotsIcon aria-hidden />
            Schedule tracking
          </button>
        </div>
      )}
    </section>
  );
}
