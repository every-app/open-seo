import type { ReactNode } from "react";
import { FunnelSimpleIcon, XIcon } from "@phosphor-icons/react";
import { cn } from "cn";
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
