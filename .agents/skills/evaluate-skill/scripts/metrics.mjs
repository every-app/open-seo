#!/usr/bin/env node
// Timings, calls, errors, tokens and mechanical report checks for each run in
// one or more run.mjs output folders. Writes <out>/metrics.json and prints one
// JSON line per run. Usage: node metrics.mjs <out>...
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Calls that set up or deliver the report rather than research it.
const REPORT_CALLS = new Set([
  "get_report_format",
  "list_reports",
  "get_report",
  "list_report_templates",
  "save_report",
  "update_project_context",
]);

const VAGUE_VERBS =
  /^(improve|optimi[sz]e|show|explain|compare|consider|review|enhance|strengthen|focus|leverage|ensure|monitor|explore|boost|build out|work on|address)\b/i;

const lines = async (file) => {
  try {
    return (await readFile(file, "utf8"))
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  } catch {
    return [];
  }
};

// Codex runs the calls of one model turn back to back, milliseconds apart; a
// longer pause before a call is the model thinking, i.e. a new turn.
const TURN_GAP_MS = 1000;

const median = (xs) => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function errorCode(entry) {
  if (entry.blocked) return "BLOCKED";
  const r = entry.response;
  if (r?.error) return `RPC_${r.error.code}`;
  const result = r?.result;
  const sc = result?.structuredContent;
  if (result?.isError) {
    const text = result.content?.map((c) => c.text).join(" ") ?? "";
    if (/input validation/i.test(text)) return "INPUT_VALIDATION";
    const code = /\b([A-Z][A-Z_]{3,})\b/.exec(text);
    return code ? code[1] : "TOOL_ERROR";
  }
  if (sc?.ok === false) return String(sc.reason ?? "NOT_OK");
  if (sc?.status === "error") return String(sc.error?.code ?? "ERROR");
  return null;
}

// Length of the union of [start, end] intervals.
function unionMs(intervals) {
  let total = 0;
  let curStart = null;
  let curEnd = null;
  for (const [s, e] of [...intervals].sort((a, b) => a[0] - b[0])) {
    if (curEnd === null || s > curEnd) {
      if (curEnd !== null) total += curEnd - curStart;
      curStart = s;
      curEnd = e;
    } else curEnd = Math.max(curEnd, e);
  }
  if (curEnd !== null) total += curEnd - curStart;
  return total;
}

function callMetrics(entries) {
  const calls = entries.map((e) => ({
    tool: e.input.params.name,
    start: Date.parse(e.startedAt),
    end: Date.parse(e.at),
    error: errorCode(e),
  }));
  calls.sort((a, b) => a.start - b.start);
  const save = calls.find((c) => c.tool === "save_report" && !c.error);
  // Everything up to the first successful save: later calls (sharing, the
  // research-log write) are not part of getting the report out.
  const run = save ? calls.filter((c) => c.start <= save.start) : calls;
  if (run.length === 0) return { toolCalls: 0 };
  const first = run[0].start;
  const last = save ? save.end : Math.max(...run.map((c) => c.end));
  const overlapping = run.filter((c) =>
    run.some((o) => o !== c && o.start < c.end && c.start < o.end),
  ).length;
  const inTools = unionMs(run.map((c) => [c.start, c.end]));
  const gaps = [];
  let busyUntil = run[0].end;
  for (const c of run.slice(1)) {
    if (c.start - busyUntil > TURN_GAP_MS) gaps.push(c.start - busyUntil);
    busyUntil = Math.max(busyUntil, c.end);
  }
  const turns = gaps.length + 1;
  const research = run.filter((c) => !REPORT_CALLS.has(c.tool));
  const lastResearch = research.length
    ? Math.max(...research.map((c) => c.end))
    : null;
  const errors = {};
  for (const c of run) if (c.error) errors[c.error] = (errors[c.error] ?? 0) + 1;
  const count = (tool) => run.filter((c) => c.tool === tool).length;
  // Calls before the first research call that is not project setup.
  const openingTools = new Set([
    "whoami",
    "list_projects",
    "get_project_context",
    "list_reports",
    "list_search_console_sites",
    "get_report_format",
  ]);
  const firstResearch = run.findIndex((c) => !openingTools.has(c.tool));
  return {
    saved: Boolean(save),
    wallMin: (last - first) / 60000,
    toolCalls: run.length,
    failedCalls: Object.values(errors).reduce((a, b) => a + b, 0),
    errors,
    overlapShare: overlapping / run.length,
    inToolsMin: inTools / 60000,
    betweenCallsMin: (last - first - inTools) / 60000,
    turns,
    callsPerTurn: run.length / turns,
    medianGapSec: median(gaps) === null ? null : median(gaps) / 1000,
    lastResearchToSaveMin:
      save && lastResearch !== null ? (save.end - lastResearch) / 60000 : null,
    openingCalls: firstResearch === -1 ? run.length : firstResearch,
    serpCalls: count("get_serp_results"),
    calledGetReportFormat: count("get_report_format") > 0,
    calledListReports: count("list_reports"),
    calledWhoami: count("whoami"),
  };
}

// What the agent did outside OpenSEO: its own shell commands and web searches
// fill most of the time between MCP calls.
function agentActions(events) {
  const done = events.filter((e) => e.type === "item.completed");
  return {
    shellCommands: done.filter((e) => e.item?.type === "command_execution")
      .length,
    webSearches: done.filter((e) => e.item?.type === "web_search").length,
  };
}

function tokenMetrics(events) {
  const usage = { input: 0, cachedInput: 0, output: 0, reasoningOutput: 0 };
  for (const e of events) {
    if (e.type !== "turn.completed" || !e.usage) continue;
    usage.input += e.usage.input_tokens ?? 0;
    usage.cachedInput += e.usage.cached_input_tokens ?? 0;
    usage.output += e.usage.output_tokens ?? 0;
    usage.reasoningOutput += e.usage.reasoning_output_tokens ?? 0;
  }
  return usage;
}

const text = (html) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

const hasClass = (html, name) =>
  new RegExp(`class\\s*=\\s*["'][^"']*\\b${name}\\b`, "i").test(html);

function reportChecks(html) {
  if (!html) return null;
  const plan = /<ol[^>]*class\s*=\s*["'][^"']*\bplan\b[^>]*>([\s\S]*?)<\/ol>/i.exec(
    html,
  );
  const planLines = plan
    ? [...plan[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => {
        const label = /<(a|b)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(m[1]);
        return text(label ? label[2] : m[1]);
      })
    : [];
  const doBoxes = [
    ...html.matchAll(
      /<div[^>]*class\s*=\s*["'][^"']*\bdo\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi,
    ),
  ].map((m) => m[1]);
  // Steps and their nested parts alike: every item in a "Do this" box.
  const steps = doBoxes.map((box) => [...box.matchAll(/<li\b/gi)].length);
  return {
    verdict: hasClass(html, "verdict"),
    plan: Boolean(plan),
    planLines: planLines.length,
    moves: [...html.matchAll(/<section[^>]*class\s*=\s*["'][^"']*\bmove\b/gi)]
      .length,
    doThisBoxes: doBoxes.length,
    doThisItems: steps.reduce((a, b) => a + b, 0),
    draftWording: /\(draft\)|draft:|draft title|title \(draft\)/i.test(
      doBoxes.join(" "),
    ),
    vaguePlanLines: planLines.filter((l) => VAGUE_VERBS.test(l)),
    dateInTitle: /<title>[^<]*\b(19|20)\d\d\b/i.test(html),
    words: text(html.replace(/<style[\s\S]*?<\/style>/gi, "")).split(" ")
      .length,
    bytes: Buffer.byteLength(html),
  };
}

for (const out of process.argv.slice(2)) {
  const manifest = JSON.parse(
    await readFile(path.join(out, "manifest.json"), "utf8"),
  );
  const results = {};
  for (const [name, run] of Object.entries(manifest.runs)) {
    const entries = await lines(path.join(out, `${name}-mcp.jsonl`));
    const events = await lines(path.join(out, `${name}-events.jsonl`));
    let html = null;
    try {
      html = await readFile(path.join(out, `${name}-report.html`), "utf8");
    } catch {
      // no report saved
    }
    results[name] = {
      skill: manifest.skill,
      skillRef: manifest.skillRef,
      domain: run.domain,
      sessionMin:
        run.finishedAt && run.startedAt
          ? (Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 60000
          : null,
      exitCode: run.exitCode ?? null,
      ...callMetrics(entries),
      ...agentActions(events),
      tokens: tokenMetrics(events),
      report: reportChecks(html),
    };
    console.log(JSON.stringify({ out, name, ...results[name] }));
  }
  await writeFile(
    path.join(out, "metrics.json"),
    JSON.stringify(results, null, 2),
  );
}
