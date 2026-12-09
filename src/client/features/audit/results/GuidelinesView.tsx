import { sort } from "remeda";
import { useMemo, useState } from "react";
import {
  ListChecksIcon,
  MagnifyingGlassIcon,
  MagnifyingGlassMinusIcon,
} from "@phosphor-icons/react";
import { Btn, SectionMessage, Seg, Switch } from "@/client/components/optic";
import { Note } from "@/client/features/settings/optic/layout";
import {
  RULES_BY_ID,
  type Engine,
  type Verdict,
} from "@/shared/guidelines/catalog";
import {
  ENGINE_LABEL,
  EngineSummary,
  tallyVerdicts,
  useEngineVerdicts,
} from "./GuidelineEngines";
import {
  GuidelineEvaluationItem,
  VERDICT_STYLE,
  type GuidelineEvaluationRow,
  type GuidelineResultRow,
} from "./GuidelineEvaluationItem";
import { GuidelineRuleGroups } from "./GuidelineRuleGroups";
import {
  VERDICT_ORDER,
  groupByRule,
  isDecisionOnly,
  judgeLabel,
} from "./guideline-view-model";

type ViewMode = "pages" | "rules";

const VIEW_MODES: { value: ViewMode; label: string }[] = [
  { value: "pages", label: "By page" },
  { value: "rules", label: "By rule" },
];

export function GuidelinesView({
  evaluations: allEvaluations,
  results: allResults,
  engines: auditEngines,
}: {
  evaluations: GuidelineEvaluationRow[];
  results: GuidelineResultRow[];
  engines: Engine[];
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [mode, setMode] = useState<ViewMode>("pages");
  const [verdicts, setVerdicts] = useState<ReadonlySet<Verdict>>(new Set());
  const [ymylOnly, setYmylOnly] = useState(false);
  const [query, setQuery] = useState("");
  const engineVerdicts = useEngineVerdicts(
    allEvaluations,
    allResults,
    auditEngines,
  );
  const [chosenEngine, setEngine] = useState<Engine | null>(null);
  const engine =
    chosenEngine ??
    (engineVerdicts.judged.includes("google") ? "google" : "bing");

  // The view is one engine's: its verdicts, and its rules' findings. Rows not
  // judged for it are left out rather than shown with another engine's verdict.
  const { evaluations, results } = useMemo(
    () => ({
      evaluations: allEvaluations.flatMap((evaluation) => {
        const verdict = engineVerdicts.verdicts.get(evaluation.id)?.[engine];
        return verdict ? [{ ...evaluation, verdict }] : [];
      }),
      results: allResults.filter((result) =>
        RULES_BY_ID.get(result.ruleId)?.engines.includes(engine),
      ),
    }),
    [allEvaluations, allResults, engineVerdicts, engine],
  );
  const otherVerdicts = (evaluationId: string) =>
    engineVerdicts.judged
      .filter((other) => other !== engine)
      .flatMap((other) => {
        const verdict = engineVerdicts.verdicts.get(evaluationId)?.[other];
        return verdict ? [{ label: ENGINE_LABEL[other], verdict }] : [];
      });

  const { findingsByEvaluation, unansweredByEvaluation } = useMemo(() => {
    const findings = new Map<string, GuidelineResultRow[]>();
    const unanswered = new Map<string, GuidelineResultRow[]>();
    for (const result of results) {
      // `unknown` is the absence of an answer, not a finding: it is shown as
      // coverage under the page, never in the list of things to fix.
      const map = result.status === "unknown" ? unanswered : findings;
      const bucket = map.get(result.evaluationId);
      if (bucket) bucket.push(result);
      else map.set(result.evaluationId, [result]);
    }
    return {
      findingsByEvaluation: findings,
      unansweredByEvaluation: unanswered,
    };
  }, [results]);

  // The whole-site row is not a page: it is pinned on top and kept out of the
  // per-page tallies and filters.
  const site = evaluations.find((evaluation) => evaluation.pageType === "site");
  const pages = useMemo(
    () =>
      sort(
        evaluations.filter((evaluation) => evaluation.pageType !== "site"),
        (a, b) =>
          VERDICT_ORDER.indexOf(a.verdict) - VERDICT_ORDER.indexOf(b.verdict) ||
          a.pageUrl.localeCompare(b.pageUrl),
      ),
    [evaluations],
  );

  const counts = useMemo(
    () => tallyVerdicts(pages.map((page) => page.verdict)),
    [pages],
  );

  const visiblePages = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return pages.filter(
      (page) =>
        (verdicts.size === 0 || verdicts.has(page.verdict)) &&
        (!ymylOnly || page.ymyl) &&
        (!needle || page.pageUrl.toLowerCase().includes(needle)),
    );
  }, [pages, verdicts, ymylOnly, query]);

  const ruleGroups = useMemo(() => {
    const shown = new Set(visiblePages.map((page) => page.id));
    return groupByRule(
      visiblePages,
      results.filter((result) => shown.has(result.evaluationId)),
    );
  }, [visiblePages, results]);

  if (evaluations.length === 0) {
    return (
      <SectionMessage
        icon={ListChecksIcon}
        title="No content-guideline evaluation yet"
      >
        Start an audit with &ldquo;Evaluate content against Google&rsquo;s
        guidelines&rdquo; turned on (Bing&rsquo;s can be added there), or judge
        the pages with your own model over MCP
        (get_guidelines_evaluation_batch).
      </SectionMessage>
    );
  }

  const judges = [...new Set(pages.map((page) => judgeLabel(page.judge)))];
  const decisionOnly =
    pages.length > 0 &&
    pages.every(
      (page) => isDecisionOnly(page.judge) || page.judge === "deterministic",
    ) &&
    pages.some((page) => isDecisionOnly(page.judge));

  const toggleVerdict = (verdict: Verdict) =>
    setVerdicts((current) => {
      const next = new Set(current);
      if (next.has(verdict)) next.delete(verdict);
      else next.add(verdict);
      return next;
    });

  const item = (evaluation: GuidelineEvaluationRow) => (
    <GuidelineEvaluationItem
      key={evaluation.id}
      evaluation={evaluation}
      findings={findingsByEvaluation.get(evaluation.id) ?? []}
      unanswered={unansweredByEvaluation.get(evaluation.id) ?? []}
      isOpen={expanded === evaluation.id}
      onToggle={() =>
        setExpanded(expanded === evaluation.id ? null : evaluation.id)
      }
      otherVerdicts={otherVerdicts(evaluation.id)}
    />
  );

  return (
    <>
      <section className="fk-gl-sum">
        {engineVerdicts.judged.length > 1 && (
          <EngineSummary
            engine={engine}
            onChange={(next) => {
              setEngine(next);
              setVerdicts(new Set());
            }}
            tallies={engineVerdicts.judged.map((judged) => ({
              engine: judged,
              counts: tallyVerdicts(
                allEvaluations
                  .filter((evaluation) => evaluation.pageType !== "site")
                  .map(
                    (evaluation) =>
                      engineVerdicts.verdicts.get(evaluation.id)?.[judged],
                  ),
              ),
            }))}
          />
        )}
        <p>
          <b className="o-tnum">{pages.length}</b> page
          {pages.length === 1 ? "" : "s"} judged
          {judges.length > 0 && (
            <span className="fk-gl-muted"> · by {judges.join(", ")}</span>
          )}
        </p>

        {pages.length > 0 && (
          <div className="fk-gl-bar" aria-hidden>
            {VERDICT_ORDER.map((verdict) =>
              counts[verdict] > 0 ? (
                <span
                  key={verdict}
                  data-tone={VERDICT_STYLE[verdict].tone}
                  style={{
                    width: `${(counts[verdict] / pages.length) * 100}%`,
                  }}
                />
              ) : null,
            )}
          </div>
        )}

        <div className="fk-gl-filters">
          {VERDICT_ORDER.filter((verdict) => counts[verdict] > 0).map(
            (verdict) => {
              const active = verdicts.has(verdict);
              return (
                <button
                  key={verdict}
                  type="button"
                  className="fk-gl-verdict"
                  data-tone={VERDICT_STYLE[verdict].tone}
                  data-dim={verdicts.size > 0 && !active ? "" : undefined}
                  onClick={() => toggleVerdict(verdict)}
                  aria-pressed={active}
                >
                  {VERDICT_STYLE[verdict].label}
                  <b className="o-tnum">{counts[verdict]}</b>
                </button>
              );
            },
          )}
          {verdicts.size > 0 && (
            <Btn
              variant="quiet"
              size="sm"
              onClick={() => setVerdicts(new Set())}
            >
              Clear
            </Btn>
          )}
        </div>

        {decisionOnly && (
          <Note tone="warn">
            Only the decision model judged these pages. It can flag problems but
            cannot quote the page, so none of its findings can block a page:
            treat them as leads. For confirmed verdicts, configure a language
            model for the audit, or judge the pages with your own model over
            MCP.
          </Note>
        )}
      </section>

      {site && (
        <>
          <h3 className="fk-gl-sec-h">Site-wide patterns</h3>
          <ul className="fk-gl-list">{item(site)}</ul>
        </>
      )}

      <div className="fk-gl-tools">
        <Seg
          size="sm"
          label="Group findings"
          options={VIEW_MODES}
          value={mode}
          onChange={setMode}
        />
        <div className="fk-filter">
          <MagnifyingGlassIcon aria-hidden />
          <input
            type="search"
            className="o-input"
            placeholder="Filter by URL"
            aria-label="Filter by URL"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <label className="fk-gl-switch">
          <Switch checked={ymylOnly} onCheckedChange={setYmylOnly} />
          <span>YMYL only</span>
        </label>
        <span className="fk-gl-count">
          {visiblePages.length} of {pages.length}
        </span>
      </div>

      {mode === "pages" ? (
        visiblePages.length > 0 ? (
          <ul className="fk-gl-list">{visiblePages.map(item)}</ul>
        ) : (
          <SectionMessage
            icon={MagnifyingGlassMinusIcon}
            title="No page matches these filters"
            compact
            divider
          />
        )
      ) : (
        <GuidelineRuleGroups
          groups={ruleGroups}
          pageCount={visiblePages.length}
        />
      )}
    </>
  );
}
