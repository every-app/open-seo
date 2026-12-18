import { useState } from "react";
import { toast } from "sonner";
import {
  KEYWORD_RESEARCH_HEADERS,
  formatCentsForCsv,
} from "@/client/features/keywords/state/keywordControllerActions";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { exportRows } from "@/client/lib/exportRows";
import type { CsvValue } from "@/client/lib/csv";
import { fromUsd, type Money } from "@/client/lib/money";
import { useMoney } from "@/client/lib/useMoney";
import { exportSavedKeywords } from "@/serverFunctions/keywords";
import type { SavedKeywordRow } from "@/types/keywords";
import type { ExportSavedKeywordsInput } from "@/types/schemas/keywords";
const SAVED_KEYWORD_EXPORT_HEADERS = [
  ...KEYWORD_RESEARCH_HEADERS,
  "Tags",
  "Fetched At",
];

function savedKeywordExportRow(row: SavedKeywordRow, money: Money): CsvValue[] {
  return [
    row.keyword,
    row.searchVolume ?? "",
    row.cpc == null ? "" : fromUsd(row.cpc, money),
    row.competition ?? "",
    row.keywordDifficulty ?? "",
    row.intent ?? "",
    row.tags.map((tag) => tag.name).join(", "),
    row.fetchedAt ?? "",
  ];
}

export type SavedKeywordsExportFormat = "csv" | "excel" | "sheets";

async function runExport(
  format: SavedKeywordsExportFormat,
  rows: SavedKeywordRow[],
  money: Money,
  scope?: "selection",
) {
  const tableRows = rows.map((row) => savedKeywordExportRow(row, money));
  await exportRows({
    format,
    feature: "saved_keywords",
    headers: SAVED_KEYWORD_EXPORT_HEADERS,
    // CSV and the Excel copy of it show cents; Sheets keeps raw numbers.
    rows: format === "sheets" ? tableRows : formatCentsForCsv(tableRows),
    filename: "saved-keywords",
    scope,
  });
}

/**
 * Exports every keyword the filters show (fetched from the server, since the
 * table holds one page), or the selected rows.
 */
export function useSavedKeywordsExport(input: ExportSavedKeywordsInput) {
  const [exporting, setExporting] = useState(false);
  const money = useMoney();

  const exportFiltered = async (format: SavedKeywordsExportFormat) => {
    setExporting(true);
    try {
      const result = await exportSavedKeywords({ data: input });
      await runExport(format, result.rows, money);
    } catch (error) {
      toast.error(getStandardErrorMessage(error, "Could not export"));
    } finally {
      setExporting(false);
    }
  };

  const exportSelection = (
    format: SavedKeywordsExportFormat,
    rows: SavedKeywordRow[],
  ) => runExport(format, rows, money, "selection");

  return { exporting, exportFiltered, exportSelection };
}
