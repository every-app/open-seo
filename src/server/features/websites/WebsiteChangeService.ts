import type { AgentOwner } from "@/server/features/agent/access";
import { AppError, asAppError, describeError } from "@/server/lib/errors";
import {
  WEBSITE_PROVIDER_NAMES,
  WebsiteChangeStatus,
  websiteChangePreviewSchema,
  type WebsiteChange,
  type WebsiteChangePreview,
} from "@/shared/websites";
import { WebsiteChangeRepository } from "./WebsiteChangeRepository";
import {
  WebsiteConnectionRepository,
  type WebsiteConnection,
} from "./WebsiteConnectionRepository";
import { WebsiteConnectionService } from "./WebsiteConnectionService";
import { WEBSITE_ADAPTERS } from "./websiteAdapters";
import { withWebsiteClient } from "./websiteClient";

type Row = NonNullable<Awaited<ReturnType<typeof WebsiteChangeRepository.get>>>;

// Longer than every request an apply can make. After this its Worker is gone.
const APPLY_LIMIT_MS = 5 * 60_000;

const unconfirmed = (row: Pick<Row, "provider">) =>
  `${WEBSITE_PROVIDER_NAMES[row.provider]} didn’t say whether this saved. Check your site before you ask for it again.`;

const savedPreview = (row: Pick<Row, "preview">) =>
  websiteChangePreviewSchema.parse(JSON.parse(row.preview));

function toChange(row: Row): WebsiteChange {
  const lost =
    row.status === WebsiteChangeStatus.Applying &&
    Date.parse(row.updatedAt) < Date.now() - APPLY_LIMIT_MS;
  return {
    ...savedPreview(row),
    id: row.id,
    provider: row.provider,
    status: lost ? WebsiteChangeStatus.Unconfirmed : row.status,
    message: lost ? unconfirmed(row) : row.message,
  };
}

/** Saves a change for the member to apply or decline. Only reads the site. */
async function suggest(
  turnId: string,
  connection: WebsiteConnection & { siteId: string },
  action: string,
  input: unknown,
) {
  const { provider, siteId, siteUrl } = connection;
  const { preview } = await withWebsiteClient(connection, (call) =>
    WEBSITE_ADAPTERS[provider].writes[action].prepare(
      call,
      { id: siteId, url: siteUrl ?? "" },
      input,
    ),
  );
  const id = crypto.randomUUID();
  await WebsiteChangeRepository.insert({
    id,
    turnId,
    provider,
    siteId,
    action,
    input: JSON.stringify(input),
    preview: JSON.stringify(preview),
    status: WebsiteChangeStatus.Pending,
    createdAt: new Date().toISOString(),
  });
  return id;
}

async function get(owner: AgentOwner, id: string) {
  const row = await WebsiteChangeRepository.get(owner, id);
  if (!row) throw new AppError("NOT_FOUND");
  return toChange(row);
}

async function listRecent(owner: AgentOwner) {
  return (await WebsiteChangeRepository.listRecent(owner, 10)).map(toChange);
}

/** What has to stay the same between the card and Apply. */
const agreed = ({ effect, savedAt, changes }: WebsiteChangePreview) =>
  JSON.stringify({ effect, savedAt, changes });

/** Makes the change exactly as the card showed it, or explains why not. */
async function apply(owner: AgentOwner, row: Row) {
  const { provider, siteId, action } = row;
  let sent = false;
  try {
    const connection = await WebsiteConnectionRepository.get(owner, provider);
    if (connection?.siteId !== siteId)
      throw new AppError(
        "VALIDATION_ERROR",
        `This ${WEBSITE_PROVIDER_NAMES[provider]} site is no longer connected.`,
      );
    const message = await withWebsiteClient(connection, async (call) => {
      const { preview, apply: send } = await WEBSITE_ADAPTERS[provider].writes[
        action
      ].prepare(
        call,
        { id: siteId, url: connection.siteUrl ?? "" },
        JSON.parse(row.input),
      );
      if (agreed(preview) !== agreed(savedPreview(row)))
        throw new AppError("CONFLICT");
      sent = true;
      return send();
    });
    return { status: WebsiteChangeStatus.Applied, message };
  } catch (error) {
    console.warn(
      `websites.apply-failed (${provider}): ${describeError(error)}`,
    );
    const known = asAppError(error);
    if (sent)
      // The provider's refusal is certain. Anything else isn't.
      return known?.code === "VALIDATION_ERROR"
        ? { status: WebsiteChangeStatus.Failed, message: known.message }
        : {
            status: WebsiteChangeStatus.Unconfirmed,
            message: unconfirmed(row),
          };
    // The passage is gone, or a value on the card is out of date.
    if (known?.code === "CONFLICT")
      return {
        status: WebsiteChangeStatus.Failed,
        message:
          "The page changed after this was suggested. Ask for the change again.",
      };
    // Nothing was sent, so the member can fix the cause and apply it again.
    return {
      status: WebsiteChangeStatus.Pending,
      message: known?.message ?? "This couldn’t be applied. Try again.",
    };
  }
}

/** The member's own click. Nothing else applies a change. */
async function decide(owner: AgentOwner, id: string, approve: boolean) {
  await WebsiteConnectionService.requireEnabled(owner);
  const row = await WebsiteChangeRepository.get(owner, id);
  if (!row) throw new AppError("NOT_FOUND");
  const claimed = await WebsiteChangeRepository.move(
    id,
    WebsiteChangeStatus.Pending,
    approve ? WebsiteChangeStatus.Applying : WebsiteChangeStatus.Declined,
  );
  // Another tab decided first: show what it chose.
  if (claimed && approve) {
    const { status, message } = await apply(owner, row);
    await WebsiteChangeRepository.move(
      id,
      WebsiteChangeStatus.Applying,
      status,
      message,
    );
  }
  return get(owner, id);
}

export const WebsiteChangeService = { suggest, get, listRecent, decide };
