import { Parser } from "htmlparser2";

// The HTML parser decides where script data ends, even inside a JSON string.
// Read the original source between those boundaries so entity-like labels and
// whitespace survive unchanged. A truncated block cannot be safely repaired.
export function parseReportGrids(html: string) {
  const blocks: unknown[] = [];
  const parts: string[] = [];
  let copied = 0;
  let depth = 0;
  let start: number | null = null;
  let invalid = false;
  const parser = new Parser({
    onopentag(name, attributes) {
      if (
        name === "figure" &&
        (depth > 0 || attributes["data-widget"] === "rank-grid")
      )
        depth++;
      if (
        depth > 0 &&
        name === "script" &&
        attributes.type?.trim().toLowerCase() === "application/json"
      )
        start = parser.endIndex + 1;
    },
    onclosetag(name, implied) {
      if (name === "figure" && depth > 0) depth--;
      if (name !== "script" || start === null) return;
      if (implied) {
        invalid = true;
        return;
      }
      const raw = html.slice(start, parser.startIndex);
      try {
        blocks.push(JSON.parse(raw));
      } catch {
        invalid = true;
        return;
      }
      // Older reports can contain a literal less-than sign in a valid label.
      // Escape only the JSON on the way out. Never rewrite the saved document.
      if (raw.includes("<")) {
        parts.push(html.slice(copied, start), raw.replaceAll("<", "\\u003c"));
        copied = parser.startIndex;
      }
      start = null;
    },
  });
  parser.end(html);
  if (invalid || start !== null) return null;
  return { html: copied ? parts.join("") + html.slice(copied) : html, blocks };
}
