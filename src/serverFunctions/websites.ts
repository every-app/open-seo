import { waitUntil } from "cloudflare:workers";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import type { AgentOwner } from "@/server/features/agent/access";
import { WebsiteConnectionService } from "@/server/features/websites/WebsiteConnectionService";
import { WebsiteChangeService } from "@/server/features/websites/WebsiteChangeService";
import { startWebsiteSignIn } from "@/server/features/websites/websiteOAuth";
import { captureServerEvent } from "@/server/lib/posthog";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { WebsiteChangeStatus, WebsiteProvider } from "@/shared/websites";

// Each connection belongs to the member who made it, like their agent chat,
// so anyone who can open the project manages their own.
const projectSchema = z.object({ projectId: z.string().min(1) });
const providerSchema = projectSchema.extend({
  provider: z.enum(WebsiteProvider),
});

function record(owner: AgentOwner, event: string, provider: WebsiteProvider) {
  waitUntil(
    captureServerEvent({
      distinctId: owner.userId,
      organizationId: owner.organizationId,
      event,
      properties: { project_id: owner.projectId, provider },
    }),
  );
}

/** Null while Website management is off for this member. */
export const getWebsiteConnections = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectSchema)
  .handler(({ context }) => WebsiteConnectionService.list(context));

export const signInToWebsite = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(providerSchema)
  .handler(({ context, data }) =>
    startWebsiteSignIn(context, data.provider, getRequest()),
  );

export const listWebsiteSites = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(providerSchema)
  .handler(({ context, data }) =>
    WebsiteConnectionService.listSites(context, data.provider),
  );

export const chooseWebsiteSite = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(providerSchema.extend({ siteId: z.string().min(1) }))
  .handler(async ({ context, data }) => {
    await WebsiteConnectionService.chooseSite(
      context,
      data.provider,
      data.siteId,
    );
    record(context, "website:connect", data.provider);
  });

export const disconnectWebsite = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(providerSchema)
  .handler(async ({ context, data }) => {
    await WebsiteConnectionService.disconnect(context, data.provider);
    record(context, "website:disconnect", data.provider);
  });

const changeSchema = projectSchema.extend({ id: z.uuid() });

/** A change the agent suggested in this member's chat. */
export const getWebsiteChange = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(changeSchema)
  .handler(({ context, data }) => WebsiteChangeService.get(context, data.id));

export const decideWebsiteChange = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(changeSchema.extend({ approve: z.boolean() }))
  .handler(async ({ context, data }) => {
    // Finishes, and records the outcome, even if the member closes the page.
    const work = WebsiteChangeService.decide(context, data.id, data.approve);
    waitUntil(work.catch(() => undefined));
    const change = await work;
    const event = {
      [WebsiteChangeStatus.Applied]: "website:change_applied",
      [WebsiteChangeStatus.Declined]: "website:change_declined",
      [WebsiteChangeStatus.Failed]: "website:change_failed",
      [WebsiteChangeStatus.Unconfirmed]: "website:change_unconfirmed",
      // Not sent, so it can be applied again.
      [WebsiteChangeStatus.Pending]: "website:change_not_sent",
      // Another tab is applying it, and records how that ends.
      [WebsiteChangeStatus.Applying]: null,
    }[change.status];
    if (event) record(context, event, change.provider);
    return change;
  });
