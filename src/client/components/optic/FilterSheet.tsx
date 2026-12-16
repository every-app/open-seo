import type { ReactNode } from "react";
import {
  FunnelSimpleIcon,
  MagnifyingGlassIcon,
  MinusIcon,
  XIcon,
} from "@phosphor-icons/react";
import { cn } from "cn";
import { fmtInt } from "./format";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/client/components/ui/popover";

/**
 * The Filter button and the sheet it opens. The sheet edits a draft: `onOpen`
 * resets the draft and opens, `onClose` applies it and closes, so the table
 * under the sheet doesn't jump while you adjust. The button carries
 * `data-filter-trigger` for the page's "f" shortcut.
 */
export function FilterSheet({
  open,
  onOpen,
  onClose,
  active,
  disabled,
  className,
  children,
}: {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  /** How many filters are applied. */
  active: number;
  disabled?: boolean;
  /** An area class, for a sheet that uses that area's styles. */
  className?: string;
  children: ReactNode;
}) {
  return (
    <Popover open={open} onOpenChange={(next) => (next ? onOpen() : onClose())}>
      <PopoverTrigger
        disabled={disabled}
        render={
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm"
            data-filter-trigger
          />
        }
      >
        <FunnelSimpleIcon aria-hidden />
        {active > 0 ? "Edit filters" : "Filter"}
        {active === 0 ? <span className="o-kbd">F</span> : null}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={8}
        className={cn("o-filter-pop gap-0", className)}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

/** An applied filter: click it to edit the filters, or its × to remove it. */
export function FilterChip({
  name,
  value,
  onEdit,
  onRemove,
  removeLabel,
}: {
  name?: string;
  value: ReactNode;
  onEdit: () => void;
  onRemove: () => void;
  /** The × button's accessible name. Defaults to "Remove <name> filter". */
  removeLabel?: string;
}) {
  return (
    <span className="o-chip">
      <button type="button" onClick={onEdit} title="Edit filters">
        {name ? <span className="o-k">{name}</span> : null}
        <span className="max-w-56 truncate">{value}</span>
      </button>
      <button
        type="button"
        className="o-x"
        aria-label={removeLabel ?? `Remove ${name?.toLowerCase()} filter`}
        onClick={onRemove}
      >
        <XIcon aria-hidden />
      </button>
    </span>
  );
}

type Terms = { include: string; exclude: string };

export function WordFilter({
  values,
  onChange,
  placeholders = { include: "audit, checker", exclude: "jobs, free" },
  shortLabels = false,
}: {
  values: Terms;
  onChange: (patch: Partial<Terms>) => void;
  placeholders?: Terms;
  shortLabels?: boolean;
}) {
  return (
    <div className="o-terms">
      <label>
        <span>{shortLabels ? "Include" : "Include words"}</span>
        <span className="o-field">
          <MagnifyingGlassIcon aria-hidden />
          <input
            value={values.include}
            placeholder={placeholders.include}
            aria-label="Include words, separated by commas"
            onChange={(event) => onChange({ include: event.target.value })}
          />
        </span>
      </label>
      <label>
        <span>{shortLabels ? "Exclude" : "Exclude words"}</span>
        <span className="o-field">
          <MinusIcon aria-hidden />
          <input
            value={values.exclude}
            placeholder={placeholders.exclude}
            aria-label="Exclude words, separated by commas"
            onChange={(event) => onChange({ exclude: event.target.value })}
          />
        </span>
      </label>
    </div>
  );
}

export function FilterActions({
  active,
  onClear,
  onApply,
  shown,
  total,
  noun,
  pendingLabel,
}: {
  active: boolean;
  onClear: () => void;
  onApply: () => void;
  shown: number | null | undefined;
  total: number;
  noun: string | { one: string; many: string };
  pendingLabel?: ReactNode;
}) {
  function resultLabel() {
    const many = typeof noun === "string" ? noun : noun.many;
    if (shown == null) return pendingLabel ?? `Show ${many}`;
    if (shown === 0) return `No ${many} match`;
    if (shown === total) {
      const label = shown === 1 && typeof noun !== "string" ? noun.one : many;
      return `Show all ${fmtInt(shown)} ${label}`;
    }
    return `Show ${fmtInt(shown)} of ${fmtInt(total)} ${many}`;
  }

  return (
    <div className="o-filter-foot">
      <button
        type="button"
        className="o-btn o-btn-quiet o-sm"
        disabled={!active}
        onClick={onClear}
      >
        Clear all
      </button>
      <button
        type="button"
        className="o-btn o-btn-primary o-sm"
        aria-live="polite"
        onClick={onApply}
      >
        {resultLabel()}
      </button>
    </div>
  );
}
