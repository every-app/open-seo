import { useRef } from "react";
import { fmtInt, useLozenge } from "@/client/components/optic";
import type { DomainActiveTab } from "@/client/features/domain/types";

const TABS: { value: DomainActiveTab; label: string }[] = [
  { value: "keywords", label: "Top keywords" },
  { value: "pages", label: "Top pages" },
];

/**
 * The results panel's title is the choice of table: Top keywords or Top
 * pages, as tabs on a sliding glass lozenge. The open tab carries its count.
 */
export function ResultTabs({
  value,
  count,
  onChange,
}: {
  value: DomainActiveTab;
  /** Rows the open tab's table can page through, once known. */
  count: number | null;
  onChange: (tab: DomainActiveTab) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const lz = useRef<HTMLSpanElement>(null);
  useLozenge(box, lz, `${value}|${count}`);

  return (
    <div
      ref={box}
      role="tablist"
      aria-label="Results"
      className="o-seg o-dom-tabs"
      onKeyDown={(event) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const index = TABS.findIndex((tab) => tab.value === value);
        const next = TABS[(index + step + TABS.length) % TABS.length];
        onChange(next.value);
        box.current
          ?.querySelector<HTMLButtonElement>(`[data-value="${next.value}"]`)
          ?.focus();
      }}
    >
      <span ref={lz} className="o-lz o-thick o-cast" aria-hidden />
      {TABS.map((tab) => {
        const on = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            data-value={tab.value}
            data-lz-on={on ? "" : undefined}
            onClick={() => onChange(tab.value)}
          >
            {tab.label}
            {on && count != null ? (
              <span className="o-count">{fmtInt(count)}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
