import { decodeString } from "micromark-util-decode-string";
import { sort } from "remeda";
import { parse } from "tldts";
import { compileBrandPattern } from "@/shared/brand-patterns";
import {
  aiBrandLabel,
  isDefaultProjectName,
  type AiBrand,
} from "@/shared/ai-visibility";
import type { ParsedAiAnswer } from "../providers/aiEvidence";

function bareDomain(value: string) {
  return value.toLowerCase().replace(/^www\./, "");
}

export function ownedAiDomain(hostname: string, owned: string): boolean {
  const host = bareDomain(hostname);
  const domain = bareDomain(owned);
  return !!domain && (host === domain || host.endsWith(`.${domain}`));
}

function maskLinks(text: string) {
  // URLs/emails in captured prose are not textual brand mentions. Keep their
  // length so returned evidence offsets still address the original answer.
  return text.replace(
    /(?:https?:\/\/|www\.)[^\s<>]+|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/giu,
    (value) => " ".repeat(value.length),
  );
}

export function aiMentionSpans(
  text: string,
  names: string[],
  patterns?: string[],
): { start: number; end: number }[] {
  const custom = !!patterns?.length;
  const prose = maskLinks(text);
  if (custom && !/[&*_]/.test(prose)) return patternSpans(prose, patterns);
  // Keep the original UTF-16 spans through both Markdown character
  // references in custom matching and Unicode decomposition in name matching.
  const marks = custom ? emphasisMarks(prose) : undefined;
  const tokens =
    custom && prose.includes("&")
      ? (prose.match(/&(?:#\d{1,7}|#x[\da-f]{1,6}|[\da-z]{1,31});|./gisu) ?? [])
      : prose;
  let normalized = "";
  const starts: number[] = [],
    ends: number[] = [];
  let offset = 0;
  for (const token of tokens) {
    let value = token;
    if (!custom) value = token.normalize("NFD");
    else if (marks?.has(offset)) value = "";
    else if (token.startsWith("&")) value = decodeString(token);
    normalized += value;
    for (let i = 0; i < value.length; i++) {
      starts.push(offset);
      ends.push(offset + token.length);
    }
    offset += token.length;
  }
  if (custom)
    return patternSpans(normalized, patterns).map(({ start, end }) => ({
      start: starts[start],
      end: ends[end - 1],
    }));
  const found = new Map<string, { start: number; end: number }>();
  for (const name of new Set(
    names.map((n) => n.trim()).filter((n) => n.length >= 2),
  )) {
    const escaped = name
      .normalize("NFD")
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/\s+/g, "\\s+");
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{M}\\p{N}_])${escaped}(?![\\p{L}\\p{M}\\p{N}_])`,
      "giu",
    );
    for (const match of normalized.matchAll(pattern)) {
      const start = starts[match.index],
        end = ends[match.index + match[0].length - 1];
      found.set(`${start}:${end}`, { start, end });
    }
  }
  return sort(
    [...found.values()],
    (a, b) => a.start - b.start || b.end - a.end,
  ).filter(
    (span, i, all) =>
      !all
        .slice(0, i)
        .some((other) => other.start <= span.start && other.end >= span.end),
  );
}

// Single emphasis markers can survive the provider's Markdown cleanup.
// Drop only paired delimiters, preserving underscores inside names.
function emphasisMarks(prose: string) {
  const marks = new Set<number>();
  for (const match of prose.matchAll(
    /(?<![\p{L}\p{N}])([*_])(?=\S)[^*_\n]+(?<=\S)\1(?![\p{L}\p{N}])/gu,
  )) {
    marks.add(match.index);
    marks.add(match.index + match[0].length - 1);
  }
  return marks;
}

// The same project settings can match thousands of prompts in one request.
const compiled = new WeakMap<
  string[],
  ReturnType<typeof compileBrandPattern>[]
>();

function patternSpans(text: string, patterns: string[]) {
  // RE2's \s only recognizes ASCII whitespace.
  const prose = text.replace(/\p{Zs}/gu, " ");
  let regexes = compiled.get(patterns);
  if (!regexes) {
    regexes = patterns.map(compileBrandPattern);
    compiled.set(patterns, regexes);
  }
  // Bound the highlights even if a pattern matches every character.
  const limit = 200;
  const spans = regexes.flatMap((regex) => {
    const matcher = regex.matcher(prose);
    const matches = [];
    while (matches.length < limit && matcher.find()) {
      const start = matcher.start(),
        end = matcher.end();
      if (end > start && prose.slice(start, end).trim())
        matches.push({ start, end });
    }
    return matches;
  });
  const result: { start: number; end: number }[] = [];
  for (const span of sort(
    spans,
    (a, b) => a.start - b.start || b.end - a.end,
  )) {
    if (span.start >= (result.at(-1)?.end ?? 0)) result.push(span);
    if (result.length === limit) break;
  }
  return result;
}

/** "www.acme.com" → "acme"; subdomains and non-domains → null. */
function rootDomainName(value: string) {
  const { hostname, domain, domainWithoutSuffix } = parse(value);
  return hostname?.replace(/^www\./, "") === domain
    ? domainWithoutSuffix
    : null;
}

/** Answer text naming the brand. A brand named "acme.com" is written "Acme". */
function aiBrandNames(brand: AiBrand) {
  const name = aiBrandLabel(brand);
  const stem = rootDomainName(name);
  return stem && stem === rootDomainName(brand.domain)
    ? [name, brand.domain, stem]
    : [name, brand.domain];
}

/** Custom patterns replace automatic text matching. Citations always use the domain. */
export function aiBrandSpans(text: string, brand: AiBrand) {
  return aiMentionSpans(
    text,
    brand.brandPatterns?.length ? [] : aiBrandNames(brand),
    brand.brandPatterns,
  );
}

export function matchAiBrand(answer: ParsedAiAnswer, brand: AiBrand) {
  const spans = aiBrandSpans(answer.answerText, brand);
  return {
    mentioned: spans.length > 0,
    cited: answer.citations.some((citation) =>
      ownedAiDomain(citation.domain, brand.domain),
    ),
    firstMention: spans[0]?.start ?? null,
  };
}

/** Research uses the prompt domain boundary, but only in prose. */
export function researchMentions(answer: string, brand: AiBrand) {
  return brand.brandPatterns?.length
    ? aiBrandSpans(answer, brand).length > 0
    : aiPromptIsBranded(maskLinks(answer), brand);
}

/** The project's own brand. Prompt cohorts must include diagnostics that name it only by URL. */
export function aiPromptIsBranded(
  prompt: string,
  brand: Pick<AiBrand, "name" | "domain" | "brandPatterns">,
): boolean {
  const domain = bareDomain(brand.domain);
  const hasName =
    !isDefaultProjectName(brand.name) && bareDomain(brand.name) !== domain;
  if (
    (brand.brandPatterns?.length || hasName) &&
    aiMentionSpans(prompt, [brand.name], brand.brandPatterns).length
  )
    return true;
  const escaped = domain.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Allow a sentence-ending period, but not another domain label.
  const label = "[\\p{L}\\p{M}\\p{N}_-]";
  return (
    !!domain &&
    new RegExp(`(?<!${label})${escaped}(?!\\.?${label})`, "iu").test(prompt)
  );
}
