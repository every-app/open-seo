export function ChartSkeleton() {
  return (
    <div className="o-chart o-chart-skeleton" aria-hidden>
      {Array.from({ length: 12 }, (_, index) => (
        <span key={index} className="o-ghost" />
      ))}
    </div>
  );
}

/** For simple lists without column headings. Tables use DataGrid loading. */
export function SkeletonRows({
  label,
  rows = 5,
}: {
  label: string;
  rows?: number;
}) {
  return (
    <div role="status">
      <span className="o-sr">{label}</span>
      <div className="o-skeleton" aria-hidden>
        {Array.from({ length: rows }, (_, index) => (
          <div className="o-row" key={index}>
            <span className="o-cell">
              <span
                className="o-ghost"
                style={{ width: [64, 48, 58, 42, 56][index % 5] + "%" }}
              />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
