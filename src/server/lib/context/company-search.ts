import { z } from "zod";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import {
  clip,
  deadline,
  meteredContextCall,
  WEB_RESEARCH_ERROR,
} from "@/server/lib/context/metered-call";
import { contextPricing } from "@/server/lib/context/pricing";
import { AppError } from "@/server/lib/errors";

const companySearchResponseSchema = z.object({
  results: z.array(
    z.object({
      name: z.string(),
      domain: z.string(),
      description: z.string().nullable().optional(),
      organization_type: z.string().nullable().optional(),
      operating_status: z.string().nullable().optional(),
      founded_year: z.number().nullable().optional(),
      industries: z.array(z.string()).optional(),
      stock_symbols: z.array(z.string()).optional(),
      headquarters: z
        .object({
          city: z.string().nullable().optional(),
          region: z.string().nullable().optional(),
          country_code: z.string().nullable().optional(),
        })
        .nullable()
        .optional(),
      employees: z
        .object({
          count: z.number().nullable().optional(),
          min: z.number().nullable().optional(),
          max: z.number().nullable().optional(),
        })
        .nullable()
        .optional(),
      revenue: z
        .object({
          min_usd: z.number().nullable().optional(),
          max_usd: z.number().nullable().optional(),
        })
        .nullable()
        .optional(),
      funding: z
        .object({
          total_usd: z.number().nullable().optional(),
          round_count: z.number().nullable().optional(),
          latest_round: z
            .object({
              type: z.string().optional(),
              date: z.string().optional(),
              amount_usd: z.number().nullable().optional(),
            })
            .nullable()
            .optional(),
        })
        .nullable()
        .optional(),
      socials: z.record(z.string(), z.string().nullable()).optional(),
    }),
  ),
  next_cursor: z.string().nullable(),
});

export type SearchCompaniesInput = {
  query: string;
  mode: "fast" | "ultra";
  countries?: string[];
  employeesMin?: number;
  employeesMax?: number;
  cursor?: string;
};

function formatLocation(
  loc?: {
    city?: string | null;
    region?: string | null;
    country_code?: string | null;
  } | null,
) {
  if (!loc) return null;
  return (
    [loc.city, loc.region, loc.country_code].filter(Boolean).join(", ") || null
  );
}

function formatEmployees(
  emp?: {
    count?: number | null;
    min?: number | null;
    max?: number | null;
  } | null,
) {
  if (!emp) return null;
  if (emp.count != null) return String(emp.count);
  if (emp.min != null && emp.max != null) return `${emp.min}–${emp.max}`;
  if (emp.min != null) return `${emp.min}+`;
  if (emp.max != null) return `≤${emp.max}`;
  return null;
}

export async function searchCompanies(
  customer: BillingCustomerContext,
  input: SearchCompaniesInput,
) {
  if (input.mode === "fast" && input.query.length > 500) {
    throw new AppError(
      "VALIDATION_ERROR",
      'Query must be 500 characters or fewer in fast mode; use mode "ultra" for longer queries.',
    );
  }
  const filters: Record<string, unknown> = {};
  if (input.countries?.length) {
    filters.countries = input.countries.map((code) => code.toUpperCase());
  }
  if (input.employeesMin !== undefined) {
    filters.employees_min = input.employeesMin;
  }
  if (input.employeesMax !== undefined) {
    filters.employees_max = input.employeesMax;
  }
  const { timeoutMs } = deadline(input.mode === "ultra" ? 45_000 : 25_000);
  const json = await meteredContextCall(
    customer,
    {
      path: "/company/search",
      method: "POST",
      timeoutMs,
      body: {
        query: input.query,
        mode: input.mode,
        ...(Object.keys(filters).length > 0 && { filters }),
        ...(input.cursor && { cursor: input.cursor }),
      },
    },
    contextPricing.companySearch({ mode: input.mode }),
    WEB_RESEARCH_ERROR.companyNotFound,
  );
  const data = companySearchResponseSchema.parse(json);
  return {
    companies: data.results.map((company) => ({
      name: company.name,
      domain: company.domain,
      description: company.description
        ? clip(company.description, 300).text
        : null,
      industries: company.industries ?? [],
      headquarters: formatLocation(company.headquarters),
      employees: formatEmployees(company.employees),
      foundedYear: company.founded_year ?? null,
      organizationType: company.organization_type ?? null,
      operatingStatus: company.operating_status ?? null,
      revenueMinUsd: company.revenue?.min_usd ?? null,
      revenueMaxUsd: company.revenue?.max_usd ?? null,
      fundingTotalUsd: company.funding?.total_usd ?? null,
      latestRound: company.funding?.latest_round?.type ?? null,
      stockSymbols: company.stock_symbols ?? [],
      socials: Object.fromEntries(
        Object.entries(company.socials ?? {}).filter(
          (entry): entry is [string, string] => entry[1] !== null,
        ),
      ),
    })),
    nextCursor: data.next_cursor,
  };
}
