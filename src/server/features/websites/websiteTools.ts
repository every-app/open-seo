import { tool, type ToolSet } from "ai";
import { z, type ZodObject } from "zod";
import type { AgentOwner } from "@/server/features/agent/access";
import type { AgentTool } from "@/server/features/agent/tools";
import type { Activity } from "@/types/schemas/agent";
import { AppError, asAppError } from "@/server/lib/errors";
import {
  WEBSITE_PROVIDER_NAMES,
  type WebsiteProvider,
} from "@/shared/websites";
import { WebsiteChangeService } from "./WebsiteChangeService";
import {
  WebsiteConnectionRepository,
  type WebsiteConnection,
} from "./WebsiteConnectionRepository";
import { WebsiteConnectionService } from "./WebsiteConnectionService";
import { withWebsiteClient } from "./websiteClient";
import { WEBSITE_ADAPTERS } from "./websiteAdapters";

// A page's markup can run to megabytes, and every later model call resends it.
const MAX_RESULT_CHARS = 24_000;
const partSchema = z.object({
  startAt: z
    .int()
    .min(0)
    .default(0)
    .describe("Where to start in a long result that was cut off."),
});

type ConnectedWebsite = WebsiteConnection & { siteId: string };

/** Reads the connection again, so a disconnect takes effect mid-answer. */
async function currentConnection(
  owner: AgentOwner,
  { provider, siteId }: ConnectedWebsite,
): Promise<ConnectedWebsite> {
  await WebsiteConnectionService.requireEnabled(owner);
  const connection = await WebsiteConnectionRepository.get(owner, provider);
  if (connection?.siteId !== siteId)
    throw new AppError("NOT_FOUND", "This website is no longer connected.");
  return { ...connection, siteId };
}

async function readSite(
  connection: ConnectedWebsite,
  read: (typeof WEBSITE_ADAPTERS)[WebsiteProvider]["reads"][string],
  input: unknown,
) {
  const text = await withWebsiteClient(connection, (call) =>
    read.run(call, connection.siteId, input),
  );
  const { startAt } = partSchema.parse(input);
  const end = startAt + MAX_RESULT_CHARS;
  return text.length > end
    ? `${text.slice(startAt, end)}\n[Cut off here. To read on, repeat the call with startAt ${end}.]`
    : text.slice(startAt);
}

/**
 * Tools for the sites this member connected to the project. The ones that
 * change something only put a card in the reply. The member applies it.
 */
export async function createWebsiteTools(owner: AgentOwner, turnId: string) {
  const tools: ToolSet = {};
  const actions = new Map<string, AgentTool>();
  const sites: { provider: string; url: string | null }[] = [];
  const enabled = await WebsiteConnectionService.isEnabled(owner);
  if (!enabled) return { enabled, tools, actions, sites, changes: [] };

  function add(
    name: string,
    {
      description,
      inputSchema,
    }: { description: string; inputSchema: ZodObject },
    action: Omit<AgentTool, "run">,
    run: (input: unknown, item: Activity) => Promise<string>,
  ) {
    tools[name] = tool({ description, inputSchema, deferLoading: true });
    actions.set(name, {
      ...action,
      async run(input, _context, item) {
        try {
          return { text: await run(input, item), images: [] };
        } catch (error) {
          item.failed = true;
          return {
            text:
              asAppError(error)?.message ??
              "The website couldn't be read. Do not retry this call automatically.",
            images: [],
          };
        }
      },
    });
  }

  const [connections, changes] = await Promise.all([
    WebsiteConnectionRepository.list(owner),
    WebsiteChangeService.listRecent(owner),
  ]);
  for (const { siteId, ...connection } of connections) {
    if (!siteId || !connection.encryptedGrant) continue;
    const { provider, siteName, siteUrl } = connection;
    const site = { ...connection, siteId };
    const detail = () => siteName ?? undefined;
    sites.push({ provider: WEBSITE_PROVIDER_NAMES[provider], url: siteUrl });
    const { reads, writes } = WEBSITE_ADAPTERS[provider];
    for (const [name, read] of Object.entries(reads))
      add(
        name,
        {
          description: read.description,
          inputSchema: read.inputSchema.extend(partSchema.shape),
        },
        { title: read.title, detail },
        async (input) =>
          readSite(await currentConnection(owner, site), read, input),
      );
    for (const [name, write] of Object.entries(writes))
      add(
        name,
        write,
        {
          title: `Suggested a ${WEBSITE_PROVIDER_NAMES[provider]} change`,
          detail,
        },
        async (input, item) => {
          item.websiteChangeId = await WebsiteChangeService.suggest(
            turnId,
            await currentConnection(owner, site),
            name,
            input,
          );
          return "Nothing has changed yet. Your reply now ends with a card showing this change, and the user applies or declines it there. Don't repeat the values or ask for approval in text.";
        },
      );
  }
  return {
    enabled,
    tools,
    actions,
    sites,
    changes: changes.map(({ title, url, changes: rows, status, message }) => ({
      title,
      url,
      fields: rows.map(({ label }) => label),
      status,
      message,
    })),
  };
}
