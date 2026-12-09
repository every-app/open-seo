import { useState } from "react";
import { ChartBarIcon } from "@phosphor-icons/react";
import type { BillingUsage as BillingUsageData } from "@/server/billing/usage";
import { SectionMessage } from "@/client/components/optic";
import { useBillingUsage } from "@/client/features/billing/useBillingUsage";
import { LoadError, Note } from "@/client/features/settings/optic/layout";

// Usage events carry a project from Nov 1, 2026. Until that day leaves the
// 30-day window, older usage still shows as Workspace.
const PROJECT_USAGE_COMPLETE_AT = Date.parse("2026-12-02T00:00:00Z");

/** The billing Usage tab: the last 30 days by day, feature and project. */
export function BillingUsage() {
  const usageQuery = useBillingUsage();

  if (usageQuery.isPending) return <UsageSkeleton />;
  if (!usageQuery.data) {
    return (
      <div className="o-ws-usage">
        <LoadError
          error={usageQuery.error}
          fallback="Failed to load usage."
          onRetry={() => void usageQuery.refetch()}
          retrying={usageQuery.isFetching}
        />
      </div>
    );
  }
  return (
    <>
      {usageQuery.isError ? (
        <div className="o-ws-usage-alert">
          <LoadError
            error={usageQuery.error}
            fallback="Failed to refresh usage."
            onRetry={() => void usageQuery.refetch()}
            retrying={usageQuery.isFetching}
          />
        </div>
      ) : null}
      <UsageReport usage={usageQuery.data} />
    </>
  );
}

function UsageReport({ usage }: { usage: BillingUsageData }) {
  const totalUsd = usage.days.reduce((sum, day) => sum + day.usd, 0);

  // Every section would be empty, so one empty state stands for all three.
  if (totalUsd === 0) {
    return (
      <SectionMessage compact icon={ChartBarIcon} title="No usage recorded yet">
        Paid research shows up here by day, feature and project.
      </SectionMessage>
    );
  }

  return (
    <div className="o-ws-usage">
      <div className="o-ws-usage-top">
        <div>
          <p className="o-ws-sum-label">Spent in the last 30 days</p>
          <p className="o-ws-usage-total o-tnum">${totalUsd.toFixed(2)}</p>
        </div>
        <UsageChart days={usage.days} />
      </div>

      {Date.now() < PROJECT_USAGE_COMPLETE_AT ? (
        <Note>
          Project tracking started Nov 1, so earlier usage shows as Workspace.
        </Note>
      ) : null}

      <div className="o-ws-breakdowns">
        <Breakdown title="By feature" rows={usage.features} />
        <Breakdown title="By project" rows={usage.projects} />
      </div>
    </div>
  );
}

/** Daily spend as bars; hovering or focusing a bar reads it out. */
function UsageChart({ days }: { days: BillingUsageData["days"] }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(...days.map((day) => day.usd), 0.01);
  const shown = active === null ? null : days[active];
  const first = days[0];
  const last = days[days.length - 1];
  return (
    <div className="o-ws-usage-chart">
      <p className="o-ws-usage-read" aria-live="polite">
        {shown ? (
          <>
            <b className="o-tnum">${shown.usd.toFixed(2)}</b>{" "}
            {formatShortDate(shown.date)}
          </>
        ) : (
          <>
            Peak <b className="o-tnum">${max.toFixed(2)}</b> a day
          </>
        )}
      </p>
      <div
        className="o-ws-bars"
        role="img"
        aria-label={`Daily spend over the last ${days.length} days, peaking at $${max.toFixed(2)}`}
        onMouseLeave={() => setActive(null)}
      >
        {days.map((day, index) => (
          <span
            key={day.date}
            className="o-ws-bar"
            data-on={active === index ? "" : undefined}
            onMouseEnter={() => setActive(index)}
          >
            <i
              style={{
                height: `${day.usd > 0 ? Math.max((day.usd / max) * 100, 3) : 0}%`,
              }}
            />
          </span>
        ))}
      </div>
      {first && last ? (
        <div className="o-ws-bars-axis">
          <span>{formatShortDate(first.date)}</span>
          <span>{formatShortDate(last.date)}</span>
        </div>
      ) : null}
    </div>
  );
}

function Breakdown({
  title,
  rows,
}: {
  title: string;
  rows: BillingUsageData["features"];
}) {
  const total = rows.reduce((sum, row) => sum + row.usd, 0);

  return (
    <section className="o-ws-breakdown">
      <h3>{title}</h3>
      <ul>
        {rows.map((row) => (
          <li key={row.label}>
            <div className="o-ws-breakdown-line">
              <span>{row.label}</span>
              <span className="o-tnum">${row.usd.toFixed(2)}</span>
            </div>
            <div className="o-ws-meter" aria-hidden>
              <i style={{ width: `${(row.usd / total) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function UsageSkeleton() {
  return (
    <div aria-busy className="o-ws-usage">
      <div className="o-ws-usage-top">
        <div>
          <span className="o-ghost" style={{ width: 140 }} />
          <span
            className="o-ghost"
            style={{ width: 90, height: 18, marginTop: 12 }}
          />
        </div>
        <span className="o-ghost" style={{ width: "100%", height: 120 }} />
      </div>
      <div className="o-ws-breakdowns">
        {[0, 1].map((column) => (
          <div key={column} className="o-ws-breakdown">
            {[0, 1, 2, 3].map((row) => (
              <span
                key={row}
                className="o-ghost"
                style={{ width: "100%", marginTop: 16 }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function formatShortDate(timestamp: number) {
  return new Date(timestamp).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}
