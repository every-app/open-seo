import { Ghost } from "./parts";

export function OverviewSkeleton() {
  return (
    // Activation decides whether setup belongs here. A guessed checklist
    // would push the entire grid down on every completed project.
    <div className="o-dash-grid" aria-hidden>
      <DashboardPlaceholder card="search" />
      <DashboardPlaceholder card="analytics" />
      <DashboardPlaceholder card="stats" />
      <DashboardPlaceholder card="stats" />
    </div>
  );
}

export function DashboardPlaceholder({
  card,
}: {
  card: "stats" | "search" | "analytics";
}) {
  return (
    <section
      aria-hidden
      className="o-panel o-thick o-cast o-dash-panel o-dash-skel"
      data-card={card}
    >
      <header className="o-dash-head">
        <Ghost width={140} />
      </header>
      <div className="o-dash-body">
        {card === "stats" ? (
          <div className="o-dash-stats">
            {[64, 56, 72].map((w, i) => (
              <div key={i} className="o-stat">
                <Ghost width={72} height={6} />
                <Ghost width={w} height={14} className="o-dash-ghost-v" />
              </div>
            ))}
          </div>
        ) : (
          <div className="o-dash-ghost-lines">
            <Ghost width={220} />
            <Ghost width={160} />
            <Ghost width={124} height={28} />
          </div>
        )}
      </div>
    </section>
  );
}
