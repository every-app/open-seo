import { decodeString } from "micromark-util-decode-string";
import { sort } from "remeda";
import { markdownSourceOffsets } from "@/shared/ai-answer-text";
import type { AiAnswer } from "@/shared/ai-visibility";

type HastNode = {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
};

/**
 * A rehype plugin that wraps each brand name the answer mentions in a <mark>,
 * so you can see where you and your competitors come up while reading. It
 * leaves links and code alone.
 */
export function highlightBrands(
  { answerMarkdown, mentions }: Pick<AiAnswer, "answerMarkdown" | "mentions">,
  ownDomain?: string,
) {
  const ordered = sort(
    mentions.flatMap((mention) =>
      mention.spans.map((span) => ({
        ...span,
        own: mention.domain === ownDomain,
      })),
    ),
    (a, b) =>
      a.start - b.start || b.end - a.end || Number(b.own) - Number(a.own),
  );
  if (!answerMarkdown || !ordered.length) return () => () => undefined;

  // Use the parser's source positions. Searching for rendered text can pick
  // the wrong occurrence when a link, code block or citation repeats a name.
  const offsets = markdownSourceOffsets(answerMarkdown);
  const spans: typeof ordered = [];
  for (const span of ordered) {
    const start = offsets[span.start];
    const last = offsets[span.end - 1];
    if (start === undefined || last === undefined) continue;
    if (start < (spans.at(-1)?.end ?? 0)) continue;
    spans.push({ start, end: last + 1, own: span.own });
  }

  const split = (node: HastNode, from: number, to: number): HastNode[] => {
    const value = node.value;
    if (!value?.trim()) return [node];
    // After decoding, Markdown can still omit indentation, trailing spaces
    // and quote prefixes. Visit the ordered spans once, counting only
    // characters retained by this text node.
    let source = from;
    let rendered = 0;
    const local = (offset: number) => {
      if (offset <= from) return 0;
      if (offset >= to) return value.length;
      if (to - from === value.length) return offset - from;
      const piece = decodeString(answerMarkdown.slice(source, offset));
      source = offset;
      for (let i = 0; i < piece.length; i++) {
        if (piece[i] === value[rendered]) rendered++;
      }
      return rendered;
    };
    const out: HastNode[] = [];
    let last = 0;
    for (const span of spans) {
      if (span.start >= to) break;
      if (span.end <= from) continue;
      const start = local(span.start);
      const end = local(span.end);
      if (end <= start) continue;
      if (start > last)
        out.push({ type: "text", value: value.slice(last, start) });
      out.push({
        type: "element",
        tagName: "mark",
        properties: {
          className: span.own ? ["av-hl", "av-hl-own"] : ["av-hl"],
        },
        children: [{ type: "text", value: value.slice(start, end) }],
      });
      last = end;
    }
    if (!out.length) return [node];
    if (last < value.length)
      out.push({ type: "text", value: value.slice(last) });
    return out;
  };
  const walk = (node: HastNode) => {
    if (!node.children || node.tagName === "a" || node.tagName === "code")
      return;
    const first = node.position?.start.offset;
    const limit = node.position?.end.offset;
    let cursor = first;
    node.children = node.children.flatMap((child) => {
      // GFM can split a bare URL and its surrounding text into nodes without
      // positions. Locate the first piece after any opening markup within
      // this parent, then require the remaining pieces to be adjacent.
      let from = child.position?.start.offset ?? cursor;
      cursor = child.position?.end.offset;
      if (cursor === undefined && from !== undefined) {
        const piece =
          child.tagName === "a" ? child.children?.[0]?.value : child.value;
        if (piece && limit !== undefined) {
          const gap = answerMarkdown.slice(from, limit).indexOf(piece);
          if (gap === 0 || (gap > 0 && from === first)) {
            from += gap;
            cursor = from + piece.length;
          }
        }
      }
      if (child.type === "text" && from !== undefined && cursor !== undefined)
        return split(child, from, cursor);
      walk(child);
      return [child];
    });
  };
  return () => walk;
}
