import { DataGrid } from "./DataGrid";
import { fmtInt } from "./format";

/** A small, read-only slice of the active table in the summary's place.
 * No moving click targets when the summary and full table take over. */
export function ResultPreview({
  label,
  metric,
  rows,
  pending = true,
}: {
  label: string;
  metric: string;
  rows: { name: string | null; value: number | null }[];
  pending?: boolean;
}) {
  return (
    <section className="o-panel o-results o-thick o-cast">
      <header className="o-res-head">
        <h2 className="o-panel-title">First results</h2>
        <span className="o-hint" role="status">
          {pending ? "Loading the overview…" : "Partial results"}
        </span>
      </header>
      <DataGrid
        label={`First results by ${label.toLowerCase()}`}
        rows={rows}
        getRowId={(row) => String(rows.indexOf(row))}
        columns={[
          {
            id: "name",
            header: label,
            width: "minmax(0,1fr)",
            cell: (row) => (
              <span className="o-kw">
                <span className="o-preview-label" title={row.name ?? undefined}>
                  {row.name || "–"}
                </span>
              </span>
            ),
          },
          {
            id: "value",
            header: metric,
            align: "end",
            width: "116px",
            cell: (row) => fmtInt(row.value),
          },
        ]}
      />
    </section>
  );
}
