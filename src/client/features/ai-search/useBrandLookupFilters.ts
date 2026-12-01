import { useEffect, useState } from "react";
import {
  EMPTY_QUERIES_FILTERS,
  EMPTY_TOP_PAGES_FILTERS,
  type QueriesFilterValues,
  type TopPagesFilterValues,
} from "./brandLookupFilterTypes";

// v3: the pages tab returned to provider page-level metrics after a brief
// sampled-prompt scale. Bump the prefix so local min/max filters do not carry
// between incompatible metric scales.
const STORAGE_KEY_PREFIX = "brand-lookup-filters-v3:";

type FilterValues = Record<string, string>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function loadFromStorage<T extends FilterValues>(key: string, fallback: T): T {
  const result = { ...fallback };
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return result;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return result;
    for (const name in fallback) {
      const value = parsed[name];
      if (typeof value === "string") Object.assign(result, { [name]: value });
    }
    return result;
  } catch {
    return result;
  }
}

/** One tab's applied filters, remembered per project. */
function useStoredFilters<T extends FilterValues>(key: string, empty: T) {
  const [values, setValues] = useState<T>(() => loadFromStorage(key, empty));
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(values));
    } catch {
      // Storage full or blocked: the filters still apply for this visit.
    }
  }, [key, values]);
  return { values, set: setValues };
}

/**
 * The applied filters of each citations tab. The filter sheet edits a draft
 * and hands it here when it closes, so the table never shifts mid-edit.
 */
export function useBrandLookupFilters(projectId: string) {
  return {
    pages: useStoredFilters<TopPagesFilterValues>(
      `${STORAGE_KEY_PREFIX}${projectId}:pages`,
      EMPTY_TOP_PAGES_FILTERS,
    ),
    queries: useStoredFilters<QueriesFilterValues>(
      `${STORAGE_KEY_PREFIX}${projectId}:queries`,
      EMPTY_QUERIES_FILTERS,
    ),
  };
}
