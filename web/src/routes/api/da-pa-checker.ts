import { createFileRoute } from "@tanstack/react-router";
import { parse } from "tldts";
import { z } from "zod";
import {
  chargeToolBudget,
  dataforseoKey,
  failureResponse,
  fetchDataforseoResult,
  guardToolRequest,
  jsonResponse,
  readCached,
  readToolBody,
  serviceUnavailable,
  writeCached,
} from "@/lib/free-tools/server";
import { freeTools } from "@/lib/free-tools/tool-pages";
import { reportPath } from "@/lib/seo-report/links";
import { sha256Hex } from "@/lib/seo-report/site";

const TOOL = freeTools["da-pa-checker"];
const CACHE_TTL_SECONDS = 86_400;

const requestSchema = z.object({
  target: z.string().trim().min(1).max(2048).transform(rankTargets),
  turnstileToken: z.string().max(4096).optional(),
});

const ranksSchema = z.object({
  items: z
    .array(
      z.object({
        target: z.string(),
        rank: z.int().min(0).max(100).nullish(),
      }),
    )
    .nullable(),
});

type Ranks = { domainRank: number | null; pageRank: number | null };

function rankTargets(input: string) {
  if (
    /[\s\\]/.test(input) ||
    !/^(?:https?:\/\/)?[^/:?#]+(?::\d+)?(?:[/?#]|$)/i.test(input)
  )
    return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    url.hash = "";
    // A private report link carries the access token in its path.
    if (
      decodeURIComponent(url.pathname).toLowerCase().startsWith(reportPath(""))
    )
      return null;
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  for (const key of url.searchParams.keys()) {
    if (
      /token|password|secret|signature|credential|session|^(auth|authorization|key|api[_-]?key|code|sig|email)$/i.test(
        key,
      )
    )
      return null;
  }

  const host = url.hostname.replace(/\.$/, "");
  const name = parse(host);
  if (
    !z.regexes.hostname.test(host) ||
    !name.domain ||
    !name.isIcann ||
    /\.(arpa|onion)$/.test(host)
  )
    return null;
  // Drop www only for the domain target and only if it is a subdomain.
  // In www.gov.uk, www is part of the registered domain.
  const domain = name.subdomain ? host.replace(/^www\./, "") : host;
  return { domain, page: url.href };
}

export const Route = createFileRoute("/api/da-pa-checker")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const body = await readToolBody(request);
        if (body instanceof Response) return body;
        const parsed = requestSchema.safeParse(body);
        if (!parsed.success || !parsed.data.target) {
          return jsonResponse(
            {
              error:
                "Enter a public domain or page URL without login details or private keys.",
            },
            400,
          );
        }
        const targets = parsed.data.target;
        const apiKey = dataforseoKey();
        if (!apiKey) return serviceUnavailable(TOOL.slug);
        const blocked = await guardToolRequest({
          tool: TOOL.slug,
          request,
          turnstileToken: parsed.data.turnstileToken,
        });
        if (blocked) return blocked;

        // Keep URLs out of the shared cache, including the cache key.
        const key = await sha256Hex(targets.page);
        const respond = (ranks: Ranks) =>
          jsonResponse({ ...targets, ...ranks }, 200, {
            "Cache-Control": "private, no-store",
          });
        const cached = await readCached<Ranks>(TOOL.slug, key);
        if (cached)
          return cached.ok
            ? respond(cached.data)
            : failureResponse(cached.error);

        const overBudget = await chargeToolBudget({
          tool: TOOL.slug,
          request,
          calls: 1,
        });
        if (overBudget) return overBudget;

        try {
          const raw = await fetchDataforseoResult(
            "/v3/backlinks/bulk_ranks/live",
            {
              targets: [targets.domain, targets.page],
              rank_scale: "one_hundred",
            },
            apiKey,
          );
          const items = raw && ranksSchema.parse(raw).items;
          const ranks = {
            domainRank:
              items?.find((item) => item.target === targets.domain)?.rank ??
              null,
            pageRank:
              items?.find((item) => item.target === targets.page)?.rank ?? null,
          };
          await writeCached(
            TOOL.slug,
            key,
            { ok: true, data: ranks },
            CACHE_TTL_SECONDS,
          );
          return respond(ranks);
        } catch {
          // Provider errors can include the submitted URL.
          console.error("DataForSEO Bulk Ranks lookup failed");
          const error = "Couldn’t load the ranks. Try again in a few minutes.";
          await writeCached(TOOL.slug, key, { ok: false, error }, 120);
          return failureResponse(error);
        }
      },
    },
  },
});
