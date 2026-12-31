import { chunk, groupByProp, sort, sumBy, unique } from "remeda";
import {
  aiAnswerCoverage,
  summarizeAiBrands,
} from "@/shared/ai-visibility-results";
import { aiRunIsQueued } from "@/shared/ai-visibility";
import type {
  AiAnswer,
  AiObservationRow,
  AiResults,
  AiRun,
  AiSourceRow,
  AiSources,
} from "@/shared/ai-visibility";
import type {
  AiPageResultsInput,
  AiResultsInput,
  AiSourcesInput,
} from "@/types/schemas/ai-visibility";
import {
  AiVisibilityRepository as repo,
  type ObservationRow,
  type RunRow,
} from "../repositories/AiVisibilityRepository";
import type { ObservationWithPrompt } from "../repositories/AiVisibilityRepository";
import { markdownToText } from "@/shared/ai-answer-text";
import {
  AiVisibilityError,
  publicAiAnswerError,
  aiRunFailureNotice,
} from "./aiVisibilityErrors";
import { aiBrandSpans, ownedAiDomain } from "./aiVisibilityMatching";

export function aiRunView(
  run: RunRow,
  outcomes: (Pick<ObservationRow, "status" | "error"> & { count?: number })[],
): AiRun {
  const total = (status?: ObservationRow["status"]) =>
    sumBy(
      outcomes.filter((o) => !status || o.status === status),
      (o) => o.count ?? 1,
    );
  const expected = total();
  const completed = total("completed");
  const failed = total("failed");
  return {
    id: run.id,
    failureNotice: aiRunFailureNotice(
      run.status,
      expected,
      outcomes.flatMap((o) =>
        o.status === "failed"
          ? Array.from({ length: o.count ?? 1 }, () => o.error)
          : [],
      ),
    ),
    status: run.status,
    trigger: run.trigger,
    expected,
    completed,
    failed,
    pending: expected - completed - failed,
    createdAt: run.createdAt,
    completedAt: run.completedAt,
    // Live answers arrive within seconds.
    pollAfterSeconds: aiRunIsQueued(run.trigger, expected) ? 20 : 5,
  };
}

type ObservationSummary = Awaited<
  ReturnType<typeof repo.getObservationSummaries>
>["observations"][number];
type Evidence = Awaited<ReturnType<typeof repo.getEvidence>>;

function rowsFor(
  observations: (ObservationWithPrompt | ObservationSummary)[],
  evidence: Evidence,
): AiObservationRow[] {
  const sources = groupByProp(evidence.sources, "observationId");
  const matches = groupByProp(evidence.matches, "observationId");
  return observations.map((o) => ({
    id: o.id,
    runId: o.runId,
    promptId: o.promptId,
    prompt: o.prompt,
    topic: o.topic,
    branded: o.branded,
    excludeFromMetrics: o.excludeFromMetrics,
    engine: o.engine,
    status: o.status,
    answerStatus:
      o.status !== "completed"
        ? null
        : ("hasAnswer" in o ? o.hasAnswer : o.answerMarkdown)
          ? "answered"
          : "no_answer",
    collectedAt: o.collectedAt,
    error: publicAiAnswerError(o.error),
    citationCount:
      "citationCount" in o ? o.citationCount : (sources[o.id]?.length ?? 0),
    brands: (matches[o.id] ?? []).map((m) => ({
      // Runs collected before the aiBrands fallback stored "" for unnamed competitors.
      name: m.name || m.domain,
      domain: m.domain,
      own: m.own,
      mentioned: m.mentioned,
      cited: m.cited,
      firstMention: m.firstMention,
    })),
  }));
}

async function loadAiResultSet(
  rawInput: Omit<AiResultsInput, "cursor" | "limit">,
  includeExcluded: boolean,
) {
  const input = {
    ...rawInput,
    runId: rawInput.runId ?? undefined,
    topic: rawInput.topic ?? undefined,
    engines: rawInput.engines ?? undefined,
    promptId: rawInput.promptId ?? undefined,
  };
  if (input.includeHistory && !input.promptId)
    throw new AiVisibilityError(
      "PROMPT_REQUIRED",
      "Provide promptId when requesting answer history.",
    );
  const runs = input.includeHistory
    ? await repo.listRuns(input.projectId, 50)
    : [];
  const run = input.runId
    ? await repo.getRun(input.projectId, input.runId)
    : input.includeHistory
      ? (runs[0] ?? null)
      : await repo.getLatestScheduledRun(input.projectId, {
          measuredOnly: !includeExcluded,
        });
  if (input.runId && !run)
    throw new AiVisibilityError(
      "RUN_NOT_FOUND",
      "This run is not available in the selected project.",
    );
  const runIds =
    input.includeHistory && !input.runId
      ? runs.map((r) => r.id)
      : run
        ? [run.id]
        : [];
  const { observations, matches } = await repo.getObservationSummaries(
    runIds,
    input.promptId,
  );
  const scoped = observations.filter(
    (o) =>
      (includeExcluded || !o.excludeFromMetrics) &&
      (!input.topic || o.topic === input.topic) &&
      (!input.engines || input.engines.includes(o.engine)) &&
      (input.branded === "all" ||
        (input.branded === "branded" ? o.branded : !o.branded)),
  );
  const rows = rowsFor(scoped, { matches, sources: [] });
  // A gap: a competitor appears where your brand is neither named nor cited.
  const filtered = input.competitorGap
    ? rows.filter((row) => {
        const own = row.brands.find((b) => b.own);
        return (
          !!own &&
          !own.mentioned &&
          !own.cited &&
          row.brands.some((b) => !b.own && (b.mentioned || b.cited))
        );
      })
    : rows;
  const result = {
    runId: run?.id ?? null,
    run: run
      ? aiRunView(
          run,
          observations.filter((o) => o.runId === run.id),
        )
      : null,
    rows: filtered,
    totalCount: filtered.length,
    summaries: summarizeAiBrands(
      filtered.filter((row) => !row.excludeFromMetrics),
    ),
    coverage: aiAnswerCoverage(rows),
    appliedFilters: {
      topic: input.topic,
      engines: input.engines,
      competitorGap: input.competitorGap,
      branded: input.branded,
    },
    truncated: input.includeHistory && runs.length === 50,
  };
  return {
    result,
    runs,
    run,
    runIds,
  };
}

function resultPage(
  result: Awaited<ReturnType<typeof loadAiResultSet>>["result"],
  input: AiResultsInput,
): AiResults {
  const offset = Number(input.cursor ?? 0);
  return {
    ...result,
    rows: result.rows.slice(offset, offset + input.limit),
    nextCursor:
      offset + input.limit < result.totalCount
        ? String(offset + input.limit)
        : null,
  };
}

export async function loadAiResults(input: AiResultsInput): Promise<AiResults> {
  const { result } = await loadAiResultSet(input, !!input.promptId);
  return resultPage(result, input);
}

/**
 * App reads: up to limit rows of the bounded set in one call, with history
 * metadata. The MCP results contract remains paged.
 */
export async function loadAiPageResults(input: AiPageResultsInput) {
  const { result, runs } = await loadAiResultSet(input, true);
  return {
    ...result,
    rows: result.rows.slice(0, input.limit),
    historyRuns: input.includeHistory
      ? runs.map(({ id, createdAt, trigger }) => ({ id, createdAt, trigger }))
      : [],
  };
}

const ANSWER_LIMIT = 24_000;

export async function loadAiAnswer(
  input: { projectId: string; observationId: string },
  { full = false } = {},
): Promise<AiAnswer> {
  const observation = await repo.getObservation(input.observationId);
  const run = observation
    ? await repo.getRun(input.projectId, observation.runId)
    : null;
  if (!observation || !run)
    throw new AiVisibilityError(
      "ANSWER_NOT_FOUND",
      "This answer is not available in the selected project.",
    );
  return answerView(
    observation,
    run,
    await repo.getEvidence([observation.id]),
    full,
  );
}

/**
 * Every answer of one run in full, some at a time: a large run's answers and
 * citations together don't fit in a Worker's memory.
 */
export async function loadAiFullAnswers(input: AiResultsInput) {
  const { result, run } = await loadAiResultSet(input, true);
  async function* answers() {
    if (!run) return;
    for (const rows of chunk(result.rows, 80)) {
      const ids = rows.map((row) => row.id);
      const [observations, evidence] = await Promise.all([
        repo.getObservationsById(ids),
        repo.getEvidence(ids),
      ]);
      const sources = groupByProp(evidence.sources, "observationId");
      const matches = groupByProp(evidence.matches, "observationId");
      yield observations.map((observation) =>
        answerView(
          observation,
          run,
          {
            sources: sources[observation.id] ?? [],
            matches: matches[observation.id] ?? [],
          },
          true,
        ),
      );
    }
  }
  return { result, answers: answers() };
}

function answerView(
  observation: ObservationWithPrompt,
  run: RunRow,
  evidence: Evidence,
  full: boolean,
): AiAnswer {
  const row = rowsFor([observation], evidence)[0];
  const markdown = observation.answerMarkdown;
  const answerText = markdown ? markdownToText(markdown) : null;
  const limit = full ? Infinity : ANSWER_LIMIT;
  // Positions are worked out from the text returned here. The stored one came
  // from the text as it was read when the answer was collected.
  const mentions = answerText
    ? row.brands
        .filter((b) => b.mentioned)
        .map((b) => ({
          domain: b.domain,
          spans: aiBrandSpans(answerText, {
            ...b,
            brandPatterns: b.own ? (run.brandPatterns ?? undefined) : undefined,
          }),
        }))
    : [];
  const starts = new Map(mentions.map((m) => [m.domain, m.spans[0]?.start]));
  return {
    observation: {
      ...row,
      brands: row.brands.map((b) => ({
        ...b,
        firstMention: starts.get(b.domain) ?? b.firstMention,
      })),
    },
    answerText: answerText?.slice(0, limit) ?? null,
    answerMarkdown: markdown?.slice(0, limit) ?? null,
    sources: evidence.sources.map(({ url, domain, title, position }) => ({
      url,
      domain,
      title,
      position,
    })),
    mentions: mentions.map(({ domain, spans }) => ({
      domain,
      spans: spans.filter((span) => span.end <= limit),
    })),
    requestedLocationCode: run.locationCode,
    requestedLanguageCode: run.languageCode,
    truncated: (markdown?.length ?? 0) > limit,
  };
}

export async function loadAiSources(input: AiSourcesInput): Promise<AiSources> {
  // Pagination belongs to the source aggregation, never the underlying answers.
  const { result: first, runIds } = await loadAiResultSet(input, false);
  const sources = await repo.getRunSources(runIds, input.promptId ?? undefined);
  // A large run cites tens of thousands of pages, so only the page of results
  // returned below gets its prompts and engines counted.
  const groups = new Map<
    string,
    Pick<AiSourceRow, "key" | "url" | "domain" | "title" | "ownership"> & {
      answers: (typeof first.rows)[number][];
    }
  >();
  const observed = new Map(first.rows.map((r) => [r.id, r]));
  for (const source of sources) {
    const answer = observed.get(source.observationId);
    if (answer?.answerStatus !== "answered") continue;
    const own = answer.brands.find((b) => b.own);
    const ownership =
      own && ownedAiDomain(source.domain, own.domain)
        ? "own"
        : answer.brands.some(
              (b) => !b.own && ownedAiDomain(source.domain, b.domain),
            )
          ? "competitor"
          : "other";
    if (input.ownership !== "all" && input.ownership !== ownership) continue;
    const key = input.groupBy === "domain" ? source.domain : source.url;
    const group = groups.get(key);
    if (group) {
      // Citations arrive answer by answer, so a repeat is always the last one.
      if (group.answers.at(-1) !== answer) group.answers.push(answer);
    } else
      groups.set(key, {
        key,
        url: input.groupBy === "url" ? source.url : null,
        domain: source.domain,
        title: input.groupBy === "url" ? source.title : null,
        ownership,
        answers: [answer],
      });
  }
  const sorted = sort(
    [...groups.values()],
    (a, b) => b.answers.length - a.answers.length || a.key.localeCompare(b.key),
  );
  const offset = Number(input.cursor ?? 0);
  return {
    runId: first.runId,
    rows: sorted
      .slice(offset, offset + input.limit)
      .map(({ answers, ...group }) => {
        const promptIds = unique(answers.map((a) => a.promptId));
        return {
          ...group,
          answerCount: answers.length,
          promptCount: promptIds.length,
          promptIds,
          engines: unique(answers.map((a) => a.engine)).map((engine) => ({
            engine,
            answerCount: answers.filter((a) => a.engine === engine).length,
          })),
          observationIds: answers.slice(0, 20).map((a) => a.id),
          truncated: answers.length > 20,
        };
      }),
    totalCount: sorted.length,
    nextCursor:
      offset + input.limit < sorted.length
        ? String(offset + input.limit)
        : null,
    coverage: first.coverage,
    appliedFilters: { ...first.appliedFilters, ownership: input.ownership },
    groupBy: input.groupBy,
    truncated: first.truncated,
  };
}
