import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import type { CallWebsiteTool } from "./websiteClient";

/**
 * WordPress.com gives an app four tools, and `execute` runs any of its
 * abilities by name on `wpcom_site`. It refuses an ability that changes
 * something unless the call says the user confirmed it, so this only reads.
 */
export async function execute(
  call: CallWebsiteTool,
  name: string,
  input: Record<string, unknown>,
  siteId?: string,
) {
  const blocks = await call("execute", {
    name,
    input,
    ...(siteId ? { wpcom_site: siteId } : {}),
  });
  return blocks.join("\n");
}

const savedSchema = z.looseObject({
  _content_warnings: z.unknown().optional(),
  data: z
    .looseObject({
      _content_warnings: z.unknown().optional(),
      meta: z.record(z.string(), z.unknown()).optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
});

/** Runs an ability that changes the site. Only for a change the member applied. */
export async function executeApproved(
  call: CallWebsiteTool,
  name: string,
  input: Record<string, unknown>,
  siteId: string,
) {
  const blocks = await call("execute", {
    name,
    input: { ...input, include_fields: ["id", "meta"] },
    wpcom_site: siteId,
    user_confirmed: true,
  });
  const saved = savedSchema.parse(JSON.parse(blocks.join("\n")));
  if (saved._content_warnings ?? saved.data?._content_warnings)
    return "WordPress left out or changed part of this when it saved. Check the page.";
  // WordPress drops SEO fields it doesn't know without saying so.
  if (
    Object.keys(input.meta ?? {}).some(
      (key) => saved.data?.meta?.[key] === undefined,
    )
  )
    return "WordPress may not have saved the SEO title or description. Check the page.";
  return undefined;
}

const abilitiesSchema = z.object({
  results: z.array(
    z.object({
      enabled: z.boolean().optional(),
      disabled_reason: z.string().optional(),
    }),
  ),
});

/**
 * WordPress.com keeps edits off until the member turns each one on. This saves
 * them a card that can't work. WordPress.com itself decides what is allowed,
 * and only mentions the setting on an ability that is off.
 */
export async function requireAbility(
  call: CallWebsiteTool,
  name: string,
  siteId: string,
) {
  const blocks = await call("describe", { names: [name], wpcom_site: siteId });
  const [ability] = abilitiesSchema.parse(
    JSON.parse(blocks.join("\n")),
  ).results;
  if (ability?.enabled === false)
    throw new AppError(
      "VALIDATION_ERROR",
      `WordPress.com: ${ability.disabled_reason ?? "This edit is turned off in the account's MCP settings."}`,
    );
}

export const contentType = z.enum(["page", "post"]);

// With context=edit, WordPress returns the saved text next to the rendered one.
const savedText = z.union([
  z.string(),
  z.object({ raw: z.string() }).transform(({ raw }) => raw),
]);
const seoMeta = z.object({
  jetpack_seo_html_title: z.string().optional(),
  advanced_seo_description: z.string().optional(),
});
const itemSchema = z.object({
  data: z.object({
    title: savedText,
    slug: z.string(),
    status: z.string(),
    link: z.string(),
    modified: z.string(),
    excerpt: savedText,
    content: savedText,
    // A site without WordPress.com's SEO fields leaves their keys out, and PHP
    // sends an empty object as a list.
    meta: seoMeta.or(z.array(z.unknown()).transform(() => seoMeta.parse({}))),
  }),
});

/** A page or post as it is saved, with its SEO fields, in WordPress's words. */
export function readItem(
  call: CallWebsiteTool,
  siteId: string,
  type: z.infer<typeof contentType>,
  id: number,
) {
  return execute(
    call,
    `wpcom-mcp/${type}s-get`,
    {
      id,
      context: "edit",
      include_fields: [
        "id",
        "title",
        "slug",
        "status",
        "link",
        "modified",
        "excerpt",
        "content",
        "meta",
      ],
    },
    siteId,
  );
}

/** The same item with the fields an edit needs, or an error without them. */
export async function getItem(...args: Parameters<typeof readItem>) {
  const { meta, ...item } = itemSchema.parse(
    JSON.parse(await readItem(...args)),
  ).data;
  return {
    ...item,
    // Saved this way for most members, though they typed a plain "&".
    title: item.title.replaceAll("&amp;", "&"),
    seoTitle: meta.jetpack_seo_html_title,
    metaDescription: meta.advanced_seo_description,
  };
}
