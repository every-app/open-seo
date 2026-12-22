import { isDefined, isEmpty, pickBy } from "remeda";
import { z } from "zod";
import { AppError, asAppError } from "@/server/lib/errors";
import { NEXT_PUBLISH_TEXT, WebsiteChangeEffect } from "@/shared/websites";
import { websiteWrite, type WebsiteAdapter } from "./websiteAdapter";
import { isHtml, replaceOnce, requireChanges } from "./websiteEdits";
import {
  getSitePage,
  requireSiteCollection,
  run,
  webflowId as id,
} from "./webflowApi";
import { partlySaved, readTextEdits, saveTextEdits } from "./webflowText";

const line = z.string().trim().max(500);
const body = z.string().max(200_000);

const seoSchema = z.object({
  title: z.string().nullish(),
  description: z.string().nullish(),
});
const pageSchema = z.object({
  title: z.string(),
  slug: z.string().nullish(),
  publishedPath: z.string().nullish(),
  seo: seoSchema.nullish(),
  openGraph: seoSchema
    .extend({
      titleCopied: z.boolean().optional(),
      descriptionCopied: z.boolean().optional(),
    })
    .nullish(),
});
const publishedSchema = z.object({ publishedItemIds: z.array(z.string()) });
const itemsSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      isDraft: z.boolean(),
      lastUpdated: z.string().optional(),
      fieldData: z.looseObject({ name: z.string() }),
    }),
  ),
});
const assetSchema = z.object({
  siteId: z.string(),
  hostedUrl: z.string(),
  altText: z.string().nullish(),
});

/** The row for one setting, when it was asked for. */
const changing = (
  label: string,
  before: string | null | undefined,
  after: string | undefined,
) =>
  after === undefined ? [] : [{ label, before: before ?? undefined, after }];

/** Only what was asked for, or nothing at all. */
function given(fields: Record<string, unknown>) {
  const values = pickBy(fields, isDefined);
  return isEmpty(values) ? undefined : values;
}

export const webflowWrites: WebsiteAdapter["writes"] = {
  webflow_update_page: websiteWrite({
    description:
      "Suggest a change to one page on the user's connected Webflow site: its headings, paragraphs and other plain text, name, slug, title tag, meta description or Open Graph text. Send only what changes. It goes live the next time the user publishes the site in Webflow. Text with formatting or links inside, rich text blocks and shared components can't be changed from here.",
    inputSchema: z.object({
      pageId: id,
      title: line.min(1).optional().describe("The page's name in Webflow."),
      slug: line.min(1).optional(),
      seoTitle: line.optional().describe("The title tag."),
      metaDescription: line.optional(),
      openGraphTitle: line.optional(),
      openGraphDescription: line.optional(),
      text: z
        .record(z.string(), z.string().trim().min(1).max(5000).regex(/^.+$/))
        .default({})
        .describe(
          "New text by element ID, on one line each. Read the page with webflow_get_page_content first. Use the `id.element` of a Heading, Paragraph, Block, Button or Link whose only child is a String, not the String's own ID.",
        ),
    }),
    async prepare(call, site, input) {
      const { pageId, title, slug, text } = input;
      const page = pageSchema.parse(await getSitePage(call, site.id, pageId));
      const target = { siteId: site.id, pageId };
      const edits = isEmpty(text)
        ? []
        : await readTextEdits(call, target, text);
      return {
        preview: {
          title: `Update “${page.title}”`,
          url: site.url + (page.publishedPath ?? ""),
          effect: WebsiteChangeEffect.NextPublish,
          changes: requireChanges([
            ...edits.map(({ label, text: before, after }) => ({
              label,
              before,
              after,
            })),
            ...changing("Name", page.title, title),
            ...changing("Slug", page.slug, slug),
            ...changing("SEO title", page.seo?.title, input.seoTitle),
            ...changing(
              "Meta description",
              page.seo?.description,
              input.metaDescription,
            ),
            ...changing(
              "Open Graph title",
              page.openGraph?.title,
              // Webflow copies the SEO fields into these unless told not to.
              input.openGraphTitle ??
                (page.openGraph?.titleCopied ? input.seoTitle : undefined),
            ),
            ...changing(
              "Open Graph description",
              page.openGraph?.description,
              input.openGraphDescription ??
                (page.openGraph?.descriptionCopied
                  ? input.metaDescription
                  : undefined),
            ),
          ]),
        },
        async apply() {
          if (edits.length) await saveTextEdits(call, target, edits);
          const settings = given({
            title,
            slug,
            seo: given({
              title: input.seoTitle,
              description: input.metaDescription,
            }),
            openGraph: given({
              title: input.openGraphTitle,
              description: input.openGraphDescription,
              titleCopied:
                input.openGraphTitle === undefined ? undefined : false,
              descriptionCopied:
                input.openGraphDescription === undefined ? undefined : false,
            }),
          });
          if (!settings) return undefined;
          try {
            await run(call, "data_pages_write_tool", "update_page_settings", {
              page_id: pageId,
              ...settings,
            });
          } catch (error) {
            throw edits.length ? partlySaved() : error;
          }
          return undefined;
        },
      };
    },
  }),
  webflow_update_collection_item: websiteWrite({
    description:
      "Suggest a change to the text fields of one CMS item, such as a blog post, on the user's connected Webflow site. Read it with webflow_list_collection_items first. Each edit replaces one exact passage of a field, or the whole field when `find` is left out. Set publish to put the item live, otherwise it goes live the next time the user publishes.",
    inputSchema: z.object({
      collectionId: id,
      itemId: id,
      edits: z
        .array(
          z.object({
            field: z.string().min(1).describe("The field's slug."),
            find: body.min(1).optional(),
            replace: body,
          }),
        )
        .max(20)
        .default([]),
      publish: z.boolean().default(false),
    }),
    async prepare(call, site, { collectionId, itemId, edits, publish }) {
      const [result] = await Promise.all([
        run(call, "data_cms_tool", "list_collection_items", {
          collection_id: collectionId,
          request: { limit: 1, filter: { id: { eq: itemId } } },
        }),
        requireSiteCollection(call, site.id, collectionId),
      ]);
      const item = itemsSchema
        .parse(result)
        .items.find((candidate) => candidate.id === itemId);
      if (!item)
        throw new AppError("NOT_FOUND", "That item isn't in the collection.");
      const fieldData: Record<string, string> = {};
      const changes = edits.map(({ field, find, replace }) => {
        const saved = fieldData[field] ?? item.fieldData[field] ?? "";
        if (typeof saved !== "string")
          throw new AppError(
            "VALIDATION_ERROR",
            `${field} isn't a text field, so it can't be changed from here.`,
          );
        fieldData[field] =
          find === undefined ? replace : replaceOnce(saved, find, replace);
        return {
          label: field,
          before: find ?? saved,
          after: replace,
          html: isHtml(saved + replace),
        };
      });
      return {
        preview: {
          title: `Update ${item.isDraft && !publish ? "draft " : ""}“${item.fieldData.name}”`,
          url: site.url,
          effect: publish
            ? WebsiteChangeEffect.Live
            : item.isDraft
              ? WebsiteChangeEffect.Draft
              : WebsiteChangeEffect.NextPublish,
          savedAt: publish ? item.lastUpdated : undefined,
          changes: requireChanges([
            ...changes,
            ...(publish
              ? [
                  {
                    label: "Status",
                    before: item.isDraft ? "Draft" : undefined,
                    // Webflow publishes the item as it is saved.
                    after: item.isDraft
                      ? "Published"
                      : "Published, with any other saved edits to this item",
                  },
                ]
              : []),
          ]),
        },
        async apply() {
          await run(call, "data_cms_tool", "update_collection_items", {
            collection_id: collectionId,
            request: {
              items: [
                {
                  id: itemId,
                  fieldData,
                  ...(publish ? { isDraft: false } : {}),
                },
              ],
            },
          });
          if (!publish) return undefined;
          // The edit is saved by now, so a refused publish isn't a failed change.
          try {
            const { publishedItemIds } = publishedSchema.parse(
              await run(call, "data_cms_tool", "publish_collection_items", {
                collection_id: collectionId,
                request: { items: [{ id: itemId }] },
              }),
            );
            return publishedItemIds.includes(itemId)
              ? undefined
              : NEXT_PUBLISH_TEXT;
          } catch (error) {
            if (asAppError(error)?.code !== "VALIDATION_ERROR") throw error;
            return NEXT_PUBLISH_TEXT;
          }
        },
      };
    },
  }),
  webflow_create_collection_item: websiteWrite({
    description:
      "Suggest a new draft CMS item, such as a blog post, in one collection of the user's connected Webflow site. Read an existing item with webflow_list_collection_items first to get the field slugs. Rich text fields take HTML. It is never published by this.",
    inputSchema: z.object({
      collectionId: id,
      name: line.min(1),
      slug: line.min(1),
      fields: z
        .record(z.string(), body)
        .default({})
        .describe("Other text fields, by field slug."),
    }),
    async prepare(call, site, { collectionId, name, slug, fields }) {
      await requireSiteCollection(call, site.id, collectionId);
      // `fields` could name these two again. The card shows what is sent.
      const fieldData: Record<string, string> = { name, slug };
      Object.assign(fieldData, fields, { name, slug });
      return {
        preview: {
          title: "Create a draft item",
          url: site.url,
          effect: WebsiteChangeEffect.Draft,
          changes: requireChanges(
            Object.entries(fieldData).map(([label, after]) => ({
              label,
              after,
              html: isHtml(after),
            })),
          ),
        },
        async apply() {
          await run(call, "data_cms_tool", "create_collection_items", {
            collection_id: collectionId,
            request: {
              items: [{ isDraft: true, fieldData }],
            },
          });
          return undefined;
        },
      };
    },
  }),
  webflow_update_image_alt: websiteWrite({
    description:
      "Suggest new alt text for one image in the user's connected Webflow asset library. Get IDs from webflow_audit_alt_text.",
    inputSchema: z.object({ assetId: id, altText: line }),
    async prepare(call, site, { assetId, altText }) {
      const asset = assetSchema.parse(
        await run(call, "data_assets_tool", "get_asset", {
          asset_id: assetId,
        }),
      );
      if (asset.siteId !== site.id)
        throw new AppError(
          "NOT_FOUND",
          "That image isn't on the connected site.",
        );
      return {
        preview: {
          title: "Update image alt text",
          url: asset.hostedUrl,
          effect: WebsiteChangeEffect.NextPublish,
          changes: requireChanges([
            {
              label: "Alt text",
              before: asset.altText ?? undefined,
              after: altText,
            },
          ]),
        },
        async apply() {
          await run(call, "data_assets_tool", "update_asset", {
            asset_id: assetId,
            alt_text: altText,
          });
          return undefined;
        },
      };
    },
  }),
};
