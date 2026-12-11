import { CaretRightIcon } from "@phosphor-icons/react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { MARKDOWN_COMPONENTS } from "@/client/components/Markdown";

/**
 * A model's Markdown answer, set for reading. Reasoning models' `<think>`
 * blocks fold into a "How it reasoned" disclosure above the answer.
 *
 * Anchor URLs are sanitized to http(s) only and images render as links (see
 * MARKDOWN_COMPONENTS): LLMs can be coaxed into emitting either.
 */
export function MarkdownAnswer({ text }: { text: string }) {
  const { thinking, body } = extractThinkingBlocks(text);
  const normalized = normalizeLlmMarkdown(body);

  if (normalized.trim().length === 0 && thinking.length === 0) {
    return (
      <p className="pe-empty-answer">The model returned an empty answer.</p>
    );
  }

  return (
    <div className="pe-md">
      {thinking.map((block, index) => (
        <details key={index} className="pe-think">
          <summary>
            <CaretRightIcon aria-hidden />
            How it reasoned
          </summary>
          <pre>{block}</pre>
        </details>
      ))}
      {normalized.trim().length > 0 ? (
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={MARKDOWN_COMPONENTS}
        >
          {normalized}
        </ReactMarkdown>
      ) : null}
    </div>
  );
}

/**
 * Reasoning models (e.g. Perplexity sonar-reasoning-pro) wrap their chain of
 * thought in `<think>...</think>` tags inline with the answer. Pull those out
 * so they render in a separate, collapsible block.
 *
 * Tolerates an unclosed final `<think>` (e.g. from a truncated stream) by
 * treating everything after it as a thinking block.
 */
function extractThinkingBlocks(text: string): {
  thinking: string[];
  body: string;
} {
  const thinking: string[] = [];
  let body = text;

  body = body.replace(/<think>([\s\S]*?)<\/think>/gi, (_, inner: string) => {
    thinking.push(inner.trim());
    return "";
  });

  body = body.replace(/<think>([\s\S]*)$/i, (_, inner: string) => {
    thinking.push(inner.trim());
    return "";
  });

  return { thinking, body };
}

/**
 * Fix a class of malformed markdown we see from LLM responses: a list marker
 * (`-`, `*`, `+`, or `1.`) on a line by itself, followed by a blank line,
 * followed by the actual item content as a separate paragraph. Default
 * markdown correctly renders that as an empty bullet + detached paragraph,
 * which looks broken. Collapse the blank line so the marker and content
 * form a proper list item.
 */
function normalizeLlmMarkdown(text: string): string {
  return (
    text
      .replace(
        /^([ \t]*)([-*+]|\d+\.)[ \t]*\r?\n[ \t]*\r?\n(?=\S)(?![ \t]*(?:[-*+]|\d+\.)[ \t])/gm,
        "$1$2 ",
      )
      // Answers whose citations were cut out (Claude's) leave the rest of a
      // sentence as its own paragraph: "detection\n\n. It's…" or "it's
      // considered\n\nthe best…". Join it back.
      .replace(/[ \t]*\r?\n[ \t]*\r?\n[ \t]*(?=[.,;:!?)][^.])/g, "")
      .replace(/([a-z,])[ \t]*\r?\n[ \t]*\r?\n[ \t]*(?=[a-z])/g, "$1 ")
  );
}
