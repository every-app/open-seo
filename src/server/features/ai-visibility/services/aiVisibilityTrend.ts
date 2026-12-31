import { chunk, groupByProp } from "remeda";
import type {
  AiEngine,
  AiTrend,
  AiTrendComparison,
  AiTrendCoverage,
  AiTrendMetric,
} from "@/shared/ai-visibility";
import {
  aiEngineSchema,
  type AiTrendBreakdownInput,
  type AiTrendInput,
} from "@/types/schemas/ai-visibility";
import {
  getTrendBreakdown,
  getTrendObservations,
  listTrendRuns,
} from "../repositories/aiVisibilityTrendRepository";

/** Below this share of planned answers collected in either period, hide the change. */
const MIN_COVERAGE = 0.9;
const DAY_MS = 86_400_000;

/** Anchor the export to the period already on screen, even if the page has been open a while. */
export async function loadAiTrendBreakdown({
  projectId,
  days,
  end,
}: AiTrendBreakdownInput) {
  const start = new Date(Date.parse(end) - days * DAY_MS).toISOString();
  const { brands, pages } = await getTrendBreakdown(projectId, start, end);
  const total = brands.reduce((sum, brand) => sum + brand.mentions, 0);
  return {
    brands: brands.map((brand) => ({
      ...brand,
      share: total ? (100 * brand.mentions) / total : null,
    })),
    pages,
  };
}

type TrendRow = Awaited<ReturnType<typeof getTrendObservations>>[number];
interface Tally {
  answers: number;
  mentions: number;
  citations: number;
}
interface Cell extends Tally {
  key: string;
  engine: AiEngine;
}
type Cells = Map<string, Cell>;
type Rate = (tally: Tally) => number | null;

function answered(row: TrendRow) {
  return row.status === "completed" && row.hasAnswer === 1;
}

function emptyCoverage(): AiTrendCoverage {
  return { runs: 0, expected: 0, answered: 0, noAnswer: 0, failed: 0 };
}

function addCoverage(coverage: AiTrendCoverage, rows: TrendRow[]) {
  coverage.runs++;
  for (const row of rows) {
    coverage.expected++;
    if (answered(row)) coverage.answered++;
    else if (row.status === "completed") coverage.noAnswer++;
    else coverage.failed++;
  }
}

/** Adds answered rows only: failed or empty collections never count as absent. */
function addAnswer(tally: Tally, row: TrendRow) {
  if (!answered(row)) return;
  tally.answers++;
  if (row.mentioned) tally.mentions++;
  if (row.cited) tally.citations++;
}

function emptyTally(): Tally {
  return { answers: 0, mentions: 0, citations: 0 };
}

const mentionRate: Rate = (c) =>
  c.answers ? (c.mentions / c.answers) * 100 : null;
const citationRate: Rate = (c) =>
  c.answers ? (c.citations / c.answers) * 100 : null;

/**
 * A cell is one prompt, engine, collection market and own-brand identity.
 * New prompts, engines, markets or brand edits start new cells.
 */
function cellKey(
  row: TrendRow,
  run: {
    locationCode: number;
    languageCode: string;
    brandPatterns: string[] | null;
  },
) {
  return [
    row.promptId,
    row.engine,
    run.locationCode,
    run.languageCode,
    row.brandName,
    row.brandDomain,
    JSON.stringify(run.brandPatterns),
  ].join("|");
}

function rates(cells: Cells, rate: Rate) {
  const result = new Map<string, number>();
  for (const [key, cell] of cells) {
    const value = rate(cell);
    if (value !== null) result.set(key, value);
  }
  return result;
}

/** Cells with a rate in both periods. */
function matchedKeys(current: Cells, previous: Cells, rate: Rate) {
  const before = rates(previous, rate);
  return new Set([...rates(current, rate).keys()].filter((k) => before.has(k)));
}

function mean(values: number[]) {
  return values.length
    ? values.reduce((total, value) => total + value, 0) / values.length
    : null;
}

const round = (value: number | null) =>
  value === null ? null : Math.round(value * 10) / 10;

function metric(current: Cells, previous: Cells, rate: Rate): AiTrendMetric {
  const now = rates(current, rate);
  const before = rates(previous, rate);
  const matched = [...now.keys()].filter((key) => before.has(key));
  // Without matched cells there is no comparison, so current covers every cell.
  const currentValue = matched.length
    ? mean(matched.map((key) => now.get(key) ?? 0))
    : mean([...now.values()]);
  const previousValue = mean(matched.map((key) => before.get(key) ?? 0));
  return {
    current: round(currentValue),
    previous: round(previousValue),
    change:
      currentValue !== null && previousValue !== null
        ? round(currentValue - previousValue)
        : null,
    matchedCells: matched.length,
    currentCells: now.size,
    previousCells: before.size,
  };
}

function engineCells(cells: Cells, engine: AiEngine): Cells {
  return new Map([...cells].filter(([, cell]) => cell.engine === engine));
}

const complete = (part: number, total: number) =>
  total > 0 && part / total >= MIN_COVERAGE;

function comparison(
  current: AiTrendCoverage,
  previous: AiTrendCoverage,
  matchedCells: number,
): AiTrendComparison {
  if (!current.runs) return "no_data";
  if (!previous.runs) return "no_previous";
  if (!matchedCells) return "scope_changed";
  return complete(current.answered, current.expected) &&
    complete(previous.answered, previous.expected)
    ? "comparable"
    : "incomplete";
}

/** Run rate over the given cells, or over every cell when none match. */
function runRate(answers: Cell[], hits: Cell[], matched: Set<string>) {
  const total = (cells: Cell[]) =>
    matched.size
      ? cells.filter((cell) => matched.has(cell.key)).length
      : cells.length;
  const collected = total(answers);
  return collected ? round((total(hits) / collected) * 100) : null;
}

/**
 * Compares the latest `days` with the `days` before on neutral prompts from
 * finished runs from every trigger. Each period rate is the mean of cell
 * rates over cells collected in both periods.
 */
export async function loadAiTrend(input: AiTrendInput): Promise<AiTrend> {
  const end = Date.now();
  const split = new Date(end - input.days * DAY_MS).toISOString();
  const start = new Date(end - 2 * input.days * DAY_MS).toISOString();
  const through = new Date(end).toISOString();
  const runs = await listTrendRuns(input.projectId, start, through);
  const periods = {
    current: { cells: new Map() as Cells, coverage: emptyCoverage() },
    previous: { cells: new Map() as Cells, coverage: emptyCoverage() },
  };
  const addRun = (run: (typeof runs)[number], all: TrendRow[]) => {
    const period = run.createdAt > split ? periods.current : periods.previous;
    // Prompts that name the brand would always mention it.
    const rows = all.filter((row) => !row.branded);
    const coverage = emptyCoverage();
    addCoverage(coverage, rows);
    addCoverage(period.coverage, rows);
    const answers: Cell[] = [];
    const mentioned: Cell[] = [];
    const cited: Cell[] = [];
    for (const row of rows) {
      const key = cellKey(row, run);
      const cell = period.cells.get(key) ?? {
        key,
        engine: row.engine,
        ...emptyTally(),
      };
      addAnswer(cell, row);
      period.cells.set(key, cell);
      if (!answered(row)) continue;
      answers.push(cell);
      if (row.mentioned) mentioned.push(cell);
      if (row.cited) cited.push(cell);
    }
    return { run, coverage, answers, mentioned, cited };
  };
  // A month of daily runs can hold over 200,000 answers, too many to keep in
  // memory at once. Each run keeps only which cells it answered.
  const runRows: ReturnType<typeof addRun>[] = [];
  for (const some of chunk(runs, 10)) {
    const rowsByRun = groupByProp(
      await getTrendObservations(some.map((run) => run.id)),
      "runId",
    );
    for (const run of some) runRows.push(addRun(run, rowsByRun[run.id] ?? []));
  }
  const { current, previous } = periods;
  const mentions = metric(current.cells, previous.cells, mentionRate);
  const citations = metric(current.cells, previous.cells, citationRate);
  const status = comparison(
    current.coverage,
    previous.coverage,
    Math.max(mentions.matchedCells, citations.matchedCells),
  );
  // Rates stay visible in every state; only a fair comparison shows a change.
  const shown = (value: AiTrendMetric) => ({
    ...value,
    change: status === "comparable" ? value.change : null,
  });
  const engines = new Set(
    [...current.cells.values(), ...previous.cells.values()].map(
      (cell) => cell.engine,
    ),
  );
  // The chart uses the same matched cells as the comparison.
  const matched = {
    mention: matchedKeys(current.cells, previous.cells, mentionRate),
    citation: matchedKeys(current.cells, previous.cells, citationRate),
  };
  return {
    days: input.days,
    comparison: status,
    current: {
      start: split,
      end: through,
      coverage: current.coverage,
    },
    previous: { start, end: split, coverage: previous.coverage },
    mentions: shown(mentions),
    citations: shown(citations),
    engines: aiEngineSchema.options
      .filter((engine) => engines.has(engine))
      .map((engine) => {
        const now = engineCells(current.cells, engine);
        const before = engineCells(previous.cells, engine);
        return {
          engine,
          mentions: shown(metric(now, before, mentionRate)),
          citations: shown(metric(now, before, citationRate)),
        };
      }),
    runs: runRows.map(({ run, coverage, answers, mentioned, cited }) => ({
      runId: run.id,
      createdAt: run.createdAt,
      mentionRate: runRate(answers, mentioned, matched.mention),
      citationRate: runRate(answers, cited, matched.citation),
      coverage,
    })),
  };
}
