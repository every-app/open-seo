/** A percentage on a 0–100 scale. Pair with a visible value. */
export function RateBar({ value }: { value: number }) {
  return (
    <span className="o-rate-bar" aria-hidden>
      <i style={{ width: `${value}%` }} />
    </span>
  );
}
