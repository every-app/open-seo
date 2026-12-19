import type { ReactNode } from "react";
import {
  BracketsCurlyIcon,
  CaretDownIcon,
  CopyIcon,
  DownloadSimpleIcon,
  FileXlsIcon,
  TableIcon,
} from "@phosphor-icons/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";

type Format = "csv" | "excel" | "sheets";

const FORMATS: Record<
  Format,
  { label: string; icon: typeof DownloadSimpleIcon }
> = {
  csv: { label: "Download CSV", icon: DownloadSimpleIcon },
  excel: { label: "Download for Excel", icon: FileXlsIcon },
  sheets: { label: "Open in Google Sheets", icon: TableIcon },
};

/**
 * The one export menu. The label names what is exported ("Export 149
 * keywords"); the trigger is a labelled secondary button in a panel head, a
 * quiet button in the selection dock, or an icon in a tight header.
 */
export function ExportMenu({
  label,
  children,
  onOpenChange,
  onExport,
  formats = ["csv", "excel", "sheets"],
  onJson,
  onCopy,
  copyLabel = "Copy",
  trigger = "button",
  disabled = false,
}: {
  label: string;
  /** Options that choose what the format actions export. */
  children?: ReactNode;
  onOpenChange?: (open: boolean) => void;
  onExport: (format: Format) => void;
  formats?: Format[];
  onJson?: () => void;
  /** Adds a copy item under a separator. */
  onCopy?: () => void;
  copyLabel?: string;
  trigger?: "button" | "dock" | "icon";
  disabled?: boolean;
}) {
  const triggerEl =
    trigger === "button" ? (
      <button
        type="button"
        className="o-btn o-btn-secondary o-sm"
        aria-label={label}
      />
    ) : trigger === "dock" ? (
      <button type="button" className="o-btn o-btn-quiet" />
    ) : (
      <button
        type="button"
        className="o-btn o-btn-quiet o-sm o-icon-btn"
        aria-label={label}
      />
    );
  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger disabled={disabled} render={triggerEl}>
        <DownloadSimpleIcon aria-hidden />
        {trigger === "icon" ? null : (
          <span className={trigger === "dock" ? "o-t" : "o-export-label"}>
            Export
          </span>
        )}
        {trigger === "button" ? <CaretDownIcon aria-hidden /> : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={trigger === "dock" ? "top" : "bottom"}
        align={trigger === "dock" ? "center" : "end"}
        sideOffset={trigger === "dock" ? 12 : 8}
        className="w-60 p-1.5"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel>{label}</DropdownMenuLabel>
          {children}
          {formats.map((format) => {
            const Icon = FORMATS[format].icon;
            return (
              <DropdownMenuItem key={format} onClick={() => onExport(format)}>
                <Icon aria-hidden />
                {FORMATS[format].label}
              </DropdownMenuItem>
            );
          })}
          {onJson ? (
            <DropdownMenuItem onClick={onJson}>
              <BracketsCurlyIcon aria-hidden />
              Download JSON
            </DropdownMenuItem>
          ) : null}
          {onCopy ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onCopy}>
                <CopyIcon aria-hidden />
                {copyLabel}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
