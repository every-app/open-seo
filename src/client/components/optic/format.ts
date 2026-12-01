import type { CSSProperties } from "react";

const intFormat = new Intl.NumberFormat("en-US");
const compactFormat = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function fmtInt(value: number | null | undefined) {
  return value == null ? "–" : intFormat.format(value);
}

/** Compact counts for tight places: 8.1K, 1.2M. */
export function fmtCompact(value: number | null | undefined) {
  return value == null ? "–" : compactFormat.format(value);
}

export function fmtMoney(value: number | null | undefined) {
  return value == null ? "–" : `$${value.toFixed(2)}`;
}

export function fmtDecimal(value: number | null | undefined) {
  return value == null ? "–" : value.toFixed(2);
}

/** Inline custom properties, typed so React accepts them. */
export function cssVars(
  values: CSSProperties & Record<`--${string}`, string>,
): CSSProperties {
  return values;
}
