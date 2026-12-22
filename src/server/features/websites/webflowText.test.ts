import { beforeEach, expect, it, vi } from "vitest";
import type { CallWebsiteTool } from "./websiteClient";
import { webflowWrites } from "./webflowWrites";

const id = "a".repeat(24);
const element = (name: string, type: string, children: unknown[] = []) => ({
  id: { component: "page", element: name },
  type,
  children,
});
const string = (textContent: string) => ({
  ...element("string", "String"),
  textContent,
});
const page = element("body", "Body", [
  element("title", "Heading", [string("Old title")]),
  element("button", "Link", [string("Buy")]),
  element("mixed", "Paragraph", [
    string("See "),
    element("inline", "Link", [string("our plans")]),
  ]),
  element("whole", "Paragraph", [
    element("wholeLink", "Link", [string("Read more")]),
  ]),
  element("article", "RichText", [
    element("rich", "Paragraph", [string("In a rich text block")]),
  ]),
  element("navbar", "ComponentInstance"),
]);

const saved = { result: [{ status: "success", message: "Text updated" }] };
// Webflow reports a refused text edit inside a normal result.
const refused = { result: [{ status: "error", message: "Element not found" }] };
const answers = {
  setText: vi.fn<() => unknown[]>(),
  settings: vi.fn<() => unknown>(),
};
const call = vi.fn<CallWebsiteTool>(async (tool, args) => {
  const sent = JSON.stringify(args.actions);
  const outcomes = sent.includes("set_text")
    ? answers.setText()
    : sent.includes("update_page_settings")
      ? [answers.settings()]
      : tool === "data_element_tool"
        ? [{ result: [{ data: page }] }]
        : [{ result: { siteId: id, title: "Home", slug: "old" } }];
  return ["session", ...outcomes.map((outcome) => JSON.stringify(outcome))];
});

beforeEach(() => {
  answers.setText.mockReturnValue([saved]);
  answers.settings.mockReturnValue({ result: {} });
});

const prepare = (input: { text: Record<string, string>; slug?: string }) =>
  webflowWrites.webflow_update_page.prepare(
    call,
    { id, url: "https://mine.test" },
    { pageId: id, ...input },
  );

it("replaces plain text on a page", async () => {
  const { preview, apply } = await prepare({
    text: { title: "New title", button: "Buy now" },
  });
  expect(preview.changes).toEqual([
    { label: "Heading", before: "Old title", after: "New title" },
    { label: "Link", before: "Buy", after: "Buy now" },
  ]);
  answers.setText.mockReturnValue([saved, saved]);
  await apply();
  expect(call.mock.lastCall?.[1]).toMatchObject({
    siteId: id,
    pageId: id,
    actions: [
      { set_text: { id: { element: "title" }, text: "New title" } },
      { set_text: { id: { element: "button" }, text: "Buy now" } },
    ],
  });
});

it.each(["mixed", "inline", "whole", "wholeLink", "rich", "navbar"])(
  "refuses text that could lose formatting or isn't the page's own: %s",
  async (elementId) => {
    await expect(prepare({ text: { [elementId]: "New" } })).rejects.toThrow(
      "isn't plain text on this page",
    );
  },
);

it("tells a refused text edit from one that was partly saved", async () => {
  const text = { title: "New title", button: "Buy now" };
  const one = await prepare({ text });
  answers.setText.mockReturnValue([refused, refused]);
  await expect(one.apply()).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  answers.setText.mockReturnValue([saved, refused]);
  await expect(one.apply()).rejects.toMatchObject({
    code: "UPSTREAM_UNAVAILABLE",
  });

  const both = await prepare({ text: { title: "New title" }, slug: "new" });
  answers.setText.mockReturnValue([saved]);
  answers.settings.mockReturnValue({ error: { message: "Slug is taken" } });
  await expect(both.apply()).rejects.toMatchObject({
    code: "UPSTREAM_UNAVAILABLE",
  });
});
