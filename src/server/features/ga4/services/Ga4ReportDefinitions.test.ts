import { describe, expect, it } from "vitest";
import { buildGa4ReportRequest } from "./Ga4ReportDefinitions";

describe("ai_referral channel", () => {
  it("matches Google's AI channel or assistant sources and drops paid mediums", () => {
    const { dimensionFilter } = buildGa4ReportRequest({
      kind: "landing_pages",
      channel: "ai_referral",
      startDate: "2026-07-09",
      endDate: "2026-08-05",
      limit: 100,
      offset: 0,
    });

    const chatGptSource: unknown = expect.stringContaining(
      String.raw`chatgpt\.com`,
    );
    const paidMedium: unknown = expect.stringContaining("ppc");
    expect(dimensionFilter).toMatchObject({
      andGroup: {
        expressions: [
          {
            orGroup: {
              expressions: [
                {
                  filter: {
                    fieldName: "sessionDefaultChannelGroup",
                    stringFilter: { matchType: "EXACT", value: "AI Assistant" },
                  },
                },
                {
                  filter: {
                    fieldName: "sessionSource",
                    stringFilter: {
                      matchType: "FULL_REGEXP",
                      value: chatGptSource,
                    },
                  },
                },
              ],
            },
          },
          {
            notExpression: {
              filter: {
                fieldName: "sessionMedium",
                stringFilter: {
                  matchType: "FULL_REGEXP",
                  value: paidMedium,
                },
              },
            },
          },
        ],
      },
    });
  });
});
