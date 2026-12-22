import { AppError } from "@/server/lib/errors";
import type { WebsiteChangePreview } from "@/shared/websites";

type Change = WebsiteChangePreview["changes"][number];

/** The fields that would really change, or an error when none would. */
export function requireChanges(changes: Change[]) {
  const real = changes.filter(
    ({ before, after }) => (before ?? "") !== (after ?? ""),
  );
  if (!real.length)
    throw new AppError(
      "VALIDATION_ERROR",
      "Nothing would change. The site already has these values.",
    );
  return real;
}

/** Webflow doesn't say which of an item's text fields are rich text. */
export const isHtml = (text: string) => /<\/[a-z][a-z0-9]*>/i.test(text);

/**
 * Replaces one passage. It must appear exactly once, so an edit can't land
 * somewhere the member didn't see.
 */
export function replaceOnce(text: string, find: string, replace: string) {
  const [before, after, ...more] = text.split(find);
  if (after === undefined || more.length)
    throw new AppError(
      "CONFLICT",
      `The text to replace must appear exactly once, and it appears ${after === undefined ? "nowhere" : "more than once"}. Read the saved content again and copy a longer exact passage: ${find.slice(0, 120)}`,
    );
  return before + replace + after;
}
