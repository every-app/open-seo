import { z } from "zod";
import {
  websiteRead,
  type WebsiteAdapter,
  type WebsiteSite,
} from "./websiteAdapter";
import { contentType, execute, readItem } from "./wordpressApi";
import { wordpressWrites } from "./wordpressWrites";

const MAX_SITE_PAGES = 10;
const sitesSchema = z.object({
  sites: z.array(
    z.object({
      blog_id: z.number(),
      blogname: z.string(),
      site_url: z.string(),
      mcp_access: z
        .object({ site_tools_available: z.boolean(), message: z.string() })
        .optional(),
    }),
  ),
  pagination: z.object({ total_pages: z.number() }),
});

export const wordpress: WebsiteAdapter = {
  async listSites(call) {
    const sites: WebsiteSite[] = [];
    for (let page = 1; page <= MAX_SITE_PAGES; page++) {
      const result = sitesSchema.parse(
        JSON.parse(
          await execute(call, "wpcom/user-sites", { page, per_page: 100 }),
        ),
      );
      for (const site of result.sites)
        sites.push({
          id: String(site.blog_id),
          name: site.blogname || site.site_url,
          url: site.site_url,
          problem:
            site.mcp_access?.site_tools_available === false
              ? site.mcp_access.message
              : undefined,
        });
      if (page >= result.pagination.total_pages) break;
    }
    return sites;
  },
  reads: {
    wordpress_list_content: websiteRead({
      title: "Listed WordPress content",
      description:
        "List pages or posts on the user's connected WordPress site, including drafts: id, title, slug, status, link and modified date.",
      inputSchema: z.object({
        type: contentType,
        search: z.string().max(200).optional(),
        page: z.int().min(1).default(1),
      }),
      run: (call, siteId, { type, search, page }) =>
        execute(
          call,
          `wpcom-mcp/${type}s-list`,
          {
            search,
            page,
            per_page: 50,
            status: ["any"],
            include_fields: [
              "id",
              "title",
              "slug",
              "status",
              "link",
              "modified",
            ],
          },
          siteId,
        ),
    }),
    wordpress_get_content: websiteRead({
      title: "Read WordPress content",
      description:
        "Read one page or post on the user's connected WordPress site as it is saved, including its block markup, title tag, meta description and unpublished drafts. Get ids from wordpress_list_content.",
      inputSchema: z.object({ type: contentType, id: z.int().positive() }),
      run: (call, siteId, { type, id }) => readItem(call, siteId, type, id),
    }),
    wordpress_inspect_page: websiteRead({
      title: "Inspected WordPress page",
      description:
        "Inspect a page of the user's connected WordPress site as search engines get it: title tag, meta description, robots, canonical, social tags, JSON-LD types, headings, images missing alt text and broken links. Also reads /robots.txt and XML sitemaps.",
      inputSchema: z.object({
        // Never a full address, which could name another site.
        path: z
          .string()
          .max(2000)
          .regex(/^\/(?![/\\])/)
          .describe("A path on the site, such as /about/."),
      }),
      run: (call, siteId, { path }) =>
        execute(call, "wpcom/rendered-page-get", { url: path }, siteId),
    }),
    wordpress_list_media: websiteRead({
      title: "Listed WordPress media",
      description:
        "List images in the user's connected WordPress media library with their alt text and URLs.",
      inputSchema: z.object({
        search: z.string().max(200).optional(),
        page: z.int().min(1).default(1),
      }),
      run: (call, siteId, { search, page }) =>
        execute(
          call,
          "wpcom-mcp/media-list",
          {
            search,
            page,
            per_page: 50,
            media_type: ["image"],
            include_fields: ["id", "title", "alt_text", "source_url", "post"],
          },
          siteId,
        ),
    }),
    wordpress_get_seo_settings: websiteRead({
      title: "Read WordPress SEO settings",
      description:
        "Read the connected WordPress site's homepage meta description, title formats, homepage and permalink settings.",
      inputSchema: z.object({}),
      run: (call, siteId) =>
        execute(
          call,
          "wpcom/site-settings",
          {
            wpcom_site: siteId,
            // General settings include the admin's email address.
            include_general: false,
            include_seo: true,
            include_reading: true,
            include_permalinks: true,
          },
          siteId,
        ),
    }),
  },
  writes: wordpressWrites,
};
