import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import type { CallWebsiteTool } from "./websiteClient";
import { run, runEach, webflowError } from "./webflowApi";

type Target = { siteId: string; pageId: string };

const elementIdSchema = z.object({
  component: z.string(),
  element: z.string(),
});
type ElementId = z.infer<typeof elementIdSchema>;
type Element = {
  id: ElementId;
  type: string;
  textContent?: string;
  children?: Element[];
};
const elementSchema: z.ZodType<Element> = z.object({
  id: elementIdSchema,
  type: z.string(),
  textContent: z.string().optional(),
  get children() {
    return z.array(elementSchema).optional();
  },
});
const treeSchema = z.tuple([z.object({ data: elementSchema })]);
const savedSchema = z.array(
  z.object({ status: z.string(), message: z.string() }),
);

/** The elements Webflow can set text on, as the card names them. */
const TEXT_LABELS: Record<string, string> = {
  Heading: "Heading",
  Paragraph: "Paragraph",
  Block: "Text",
  Button: "Button",
  Link: "Link",
};

type PlainText = { id: ElementId; label: string; text: string };

/**
 * The page's texts that are one unformatted string. Setting text replaces all
 * an element holds, so one with a link or bold words inside would lose them.
 * Shared components never show their text here, only that they are on the page.
 */
function plainTexts({ id, type, children = [] }: Element): PlainText[] {
  if (type === "RichText") return [];
  const [only, ...others] = children;
  if (only?.type === "String" && !others.length && TEXT_LABELS[type])
    return [{ id, label: TEXT_LABELS[type], text: only.textContent ?? "" }];
  // Anything else in a text element is formatting.
  return type === "Heading" ||
    type === "Paragraph" ||
    children.some((child) => child.type === "String")
    ? []
    : children.flatMap(plainTexts);
}

/** Pairs each new text with the element it replaces, or refuses all of them. */
export async function readTextEdits(
  call: CallWebsiteTool,
  target: Target,
  text: Record<string, string>,
) {
  const [{ data }] = treeSchema.parse(
    await run(call, "data_element_tool", "get_all_elements", {}, target),
  );
  const texts = new Map(
    plainTexts(data).map((plain) => [plain.id.element, plain]),
  );
  return Object.entries(text).map(([elementId, after]) => {
    const plain = texts.get(elementId);
    if (!plain)
      throw new AppError(
        "VALIDATION_ERROR",
        `${elementId} isn't plain text on this page. It may have formatting or links inside, or belong to a shared component, a rich text block or a collection. Give the user the text to paste.`,
      );
    return { ...plain, after };
  });
}

/** Webflow saves these one by one, so some can save when others don't. */
export async function saveTextEdits(
  call: CallWebsiteTool,
  target: Target,
  edits: { id: ElementId; after: string }[],
) {
  const outcomes = await runEach(
    call,
    "data_element_tool",
    "set_text",
    edits.map(({ id, after }) => ({ id, text: after })),
    target,
  );
  const refusals = outcomes.flatMap((outcome) =>
    "error" in outcome
      ? [outcome.error.message]
      : savedSchema
          .parse(outcome.result)
          .filter(({ status }) => status !== "success")
          .map(({ message }) => message),
  );
  if (refusals.length === edits.length) throw webflowError(refusals[0]);
  if (refusals.length) throw partlySaved();
}

/** The card can't call this failed, because part of it is on the site. */
export const partlySaved = () =>
  new AppError("UPSTREAM_UNAVAILABLE", "Webflow saved part of this change.");
