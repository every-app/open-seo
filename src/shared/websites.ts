import { z } from "zod";

/** Website builders the in-app agent can read through their MCP servers. */
export enum WebsiteProvider {
  WordPress = "wordpress",
  Webflow = "webflow",
}

export const WEBSITE_PROVIDER_NAMES: Record<WebsiteProvider, string> = {
  [WebsiteProvider.WordPress]: "WordPress",
  [WebsiteProvider.Webflow]: "Webflow",
};

export enum WebsiteConnectionStatus {
  /** The provider no longer accepts the saved sign-in. */
  NeedsSignIn = "needs_sign_in",
  /** Signed in, but the project's site isn't chosen yet. */
  NeedsSite = "needs_site",
  Connected = "connected",
}

/** Why a sign-in came back without a connection. */
export enum WebsiteConnectError {
  Denied = "denied",
  Failed = "failed",
}

export enum WebsiteChangeStatus {
  Pending = "pending",
  Applying = "applying",
  Applied = "applied",
  Declined = "declined",
  /** Not applied. The site is unchanged. */
  Failed = "failed",
  /** Sent, but the provider never said whether it saved. */
  Unconfirmed = "unconfirmed",
}

/** When visitors see an applied change. */
export enum WebsiteChangeEffect {
  Live = "live",
  /** Saved on something visitors can't see. */
  Draft = "draft",
  /** Saved in the website builder until the member next publishes the site. */
  NextPublish = "next_publish",
}

/** Only Webflow holds saved changes back like this. */
export const NEXT_PUBLISH_TEXT = "Goes live when you next publish in Webflow";

/** What the member is shown before they apply a change, and all it does. */
export const websiteChangePreviewSchema = z.object({
  title: z.string(),
  /** The page that changes, or the site when the page is new. */
  url: z.string(),
  effect: z.enum(WebsiteChangeEffect),
  /** When a page was last saved, for a change that publishes all of it. */
  savedAt: z.string().optional(),
  /** `before` is empty for something new, `after` for something removed. */
  changes: z.array(
    z.object({
      label: z.string(),
      before: z.string().optional(),
      after: z.string().optional(),
      /** The values are HTML, so the card shows how they read on a page. */
      html: z.boolean().optional(),
    }),
  ),
});
export type WebsiteChangePreview = z.infer<typeof websiteChangePreviewSchema>;

export type WebsiteChange = WebsiteChangePreview & {
  id: string;
  provider: WebsiteProvider;
  status: WebsiteChangeStatus;
  /** Why it wasn't applied, or what the provider saved differently. */
  message: string | null;
};
