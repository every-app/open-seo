import { z } from "zod";
import { websiteRead, type WebsiteAdapter } from "./websiteAdapter";
import {
  getSitePage,
  listCollections,
  requireSiteCollection,
  run,
  webflowId as id,
} from "./webflowApi";
import { webflowWrites } from "./webflowWrites";

const offset = z.int().min(0).default(0);

const sitesSchema = z.object({
  sites: z.array(
    z.object({
      id: z.string(),
      displayName: z.string(),
      shortName: z.string(),
    }),
  ),
});

export const webflow: WebsiteAdapter = {
  async listSites(call) {
    const result = await run(call, "data_sites_read_tool", "list_sites", {});
    return sitesSchema.parse(result).sites.map((site) => ({
      id: site.id,
      name: site.displayName,
      url: `https://${site.shortName}.webflow.io`,
    }));
  },
  reads: {
    webflow_list_pages: websiteRead({
      title: "Listed Webflow pages",
      description:
        "List pages on the user's connected Webflow site: IDs, titles and slugs.",
      inputSchema: z.object({ offset }),
      run: async (call, siteId, input) =>
        JSON.stringify(
          await run(call, "data_pages_read_tool", "list_pages", {
            site_id: siteId,
            limit: 100,
            offset: input.offset,
          }),
        ),
    }),
    webflow_get_page: websiteRead({
      title: "Read Webflow page settings",
      description:
        "Read one page's title, meta description, Open Graph tags, slug and draft status on the user's connected Webflow site. Get IDs from webflow_list_pages.",
      inputSchema: z.object({ pageId: id }),
      run: async (call, siteId, { pageId }) =>
        JSON.stringify(await getSitePage(call, siteId, pageId)),
    }),
    webflow_get_page_content: websiteRead({
      title: "Read Webflow page content",
      description:
        "Read the elements and text of one page on the user's connected Webflow site, including unpublished changes. Get IDs from webflow_list_pages.",
      inputSchema: z.object({ pageId: id }),
      run: async (call, siteId, { pageId }) => {
        await getSitePage(call, siteId, pageId);
        return JSON.stringify(
          await run(
            call,
            "data_element_tool",
            "get_all_elements",
            {},
            { siteId, pageId },
          ),
        );
      },
    }),
    webflow_audit_page_settings: websiteRead({
      title: "Checked Webflow page settings",
      description:
        "Find pages missing a meta title, meta description or schema markup across the user's connected Webflow site.",
      inputSchema: z.object({}),
      run: async (call, siteId) =>
        JSON.stringify(
          await run(call, "audit_tools", "audit_page_settings", {
            site_id: siteId,
          }),
        ),
    }),
    webflow_audit_alt_text: websiteRead({
      title: "Checked Webflow image alt text",
      description:
        "Find images missing alt text in the user's connected Webflow asset library.",
      inputSchema: z.object({}),
      run: async (call, siteId) =>
        JSON.stringify(
          await run(call, "audit_tools", "audit_asset_alt_text", {
            site_id: siteId,
          }),
        ),
    }),
    webflow_list_collections: websiteRead({
      title: "Listed Webflow collections",
      description:
        "List the CMS collections, such as blog posts, on the user's connected Webflow site with their IDs.",
      inputSchema: z.object({}),
      run: async (call, siteId) =>
        JSON.stringify(await listCollections(call, siteId)),
    }),
    webflow_list_collection_items: websiteRead({
      title: "Read Webflow collection items",
      description:
        "Read items, such as blog posts, in one CMS collection of the user's connected Webflow site, including drafts. Get IDs from webflow_list_collections.",
      inputSchema: z.object({
        collectionId: id,
        limit: z.int().min(1).max(100).default(20),
        offset,
      }),
      run: async (call, siteId, { collectionId, limit, offset: skip }) => {
        await requireSiteCollection(call, siteId, collectionId);
        return JSON.stringify(
          await run(call, "data_cms_tool", "list_collection_items", {
            collection_id: collectionId,
            request: { limit, offset: skip },
          }),
        );
      },
    }),
  },
  writes: webflowWrites,
};
