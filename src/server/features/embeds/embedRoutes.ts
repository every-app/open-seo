import { AppError } from "@/server/lib/errors";
import { env } from "cloudflare:workers";
import { keys } from "remeda";
import { z } from "zod";
import { EmbedService } from "@/server/features/embeds/EmbedService";
import {
  EMBED_PAGE_ELEMENT_ID,
  enabledWidgets,
  type EmbedPage,
  type EmbedWidget,
} from "@/shared/embeds";
import { embedReads } from "./embedReads";

const DEAD_LINK_BODY = "This OpenSEO embed link isn't active.";

/**
 * Framable by any site: the page and its data are read-only, so there is no
 * action to trick a viewer into, and agencies frame it from their own
 * white-label domains. The bundle is the one script, allowed by nonce.
 */
const embedCsp = (nonce: string) =>
  [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    "style-src 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
    "frame-ancestors *",
  ].join("; ");

const PUBLIC_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

function deadLink() {
  return new Response(DEAD_LINK_BODY, {
    status: 404,
    headers: {
      ...PUBLIC_HEADERS,
      "Content-Type": "text/plain; charset=utf-8",
      // Shown inside the dashboard that frames it, not as a refused frame.
      "Content-Security-Policy": "default-src 'none'; frame-ancestors *",
    },
  });
}

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: PUBLIC_HEADERS });
}

export async function renderEmbedPage(
  token: string,
  requested: EmbedWidget[] | undefined,
) {
  const link = await EmbedService.resolveToken(token);
  if (!link) return deadLink();
  const allowed = enabledWidgets(token);
  const widgets = requested ?? allowed;
  if (!widgets.length || widgets.some((widget) => !allowed.includes(widget)))
    return deadLink();
  const { default: html } = await import("virtual:openseo-mcp-widget");
  const nonce = crypto.randomUUID();
  const page: EmbedPage = { token, widgets, domain: link.domain };
  // JSON in a data block: `<` is escaped so no value can close the tag.
  const config = `<script type="application/json" id="${EMBED_PAGE_ELEMENT_ID}">${JSON.stringify(page).replaceAll("<", "\\u003c")}</script>`;
  const body = html
    .replace("<script>", `<script nonce="${nonce}">`)
    .replace('<div id="root"></div>', `${config}<div id="root"></div>`);
  return new Response(body, {
    headers: {
      ...PUBLIC_HEADERS,
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": embedCsp(nonce),
    },
  });
}

const requestSchema = z.object({
  query: z.enum(keys(embedReads)),
  input: z.record(z.string(), z.unknown()),
});

export async function runEmbedCall(token: string, request: Request) {
  const link = await EmbedService.resolveToken(token);
  if (!link) return deadLink();

  // Search Console calls go to Google on the project's connection, so one
  // link can't be used to spend its quota.
  const limiter = env.EMBED_RATE_LIMIT;
  if (limiter && !(await limiter.limit({ key: token })).success)
    return jsonResponse(
      { error: "Too many requests. Wait a minute, then refresh." },
      429,
    );

  const call = requestSchema.safeParse(await request.json().catch(() => null));
  if (!call.success)
    return jsonResponse({ error: "Invalid report request." }, 400);
  const read = embedReads[call.data.query];
  if (!enabledWidgets(token).includes(read.widget)) return deadLink();
  try {
    const result = read.run(link, call.data.input);
    if (!result) return jsonResponse({ error: "Invalid report filters." }, 400);
    return jsonResponse(await result, 200);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND")
      return deadLink();
    return jsonResponse(
      { error: "Couldn’t load this report. Try again." },
      502,
    );
  }
}
