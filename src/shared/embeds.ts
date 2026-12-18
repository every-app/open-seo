import { z } from "zod";

export enum EmbedWidget {
  Rankings = "rankings",
  SearchConsole = "search-console",
  SavedKeywords = "saved-keywords",
  PromptTracking = "prompt-tracking",
}

export const EMBED_LABELS = {
  [EmbedWidget.Rankings]: "Rank Tracking",
  [EmbedWidget.SearchConsole]: "Search Console",
  [EmbedWidget.SavedKeywords]: "Saved Keywords",
  [EmbedWidget.PromptTracking]: "Prompt Tracking",
};

// New grants cover every report. A project that shared only ranks and
// Search Console keeps that scope until its owner turns sharing off and on.
export const EMBED_TOKEN_PREFIX = "v2.";

export function enabledWidgets(token: string): EmbedWidget[] {
  return token.startsWith(EMBED_TOKEN_PREFIX)
    ? Object.values(EmbedWidget)
    : [EmbedWidget.Rankings, EmbedWidget.SearchConsole];
}

/** What the embed page hands the widget bundle. */
export const embedPageSchema = z.object({
  token: z.string(),
  domain: z.string().nullable(),
  widgets: z.array(z.enum(EmbedWidget)).min(1),
});

export type EmbedPage = z.infer<typeof embedPageSchema>;

/** The element id the page's JSON travels in. */
export const EMBED_PAGE_ELEMENT_ID = "openseo-embed";

/** A page's link: one widget, or without one the overview of them all. */
export const embedPath = (token: string, widget?: EmbedWidget) =>
  widget ? `/e/${token}/${widget}` : `/e/${token}`;

/** The read-only data endpoint shared by the enabled views. */
export const embedDataPath = (token: string) => `/e/${token}/data`;
