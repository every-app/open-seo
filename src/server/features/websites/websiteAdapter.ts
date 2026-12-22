import type { z } from "zod";
import type { WebsiteChangePreview } from "@/shared/websites";
import type { CallWebsiteTool } from "./websiteClient";

export type WebsiteSite = {
  id: string;
  name: string;
  url: string | null;
  /** Why the provider won't let agents use this site, in its own words. */
  problem?: string;
};

/** The one site a connection may use. */
export type ConnectedSite = { id: string; url: string };

/**
 * One thing the agent can read. Its input never names a site: `run` gets the
 * connection's site and must keep the read inside it.
 */
type WebsiteRead = {
  title: string;
  description: string;
  inputSchema: z.ZodObject;
  run: (
    call: CallWebsiteTool,
    siteId: string,
    input: unknown,
  ) => Promise<string>;
};

/**
 * One change the agent can suggest. `prepare` only reads: it returns what the
 * member is shown, and the `apply` that makes exactly that change. It runs once
 * for the card and again after Apply, so a page edited in between is noticed.
 */
type WebsiteWrite = {
  description: string;
  inputSchema: z.ZodObject;
  prepare: (
    call: CallWebsiteTool,
    site: ConnectedSite,
    input: unknown,
  ) => Promise<PreparedChange>;
};

export type PreparedChange = {
  preview: WebsiteChangePreview;
  /** Returns a note when the provider saved something else than asked. */
  apply: () => Promise<string | undefined>;
};

/** `reads` and `writes` are keyed by the agent's tool names. */
export type WebsiteAdapter = {
  listSites: (call: CallWebsiteTool) => Promise<WebsiteSite[]>;
  reads: Record<string, WebsiteRead>;
  writes: Record<string, WebsiteWrite>;
};

/** Validates the input before the call, and types it for `run`. */
export function websiteRead<S extends z.ZodObject>(read: {
  title: string;
  description: string;
  inputSchema: S;
  run: (
    call: CallWebsiteTool,
    siteId: string,
    input: z.infer<S>,
  ) => Promise<string>;
}): WebsiteRead {
  return {
    ...read,
    run: (call, siteId, input) =>
      read.run(call, siteId, read.inputSchema.parse(input)),
  };
}

/** Validates the input before anything is read, and types it for `prepare`. */
export function websiteWrite<S extends z.ZodObject>(write: {
  description: string;
  inputSchema: S;
  prepare: (
    call: CallWebsiteTool,
    site: ConnectedSite,
    input: z.infer<S>,
  ) => Promise<PreparedChange>;
}): WebsiteWrite {
  return {
    ...write,
    prepare: (call, site, input) =>
      write.prepare(call, site, write.inputSchema.parse(input)),
  };
}
