/* eslint-disable max-lines -- every way to read a run's answers, on one set of seeded runs */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import type { RunRow } from "../repositories/AiVisibilityRepository";
import { aiPageResultsSchema } from "@/types/schemas/ai-visibility";
import {
  loadAiAnswer,
  loadAiPageResults,
  loadAiResults,
  loadAiSources,
} from "./aiVisibilityResults";
import { configuration } from "./aiVisibilityTestFixtures";
import { exportAiData } from "./aiVisibilityExport";
import { shareOfVoice } from "@/shared/ai-visibility-results";
import { loadAiTrend, loadAiTrendBreakdown } from "./aiVisibilityTrend";
import { getTrendObservations } from "../repositories/aiVisibilityTrendRepository";

const { testDb } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } = await import("../aiVisibilityTestDb");
  return { testDb: await createAiVisibilityTestDb() };
});
const r2Put = vi.hoisted(() => vi.fn<(key: string, body: string) => void>());
const r2Parts = vi.hoisted((): Blob[] => []);
vi.mock("cloudflare:workers", () => ({
  env: {
    DATABASE_PROVIDER: "d1",
    R2: {
      put: r2Put,
      createMultipartUpload: async () => ({
        uploadPart: async (partNumber: number, part: Blob) => {
          r2Parts.push(part);
          return { partNumber };
        },
        complete: async () => {},
      }),
    },
  },
}));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));

const projectId = "project";
const own = { name: "OpenSEO", domain: "openseo.so", own: true };
const rival = { name: "Ahrefs", domain: "ahrefs.com", own: false };
type Answer = {
  branded?: boolean;
  excludeFromMetrics?: boolean;
  markdown?: string | null;
  /** The stored error of a failed answer. */
  failed?: string;
  mentioned?: string[];
  cited?: string[];
  sources?: string[];
};

/** One run of the given answers, each on its own prompt. */
async function seedRun(
  trigger: RunRow["trigger"],
  answers: Answer[],
  createdAt = "2026-09-05T12:00:00.000Z",
  completedAt = createdAt,
) {
  const config =
    (await repo.getConfiguration(projectId)) ??
    configuration({ engines: ["chatgpt"], prompts: [] });
  const prompts = answers.map((_, index) => ({
    id: `prompt-${index}`,
    trackerId: config.tracker.id,
    topic: "General",
    text: `Question ${index}?`,
    paused: false,
    excludeFromMetrics: false,
    archived: false,
    createdAt,
  }));
  await repo.saveConfiguration({ ...config, prompts });
  const runId = `${trigger}-${createdAt}`;
  await repo.createRun(
    {
      id: runId,
      trackerId: config.tracker.id,
      projectId,
      trigger,
      status: "completed",
      locationCode: 2840,
      languageCode: "en",
      createdAt,
      completedAt,
    },
    prompts.map((prompt, index) => ({
      id: `${runId}:${prompt.id}`,
      runId,
      promptId: prompt.id,
      engine: "chatgpt",
      branded: answers[index].branded ?? false,
      excludeFromMetrics: answers[index].excludeFromMetrics,
    })),
  );
  for (const [index, answer] of answers.entries()) {
    const id = `${runId}:prompt-${index}`;
    await repo.persistAnswer({
      observationId: id,
      values: answer.failed
        ? { status: "failed", error: answer.failed }
        : { status: "completed", answerMarkdown: answer.markdown ?? null },
      sources: (answer.sources ?? []).map((url, position) => ({
        id: crypto.randomUUID(),
        observationId: id,
        url,
        domain: new URL(url).hostname,
        title: null,
        position: position + 1,
      })),
      matches: answer.failed
        ? []
        : [own, rival].map((brand) => {
            const mentioned = !!answer.mentioned?.includes(brand.name);
            return {
              id: crypto.randomUUID(),
              observationId: id,
              ...brand,
              mentioned,
              cited: !!answer.cited?.includes(brand.name),
              firstMention: mentioned
                ? (answer.markdown?.indexOf(brand.name) ?? null)
                : null,
            };
          }),
    });
  }
  return runId;
}

const query = { projectId, branded: "all" as const, limit: 25 };

beforeEach(() => testDb.seedProject());

describe("AI visibility results", () => {
  it("keeps excluded answers readable without changing rankings, coverage or cited pages", async () => {
    const input = { ...query, includeHistory: false, competitorGap: false };
    const excluded = {
      markdown: "Ahrefs",
      mentioned: ["Ahrefs"],
      sources: ["https://ahrefs.com/blog"],
      excludeFromMetrics: true,
    };
    const now = new Date().toISOString();
    const answer = { markdown: "OpenSEO", mentioned: ["OpenSEO"] };
    const earlier = new Date(Date.now() - 60000).toISOString();
    const runId = await seedRun("baseline", [answer, excluded], earlier);
    const page = await loadAiPageResults(input);
    expect(shareOfVoice(page.rows, { engines: ["chatgpt"] })).toMatchObject({
      share: 100,
    });
    expect((await loadAiResults(input)).coverage.expected).toBe(1);
    const history = await loadAiResults({
      ...input,
      promptId: "prompt-1",
      includeHistory: true,
    });
    expect(history.rows).toMatchObject([
      { excludeFromMetrics: true, citationCount: 1 },
    ]);
    expect(history.summaries).toEqual([]);
    expect(
      (await loadAiSources({ ...input, groupBy: "url", ownership: "all" }))
        .rows,
    ).toEqual([]);
    await seedRun("scheduled", [excluded], now);
    expect((await loadAiResults(input)).runId).toBe(runId);
    const trend = await loadAiTrend({ projectId, days: 7 });
    expect(trend.runs).toMatchObject([
      { runId, mentionRate: 100, coverage: { expected: 1 } },
    ]);
  });

  it("rates brands over answered collections only; empty and failed ones are coverage", async () => {
    await seedRun("baseline", [
      { markdown: "OpenSEO and Ahrefs", mentioned: ["OpenSEO", "Ahrefs"] },
      { markdown: "Ahrefs", mentioned: ["Ahrefs"], cited: ["OpenSEO"] },
      { markdown: null },
      { failed: "UPSTREAM_UNAVAILABLE" },
    ]);

    const results = await loadAiResults({
      ...query,
      includeHistory: false,
      competitorGap: false,
    });

    expect(results.coverage).toEqual({
      expected: 4,
      completed: 2,
      noAnswer: 1,
      failed: 1,
      pending: 0,
    });
    expect(results.summaries).toMatchObject([
      {
        domain: "openseo.so",
        answers: 2,
        mentions: 1,
        citations: 1,
        positionTotal: 1,
        positionCount: 1,
      },
      // Second in the first answer, first in the second: average 1.5.
      { domain: "ahrefs.com", answers: 2, mentions: 2, positionTotal: 3 },
    ]);
  });

  it("never shows the raw text stored by an older answer", async () => {
    await seedRun("baseline", [
      { failed: "Internal SE Server Error." },
      { failed: "DataForSEO returned an answer we could not read." },
      {
        failed:
          "Our data provider hasn't returned this answer yet. You'll only be charged credits if we get it, and the answer will appear here.",
      },
    ]);

    const results = await loadAiResults({
      ...query,
      includeHistory: false,
      competitorGap: false,
    });

    expect(results.rows.map((row) => row.error)).toEqual([
      "UPSTREAM_UNAVAILABLE",
      "INTERNAL_ERROR",
      "Our data provider hasn't returned this answer yet. We'll show it here if it arrives.",
    ]);
  });

  it("reads the latest scheduled run by default, not a newer manual check", async () => {
    const baseline = await seedRun("baseline", [{ markdown: "x" }]);
    await seedRun("manual", [{ markdown: "y" }], "2026-09-06T12:00:00.000Z");
    const results = await loadAiResults({
      ...query,
      includeHistory: false,
      competitorGap: false,
    });
    expect(results.runId).toBe(baseline);
  });

  it("matches the open answer and its citations across more than 100 observations", async () => {
    const runId = await seedRun("baseline", [
      {
        markdown: "OpenSEO",
        sources: ["https://openseo.so/", "https://example.com/"],
        mentioned: ["OpenSEO"],
      },
      { markdown: null },
      ...Array.from({ length: 99 }, () => ({ markdown: "x" })),
    ]);
    // Parsed as the server function parses it, so a default page size shows.
    const input = aiPageResultsSchema.parse({
      projectId: crypto.randomUUID(),
      branded: "all",
    });
    const results = await loadAiPageResults({ ...input, projectId });
    expect(results.rows).toHaveLength(101);
    const answer = await loadAiAnswer({
      projectId,
      observationId: `${runId}:prompt-0`,
    });
    expect(
      results.rows.find((row) => row.id === answer.observation.id),
    ).toEqual(answer.observation);
    expect(answer.observation.citationCount).toBe(2);
    expect(
      results.rows.find((row) => row.promptId === "prompt-1"),
    ).toMatchObject({
      answerStatus: "no_answer",
      citationCount: 0,
    });
  });

  it("finds competitor gaps: a competitor appears where the brand is neither named nor cited", async () => {
    await seedRun("baseline", [
      { markdown: "Ahrefs", mentioned: ["Ahrefs"] },
      { markdown: "Ahrefs, OpenSEO", mentioned: ["Ahrefs", "OpenSEO"] },
      { markdown: "Something else" },
    ]);
    const results = await loadAiResults({
      ...query,
      includeHistory: false,
      competitorGap: true,
    });
    expect(results.rows.map((row) => row.prompt)).toEqual(["Question 0?"]);
  });

  it("groups cited pages by owner across answers", async () => {
    await seedRun("baseline", [
      {
        markdown: "a",
        sources: ["https://openseo.so/pricing", "https://ahrefs.com/blog"],
      },
      { markdown: "b", sources: ["https://openseo.so/pricing"] },
      { markdown: null, sources: ["https://example.com/ignored"] },
    ]);
    const sources = await loadAiSources({
      ...query,
      includeHistory: false,
      competitorGap: false,
      groupBy: "url",
      ownership: "all",
    });
    expect(sources.rows).toMatchObject([
      {
        url: "https://openseo.so/pricing",
        ownership: "own",
        answerCount: 2,
        promptIds: ["prompt-0", "prompt-1"],
      },
      { url: "https://ahrefs.com/blog", ownership: "competitor" },
    ]);
  });

  it("works out where each mentioned brand appears in the open answer", async () => {
    const runId = await seedRun("baseline", [
      { markdown: "Use **OpenSEO**.", mentioned: ["OpenSEO"] },
    ]);
    const answer = await loadAiAnswer({
      projectId,
      observationId: `${runId}:prompt-0`,
    });
    expect(answer.answerText).toBe("Use OpenSEO.");
    expect(answer.mentions).toEqual([
      { domain: "openseo.so", spans: [{ start: 4, end: 11 }] },
    ]);
    // Seeded as 6, its place in the markdown.
    expect(answer.observation.brands).toContainEqual(
      expect.objectContaining({ domain: "openseo.so", firstMention: 4 }),
    );
  });
});

describe("AI visibility trend reads", () => {
  it("reads each answer's own-brand result and whether it was answered", async () => {
    const runId = await seedRun("baseline", [
      { markdown: "OpenSEO", mentioned: ["OpenSEO"], cited: ["Ahrefs"] },
      { markdown: null },
    ]);
    expect(await getTrendObservations([runId])).toMatchObject([
      { promptId: "prompt-0", hasAnswer: 1, mentioned: true, cited: false },
      { promptId: "prompt-1", hasAnswer: 0, mentioned: false, cited: false },
    ]);
  });
});

describe("AI visibility export", () => {
  it("ranks brands and distinct citing answers across the selected period", async () => {
    const url = "https://example.org/guide";
    const answer = {
      markdown: "Ahrefs",
      mentioned: ["Ahrefs"],
      sources: [url],
    };
    await seedRun("baseline", [answer], "2026-09-01T12:00:00.000Z");
    await seedRun("scheduled", [answer], "2026-09-03T12:00:00.000Z");
    await seedRun("manual", [
      { ...answer, mentioned: ["Ahrefs", "OpenSEO"], sources: [url, url] },
      { ...answer, branded: true },
      { ...answer, excludeFromMetrics: true },
      { ...answer, markdown: null },
    ]);
    // Started before the chart loaded, but finished after it.
    await seedRun(
      "manual",
      [answer],
      "2026-09-08T11:59:00.000Z",
      "2026-09-08T12:01:00.000Z",
    );

    const input = {
      projectId,
      days: 7,
      end: "2026-09-08T12:00:00.000Z",
    } as const;
    const report = await loadAiTrendBreakdown(input);
    expect(report.brands).toMatchObject([
      { domain: "ahrefs.com", mentions: 2, answers: 2, share: 200 / 3 },
      { domain: "openseo.so", mentions: 1, answers: 2, share: 100 / 3 },
    ]);
    expect(report.pages).toEqual([{ url, answers: 3, prompts: 2 }]);
    expect(
      await loadAiTrendBreakdown({ ...input, projectId: "other" }),
    ).toEqual({
      brands: [],
      pages: [],
    });
  });

  it("returns an absolute download link, so it opens outside the app", async () => {
    await seedRun("baseline", [
      { markdown: "OpenSEO", mentioned: ["OpenSEO"] },
    ]);
    const { url } = await exportAiData(
      {
        ...query,
        includeHistory: false,
        competitorGap: false,
        format: "csv",
      },
      "https://app.openseo.so",
    );
    expect(url).toMatch(
      /^https:\/\/app\.openseo\.so\/api\/ai-visibility\/download\?projectId=project&exportId=/,
    );
  });

  it("writes each answer with its own mentions and citations", async () => {
    await seedRun("baseline", [
      {
        markdown: "OpenSEO",
        mentioned: ["OpenSEO"],
        sources: ["https://openseo.so/pricing"],
      },
      {
        markdown: "Ahrefs",
        mentioned: ["Ahrefs"],
        sources: ["https://ahrefs.com/blog"],
        excludeFromMetrics: true,
      },
    ]);
    await exportAiData(
      { ...query, includeHistory: false, competitorGap: false, format: "csv" },
      "https://app.openseo.so",
    );
    const csv = r2Put.mock.calls[0]?.[1];
    expect(csv?.split("\r\n").slice(1)).toEqual([
      expect.stringContaining(
        '"Question 0?","chatgpt","completed","","OpenSEO","https://openseo.so/pricing","OpenSEO"',
      ),
      expect.stringContaining(
        '"Question 1?","chatgpt","completed","","Ahrefs","https://ahrefs.com/blog","Ahrefs","true"',
      ),
    ]);
  });

  it("uploads a large JSON export in equal parts that join into every answer", async () => {
    await seedRun(
      "baseline",
      Array.from({ length: 90 }, () => ({ markdown: "é".repeat(30_000) })),
    );
    await exportAiData(
      { ...query, includeHistory: false, competitorGap: false, format: "json" },
      "https://app.openseo.so",
    );
    expect(r2Put).not.toHaveBeenCalled();
    expect(r2Parts.map((part) => part.size)).toEqual([
      8 * 1024 * 1024,
      expect.any(Number),
    ]);
    const body: unknown = JSON.parse(await new Blob(r2Parts).text());
    expect(body).toMatchObject({
      coverage: { completed: 90 },
      answers: Array.from({ length: 90 }, () => ({
        observation: { status: "completed" },
      })),
    });
  });
});
