const MAX_DESCRIPTION_CHARS = 200;

/**
 * Report lists and link previews use the summary's first non-empty line, capped.
 * The summary is markdown, and no attempt is made to render it — a stray `##`
 * in a preview is a smaller problem than a stripper that eats a leading minus
 * sign off a number.
 */
export function reportPreview(summary: string): string {
  const line = summary
    .split("\n")
    .map((raw) => raw.trim())
    .find((raw) => raw.length > 0);
  if (!line) return "";
  return line.length > MAX_DESCRIPTION_CHARS
    ? `${line.slice(0, MAX_DESCRIPTION_CHARS - 1).trimEnd()}…`
    : line;
}
