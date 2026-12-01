import { cssVars } from "./format";

/**
 * A running job's one progress sign. It takes the place of the button that
 * started the job, the same size, and fills left to right as the job's steps
 * finish. Everything else waits quietly (empty values, pending marks) and
 * fills in place, with no spinner of its own.
 */
export function JobMeter({
  label,
  done,
  total,
  unit,
  title,
}: {
  /** What is happening, e.g. "Checking". */
  label: string;
  done: number;
  total: number;
  /** For screen readers, e.g. "searches". */
  unit: string;
  /** What the job covers and how long it usually takes. */
  title?: string;
}) {
  const percent = total ? Math.min(100, (done / total) * 100) : 0;
  return (
    <div
      className="o-meter"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      aria-valuetext={`${done.toLocaleString()} of ${total.toLocaleString()} ${unit} done`}
      title={title}
      style={cssVars({ "--o-done": `${percent}%` })}
    >
      <span className="o-meter-label">
        {label}
        <span className="o-meter-count o-tnum">
          {done.toLocaleString()} of {total.toLocaleString()}
        </span>
      </span>
    </div>
  );
}
