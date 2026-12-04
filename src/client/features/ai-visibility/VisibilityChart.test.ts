import { expect, it, vi } from "vitest";
import type { AiTrend } from "@/shared/ai-visibility";
import { trendPoints } from "./VisibilityChart";

vi.mock("@/serverFunctions/ai-visibility", () => ({}));

const run = (
  createdAt: string,
  mentionRate: number | null,
  answered: number,
) => ({
  runId: createdAt,
  createdAt,
  mentionRate,
  citationRate: null,
  coverage: { runs: 1, expected: 10, answered, noAnswer: 0, failed: 0 },
});

const points = (runs: AiTrend["runs"]) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- trendPoints reads only the period start and runs
  trendPoints({
    current: { start: "2026-10-01T00:00:00.000Z" },
    runs,
  } as AiTrend).map((point) => point.mention);

it("keeps the day's full check when one prompt is rerun later", () => {
  expect(
    points([
      run("2026-10-02T12:00:00.000Z", 10, 10),
      run("2026-10-02T13:00:00.000Z", 100, 1),
    ]),
  ).toEqual([10]);
});

it("plots a later run that collected more answers than the first", () => {
  expect(
    points([
      run("2026-10-02T12:00:00.000Z", null, 0),
      run("2026-10-02T13:00:00.000Z", 100, 1),
      run("2026-10-03T12:00:00.000Z", 20, 10),
      run("2026-10-03T13:00:00.000Z", 30, 10),
    ]),
  ).toEqual([100, 30]);
});
