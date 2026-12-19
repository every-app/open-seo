import { z } from "zod";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import {
  clip,
  deadline,
  meteredContextCall,
  parseContextResponse,
  WEB_RESEARCH_ERROR,
  publicDomain,
} from "@/server/lib/context/metered-call";
import { contextPricing } from "@/server/lib/context/pricing";
import { AppError } from "@/server/lib/errors";

// --- search_news ---

export const NEWS_MAX_LIMIT = 30;

const newsResponseSchema = z.object({
  data: z.array(
    z.object({
      url: z.string(),
      title: z.string(),
      description: z.string().nullish(),
      published_at: z.string().nullish(),
      type: z.string(),
      source: z.object({ name: z.string(), domain: z.string() }),
    }),
  ),
  next_cursor: z.string().nullish(),
});

export type SearchNewsInput = {
  query?: string;
  companyName?: string;
  domain?: string;
  sortBy?: "newest" | "relevance";
  from?: string;
  to?: string;
  limit: number;
  cursor?: string;
};

function newsSearchBy(input: SearchNewsInput) {
  const given = [input.query, input.companyName, input.domain].filter(Boolean);
  if (given.length !== 1) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Pass exactly one of query, companyName or domain.",
    );
  }
  if (input.query) return { type: "natural_language", query: input.query };
  return {
    type: "entity",
    entity: input.companyName
      ? { type: "name", name: input.companyName }
      : { type: "domain", domain: publicDomain(input.domain ?? "") },
  };
}

function epochMs(date: string | undefined, endOfDay: boolean) {
  if (!date) return undefined;
  const ms = Date.parse(
    `${date}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`,
  );
  if (
    !Number.isFinite(ms) ||
    new Date(ms).toISOString().slice(0, 10) !== date
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Invalid date "${date}". Use a real YYYY-MM-DD date.`,
    );
  }
  return ms;
}

export async function searchNews(
  customer: BillingCustomerContext,
  input: SearchNewsInput,
) {
  const searchBy = newsSearchBy(input);
  const from = epochMs(input.from, false);
  const to = epochMs(input.to, true);
  if (from !== undefined && to !== undefined && from > to) {
    throw new AppError(
      "VALIDATION_ERROR",
      "The `from` date must be on or before the `to` date.",
    );
  }
  const { timeoutMs } = deadline(30_000);
  const json = await meteredContextCall(
    customer,
    {
      path: "/news/search",
      method: "POST",
      timeoutMs,
      body: {
        searchBy,
        // Natural-language searches are always ordered by relevance.
        ...(input.sortBy &&
          searchBy.type === "entity" && { sortBy: { type: input.sortBy } }),
        ...((from !== undefined || to !== undefined) && {
          filterBy: { date: { from, to } },
        }),
        limit: input.limit,
        cursor: input.cursor,
      },
    },
    contextPricing.news(input),
    WEB_RESEARCH_ERROR.newsNotFound,
  );
  const data = parseContextResponse("/news/search", newsResponseSchema, json);
  return {
    articles: data.data.map((article) => ({
      publishedAt: article.published_at ?? null,
      publisher: article.source.name,
      publisherDomain: article.source.domain,
      type: article.type,
      title: article.title,
      url: article.url,
      summary: article.description ? clip(article.description, 400).text : null,
    })),
    nextCursor: data.next_cursor ?? null,
  };
}

// --- get_brand_profile ---

const brandResponseSchema = z.object({
  brand: z.object({
    domain: z.string().nullish(),
    title: z.string().nullish(),
    description: z.string().nullish(),
    slogan: z.string().nullish(),
    colors: z
      .array(
        z.object({
          hex: z.string().nullish(),
          name: z.string().nullish(),
        }),
      )
      .nullish(),
    logos: z
      .array(
        z.object({
          url: z.string().nullish(),
          mode: z.string().nullish(),
          type: z.string().nullish(),
        }),
      )
      .nullish(),
    socials: z
      .array(
        z.object({
          type: z.string().nullish(),
          url: z.string().nullish(),
        }),
      )
      .nullish(),
    address: z
      .object({
        city: z.string().nullish(),
        state_province: z.string().nullish(),
        country: z.string().nullish(),
      })
      .nullish(),
    employees: z.object({ range: z.string().nullish() }).nullish(),
    industries: z
      .object({
        eic: z
          .array(
            z.object({
              industry: z.string().nullish(),
              subindustry: z.string().nullish(),
            }),
          )
          .nullish(),
      })
      .nullish(),
    links: z.record(z.string(), z.string().nullish()).nullish(),
    email: z.string().nullish(),
    phone: z.string().nullish(),
  }),
});

export type BrandProfileInput = {
  domain?: string;
  name?: string;
  country?: string;
};

export async function getBrandProfile(
  customer: BillingCustomerContext,
  input: BrandProfileInput,
) {
  if (Boolean(input.domain) === Boolean(input.name)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Pass exactly one of domain or name.",
    );
  }
  const lookup = input.domain
    ? { type: "by_domain", domain: publicDomain(input.domain) }
    : {
        type: "by_name",
        name: input.name,
        ...(input.country && { country: input.country.toLowerCase() }),
      };
  const { timeoutMs, timeoutOpts } = deadline(45_000);
  const json = await meteredContextCall(
    customer,
    {
      path: "/brand/retrieve",
      method: "POST",
      timeoutMs,
      body: { ...lookup, timeoutOpts },
    },
    contextPricing.brand(),
    WEB_RESEARCH_ERROR.brandNotFound,
  );
  const { brand } = parseContextResponse(
    "/brand/retrieve",
    brandResponseSchema,
    json,
  );
  const address = brand.address;
  return {
    domain: brand.domain ?? null,
    name: brand.title ?? null,
    description: brand.description ?? null,
    slogan: brand.slogan ?? null,
    industries: (brand.industries?.eic ?? [])
      .map((entry) =>
        [entry.industry, entry.subindustry].filter(Boolean).join(" / "),
      )
      .filter(Boolean),
    employees: brand.employees?.range ?? null,
    location: address
      ? [address.city, address.state_province, address.country]
          .filter(Boolean)
          .join(", ") || null
      : null,
    email: brand.email ?? null,
    phone: brand.phone ?? null,
    socials: (brand.socials ?? []).flatMap((social) =>
      social.type && social.url ? [{ type: social.type, url: social.url }] : [],
    ),
    links: Object.fromEntries(
      Object.entries(brand.links ?? {}).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    ),
    colors: (brand.colors ?? []).flatMap((color) =>
      color.hex ? [color.hex] : [],
    ),
    logos: (brand.logos ?? [])
      .flatMap((logo) =>
        logo.url
          ? [
              {
                url: logo.url,
                mode: logo.mode ?? null,
                type: logo.type ?? null,
              },
            ]
          : [],
      )
      .slice(0, 3),
  };
}
