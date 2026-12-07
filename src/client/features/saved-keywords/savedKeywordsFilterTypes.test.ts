import { describe, expect, it } from "vitest";
import {
  compileSavedKeywordsFilters,
  EMPTY_SAVED_KEYWORDS_FILTERS,
} from "@/client/features/saved-keywords/savedKeywordsFilterTypes";
import { Currency } from "@/shared/currency";

const pounds = { currency: Currency.Gbp, perUsd: 0.77009 };

describe("compileSavedKeywordsFilters", () => {
  it("keeps the CPC rows whose rounded amount the table shows in range", () => {
    const { minCpc, maxCpc } = compileSavedKeywordsFilters(
      { ...EMPTY_SAVED_KEYWORDS_FILTERS, minCpc: "5", maxCpc: "5" },
      pounds,
    );

    // $6.49 shows as £5.00 (£4.998); $6.50 shows as £5.01.
    expect(minCpc).toBeLessThanOrEqual(6.49);
    expect(maxCpc).toBeGreaterThanOrEqual(6.49);
    expect(maxCpc).toBeLessThan(6.5);
  });
});
