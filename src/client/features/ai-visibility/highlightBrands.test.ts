import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { expect, it } from "vitest";
import { markdownToText } from "@/shared/ai-answer-text";
import { highlightBrands } from "./highlightBrands";

function renderLastMention(markdown: string) {
  const start = markdownToText(markdown).lastIndexOf("Acme");
  const mentions = [{ domain: "acme.com", spans: [{ start, end: start + 4 }] }];
  return renderToStaticMarkup(
    createElement(
      ReactMarkdown,
      {
        remarkPlugins: [remarkGfm],
        rehypePlugins: [
          highlightBrands({ answerMarkdown: markdown, mentions }, "acme.com"),
        ],
      },
      markdown,
    ),
  );
}

it("highlights only the scored mention through Markdown escapes and quotes", () => {
  const html = renderLastMention(
    "> North Acme offers R&amp;D tools for \\$5.\n> Acme charges less.",
  );
  expect(html).toContain("North Acme offers");
  expect(html).toContain('<mark class="av-hl av-hl-own">Acme</mark> charges');
});

it("skips a linked name after emphasis and marks the following mention", () => {
  const html = renderLastMention("*North* [Acme](https://example.com) Acme");
  expect(html).toContain('>Acme</a> <mark class="av-hl av-hl-own">Acme</mark>');
});

it("skips a fenced code block with a language before the scored mention", () => {
  const html = renderLastMention("```text\nNorth Acme\n```\n\nAcme");
  expect(html).toContain('class="language-text">North Acme\n</code>');
  expect(html).toContain('<p><mark class="av-hl av-hl-own">Acme</mark></p>');
});

it("keeps the name next to a bracketed source that GFM turns into a link", () => {
  const html = renderLastMention("- North Acme [www.example.com] Acme");
  expect(html).toContain('North Acme [<a href="http://www.example.com">');
  expect(html).toContain('</a>] <mark class="av-hl av-hl-own">Acme</mark>');
});

it("accounts for indentation removed from the start of a task item", () => {
  const html = renderLastMention("- [ ]\n     Acme Nike");
  expect(html).toContain('<mark class="av-hl av-hl-own">Acme</mark> Nike');
});

it("keeps the literal asterisk after a citation omitted from the prose", () => {
  const html = renderLastMention(
    "Costs $5[1](https://example.com)\\* with Acme",
  );
  expect(html).toContain('* with <mark class="av-hl av-hl-own">Acme</mark>');
});
