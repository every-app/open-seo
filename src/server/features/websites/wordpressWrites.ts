import { capitalize, isDefined, isEmpty, pickBy } from "remeda";
import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import { WebsiteChangeEffect } from "@/shared/websites";
import { websiteWrite, type WebsiteAdapter } from "./websiteAdapter";
import { replaceOnce, requireChanges } from "./websiteEdits";
import {
  contentType,
  execute,
  executeApproved,
  getItem,
  requireAbility,
} from "./wordpressApi";

const line = z.string().trim().max(500);
const body = z.string().max(200_000);
const seoFields = {
  seoTitle: line.optional().describe("The title tag."),
  metaDescription: line.optional(),
};

const mediaSchema = z.object({
  data: z.object({ alt_text: z.string(), source_url: z.string() }),
});

/** WordPress.com's own names for the title tag and meta description. */
function seoMeta(seoTitle?: string, metaDescription?: string) {
  const meta = pickBy(
    {
      jetpack_seo_html_title: seoTitle,
      advanced_seo_description: metaDescription,
    },
    isDefined,
  );
  return isEmpty(meta) ? {} : { meta };
}

export const wordpressWrites: WebsiteAdapter["writes"] = {
  wordpress_update_content: websiteWrite({
    description:
      "Suggest a change to one page or post on the user's connected WordPress site: title, slug, excerpt, title tag, meta description, passages of its content, or publishing a draft. Send only what changes. Read it with wordpress_get_content first. Each edit replaces one exact passage of the saved block markup, so keep the blocks around it intact.",
    inputSchema: z.object({
      type: contentType,
      id: z.int().positive(),
      title: line.min(1).optional(),
      slug: line.min(1).optional(),
      excerpt: z.string().max(5000).optional(),
      ...seoFields,
      edits: z
        .array(
          z.object({
            find: body
              .min(1)
              .describe("An exact passage that appears once in the content."),
            replace: body,
          }),
        )
        .max(20)
        .default([]),
      publish: z.boolean().default(false).describe("Publish a draft."),
    }),
    async prepare(call, site, { type, id, edits, publish, ...fields }) {
      const ability = `wpcom-mcp/${type}s-update`;
      const [item] = await Promise.all([
        getItem(call, site.id, type, id),
        requireAbility(call, ability, site.id),
      ]);
      for (const field of ["seoTitle", "metaDescription"] as const)
        if (fields[field] !== undefined && item[field] === undefined)
          throw new AppError(
            "VALIDATION_ERROR",
            "This site doesn't let WordPress.com save SEO titles or descriptions. Give the user the text to paste into their SEO plugin.",
          );
      const content = edits.reduce(
        (text, { find, replace }) => replaceOnce(text, find, replace),
        item.content,
      );
      const changing = (field: keyof typeof fields, label: string) =>
        fields[field] === undefined
          ? []
          : [{ label, before: item[field], after: fields[field] }];
      const publishing = publish && item.status !== "publish";
      const isDraft = ["draft", "pending"].includes(item.status);
      if (publishing && !isDraft)
        throw new AppError(
          "VALIDATION_ERROR",
          `Only a draft can be published from here, and this ${type}'s status is ${item.status}.`,
        );
      const live = publishing || item.status === "publish";
      return {
        preview: {
          title: `Update ${isDraft && !publishing ? "draft " : ""}“${item.title}”`,
          url: item.link,
          effect: live ? WebsiteChangeEffect.Live : WebsiteChangeEffect.Draft,
          savedAt: publishing ? item.modified : undefined,
          changes: requireChanges([
            ...changing("title", "Title"),
            ...changing("slug", "Slug"),
            ...changing("seoTitle", "SEO title"),
            ...changing("metaDescription", "Meta description"),
            ...changing("excerpt", "Excerpt"),
            ...edits.map(({ find, replace }) => ({
              label: "Content",
              before: find,
              after: replace,
              html: true,
            })),
            ...(publishing
              ? [
                  {
                    label: "Status",
                    before: capitalize(item.status),
                    after: "Published",
                  },
                ]
              : []),
          ]),
        },
        apply: () => {
          const { seoTitle, metaDescription, ...own } = fields;
          return executeApproved(
            call,
            ability,
            {
              id,
              ...own,
              ...(edits.length ? { content } : {}),
              ...seoMeta(seoTitle, metaDescription),
              ...(publishing ? { status: "publish" } : {}),
            },
            site.id,
          );
        },
      };
    },
  }),
  wordpress_create_draft: websiteWrite({
    description:
      "Suggest a new draft page or post on the user's connected WordPress site. Write the content as Gutenberg block markup. It is never published by this.",
    inputSchema: z.object({
      type: contentType,
      title: line.min(1),
      content: body.min(1),
      slug: line.min(1).optional(),
      excerpt: z.string().max(5000).optional(),
      ...seoFields,
    }),
    async prepare(call, site, input) {
      const { type, seoTitle, metaDescription, ...fields } = input;
      const ability = `wpcom-mcp/${type}s-create`;
      await requireAbility(call, ability, site.id);
      return {
        preview: {
          title: `Create a draft ${type}`,
          url: site.url,
          effect: WebsiteChangeEffect.Draft,
          changes: requireChanges([
            { label: "Title", after: input.title },
            { label: "Slug", after: input.slug },
            { label: "SEO title", after: seoTitle },
            { label: "Meta description", after: metaDescription },
            { label: "Excerpt", after: input.excerpt },
            { label: "Content", after: input.content, html: true },
          ]),
        },
        apply: () =>
          executeApproved(
            call,
            ability,
            {
              ...fields,
              ...seoMeta(seoTitle, metaDescription),
              status: "draft",
            },
            site.id,
          ),
      };
    },
  }),
  wordpress_update_image_alt: websiteWrite({
    description:
      "Suggest new alt text for one image in the user's connected WordPress media library. Pages that already show the image keep their own copy of the alt text, so change those with wordpress_update_content.",
    inputSchema: z.object({ id: z.int().positive(), altText: line }),
    async prepare(call, site, { id, altText }) {
      const ability = "wpcom-mcp/media-update";
      const [text] = await Promise.all([
        execute(
          call,
          "wpcom-mcp/media-get",
          { id, context: "edit", include_fields: ["alt_text", "source_url"] },
          site.id,
        ),
        requireAbility(call, ability, site.id),
      ]);
      const image = mediaSchema.parse(JSON.parse(text)).data;
      return {
        preview: {
          title: "Update image alt text",
          url: image.source_url,
          effect: WebsiteChangeEffect.Live,
          changes: requireChanges([
            { label: "Alt text", before: image.alt_text, after: altText },
          ]),
        },
        apply: () =>
          executeApproved(call, ability, { id, alt_text: altText }, site.id),
      };
    },
  }),
};
