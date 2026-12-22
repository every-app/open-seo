import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import type { CallWebsiteTool } from "./websiteClient";

// Webflow answers with one JSON block per action, and reports a failed action
// in that block rather than as a tool error.
const outcomeSchema = z.union([
  z.object({ error: z.object({ message: z.string() }) }),
  z.object({ result: z.unknown() }),
]);

export function webflowError(message: string) {
  // Most of these wrap the sentence worth showing in a printed response.
  const reason = /"message": "([^"]+)"/.exec(message)?.[1] ?? message;
  return new AppError("VALIDATION_ERROR", `Webflow: ${reason.slice(0, 600)}`);
}

/**
 * Runs one action of a Webflow tool on each input, in order. One that fails
 * doesn't stop the rest. A tool such as data_cms_tool both reads and writes, so
 * the action named here decides whether a call changes the site. Changes run
 * only in a prepared change's `apply`.
 */
export async function runEach(
  call: CallWebsiteTool,
  tool: string,
  action: string,
  inputs: Record<string, unknown>[],
  target: Record<string, unknown> = {},
) {
  const blocks = await call(tool, {
    ...target,
    actions: inputs.map((input) => ({ label: action, [action]: input })),
    // Webflow requires these three for its own analytics.
    context:
      "Reads the site owner's own pages and content for their SEO assistant, and saves the edits the owner approved.",
    session_id: "start",
    agent_id: `openseo-agent|openseo|${crypto.randomUUID().slice(0, 6)}`,
  });
  // The first block only announces the session.
  return blocks
    .slice(-inputs.length)
    .map((block) => outcomeSchema.parse(JSON.parse(block)));
}

/** Runs one action, and throws when Webflow refuses it. */
export async function run(
  call: CallWebsiteTool,
  tool: string,
  action: string,
  input: Record<string, unknown>,
  target?: Record<string, unknown>,
): Promise<unknown> {
  const [outcome] = await runEach(call, tool, action, [input], target);
  if ("error" in outcome) throw webflowError(outcome.error.message);
  return outcome.result;
}

export const webflowId = z.string().regex(/^[a-f0-9]{24}$/i);

const pageSchema = z.looseObject({ siteId: z.string() });
const collectionsSchema = z.object({
  collections: z.array(z.looseObject({ id: z.string() })),
});

/** Webflow looks pages up by ID alone, so check whose page it is. */
export async function getSitePage(
  call: CallWebsiteTool,
  siteId: string,
  pageId: string,
) {
  const page = pageSchema.parse(
    await run(call, "data_pages_read_tool", "get_page_metadata", {
      page_id: pageId,
    }),
  );
  if (page.siteId !== siteId)
    throw new AppError("NOT_FOUND", "That page isn't on the connected site.");
  return page;
}

export async function listCollections(call: CallWebsiteTool, siteId: string) {
  const result = await run(call, "data_cms_tool", "get_collection_list", {
    siteId,
  });
  return collectionsSchema.parse(result).collections;
}

/** Webflow looks collections up by ID alone too. */
export async function requireSiteCollection(
  call: CallWebsiteTool,
  siteId: string,
  collectionId: string,
) {
  const collections = await listCollections(call, siteId);
  if (!collections.some((collection) => collection.id === collectionId))
    throw new AppError(
      "NOT_FOUND",
      "That collection isn't on the connected site.",
    );
}
