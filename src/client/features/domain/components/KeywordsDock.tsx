import { useQueryClient } from "@tanstack/react-query";
import { BookmarkSimpleIcon, CopyIcon } from "@phosphor-icons/react";
import {
  copyLines,
  ExportMenu,
  fmtInt,
  SelectionDock,
  Spinner,
} from "@/client/components/optic";
import { saveSelectedKeywords } from "@/client/features/domain/domainActions";
import { useSaveKeywordsMutation } from "@/client/features/domain/mutations";
import type { KeywordRow } from "@/client/features/domain/types";
import { keywordsToTable } from "@/client/features/domain/utils";
import { exportRows } from "@/client/lib/exportRows";
import { useMoney } from "@/client/lib/useMoney";

/** The selection bar for Top keywords: save, export or copy what's selected. */
export function KeywordsDock({
  projectId,
  target,
  locationCode,
  canSave,
  selected,
  onChange,
}: {
  projectId: string;
  target: string;
  /** The market the rows came from, saved with their metrics. */
  locationCode: number | undefined;
  canSave: boolean;
  selected: Map<string, KeywordRow>;
  onChange: (next: Map<string, KeywordRow>) => void;
}) {
  const queryClient = useQueryClient();
  const saveMutation = useSaveKeywordsMutation({ projectId, queryClient });
  const money = useMoney();
  const rows = [...selected.values()];
  const count = rows.length;

  return (
    <SelectionDock
      count={count}
      // The table's header checkbox selects the whole page.
      total={count}
      onClear={() => onChange(new Map())}
    >
      <button
        type="button"
        className="o-btn o-btn-quiet"
        disabled={!canSave || saveMutation.isPending}
        title={canSave ? undefined : "Nothing to save for this lookup"}
        onClick={() =>
          saveSelectedKeywords({
            selectedKeywords: new Set(selected.keys()),
            filteredKeywords: rows,
            save: saveMutation.mutate,
            projectId,
            locationCode,
          })
        }
      >
        {saveMutation.isPending ? (
          <Spinner size="xs" />
        ) : (
          <BookmarkSimpleIcon aria-hidden />
        )}
        <span className="o-t">Save</span>
      </button>
      <ExportMenu
        trigger="dock"
        label={`Export ${fmtInt(count)} selected ${count === 1 ? "keyword" : "keywords"}`}
        onExport={(format) =>
          void exportRows({
            format,
            feature: "domain_overview",
            ...keywordsToTable(rows, money),
            filename: `${target.replaceAll("/", "-")}-selected-keywords`,
            scope: "selection",
          })
        }
      />
      <button
        type="button"
        className="o-btn o-btn-quiet"
        onClick={() => void copyLines(rows.map((row) => row.keyword))}
      >
        <CopyIcon aria-hidden />
        <span className="o-t">Copy</span>
      </button>
    </SelectionDock>
  );
}
