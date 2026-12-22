import { WebsiteProvider } from "@/shared/websites";

/** Each provider's hosted MCP server. Fixed, so a token only ever goes there. */
export const WEBSITE_SERVERS: Record<
  WebsiteProvider,
  { url: string; revokeUrl: string; scope?: string }
> = {
  [WebsiteProvider.WordPress]: {
    url: "https://public-api.wordpress.com/wpcom/v2/mcp/v1",
    revokeUrl: "https://public-api.wordpress.com/oauth2-1/revoke",
    // The narrowest one that can read a page. WordPress.com's MCP guide shows
    // `auth`, but its server then refuses pages, posts and media.
    scope: "global",
  },
  [WebsiteProvider.Webflow]: {
    url: "https://mcp.webflow.com/mcp",
    revokeUrl: "https://mcp.webflow.com/oauth/token",
  },
};
