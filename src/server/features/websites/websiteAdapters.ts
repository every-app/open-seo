import { WebsiteProvider } from "@/shared/websites";
import { webflow } from "./webflow";
import type { WebsiteAdapter } from "./websiteAdapter";
import { wordpress } from "./wordpress";

export const WEBSITE_ADAPTERS: Record<WebsiteProvider, WebsiteAdapter> = {
  [WebsiteProvider.WordPress]: wordpress,
  [WebsiteProvider.Webflow]: webflow,
};
