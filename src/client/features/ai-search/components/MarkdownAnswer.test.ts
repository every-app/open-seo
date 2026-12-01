import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { MarkdownAnswer } from "./MarkdownAnswer";

// Claude's answers arrive with citations cut out, which strands the end of a
// sentence in its own paragraph.
it("joins a sentence split where a citation was cut out", () => {
  const html = renderToStaticMarkup(
    createElement(MarkdownAnswer, {
      text: "It indexes 43T links\n\n. \n\nIt is fast\n\n, and cheap.\n\nIt is considered\n\nthe best.\n\n...and more",
    }),
  );
  expect(html).toContain(">It indexes 43T links.</p>");
  expect(html).toContain(">It is fast, and cheap.</p>");
  expect(html).toContain(">It is considered the best.</p>");
  expect(html).toContain(">...and more</p>");
});
