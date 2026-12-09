import { z } from "zod";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import {
  clip,
  deadline,
  meteredContextCall,
  parseContextResponse,
  WEB_RESEARCH_ERROR,
  publicDomain,
  publicUrl,
} from "@/server/lib/context/metered-call";
import { contextPricing } from "@/server/lib/context/pricing";
import { AppError } from "@/server/lib/errors";

// --- search_people ---

export const PEOPLE_SENIORITIES = [
  "internship",
  "entry_level",
  "associate",
  "mid_senior_level",
  "director",
  "executive",
] as const;

export type PeopleSeniority = (typeof PEOPLE_SENIORITIES)[number];

const peopleSearchResponseSchema = z.object({
  results: z.array(
    z.object({
      name: z.string().nullish(),
      description: z.string().nullish(),
      profiles: z.array(z.string()).nullish(),
      location: z
        .object({
          city: z.string().nullish(),
          region: z.string().nullish(),
          country_code: z.string().nullish(),
        })
        .nullish(),
      role: z
        .object({
          title: z.string().nullish(),
          seniority: z.string().nullish(),
          functions: z.array(z.string()).nullish(),
          started_on: z.string().nullish(),
          company: z
            .object({
              name: z.string().nullish(),
              domain: z.string().nullish(),
            })
            .nullish(),
        })
        .nullish(),
      years_of_experience: z.number().nullish(),
      is_founder: z.boolean().nullish(),
      skills: z.array(z.string()).nullish(),
      schools: z.array(z.string()).nullish(),
      match: z.object({ confidence: z.number().nullish() }).nullish(),
    }),
  ),
  next_cursor: z.string().nullish(),
});

export type SearchPeopleInput = {
  query?: string;
  mode: "fast" | "ultra";
  countries?: string[];
  yearsOfExperienceMin?: number;
  yearsOfExperienceMax?: number;
  titles?: string[];
  seniorities?: PeopleSeniority[];
  companyDomains?: string[];
  excludedCompanyDomains?: string[];
  skills?: string[];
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

function peopleSearchBody(input: SearchPeopleInput): {
  body: Record<string, unknown>;
  mode: "fast" | "ultra";
} {
  const hasExplicit = Boolean(
    input.titles?.length ||
    input.seniorities?.length ||
    input.companyDomains?.length ||
    input.excludedCompanyDomains?.length ||
    input.skills?.length,
  );
  if (input.query) {
    if (hasExplicit) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Pass either query (plain-language search) or exact filters (titles, seniorities, companyDomains, excludedCompanyDomains, skills), not both.",
      );
    }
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
    if (input.yearsOfExperienceMin !== undefined) {
      filters.years_of_experience_min = input.yearsOfExperienceMin;
    }
    if (input.yearsOfExperienceMax !== undefined) {
      filters.years_of_experience_max = input.yearsOfExperienceMax;
    }
    return {
      mode: input.mode,
      body: {
        type: "semantic",
        query: input.query,
        mode: input.mode,
        ...(Object.keys(filters).length > 0 && { filters }),
        ...(input.cursor && { cursor: input.cursor }),
      },
    };
  }
  const hasAnyFilter =
    hasExplicit ||
    Boolean(input.countries?.length) ||
    input.yearsOfExperienceMin !== undefined ||
    input.yearsOfExperienceMax !== undefined;
  if (!hasAnyFilter) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Pass a query or at least one filter (such as companyDomains, titles, seniorities, skills, or countries).",
    );
  }
  return {
    // Explicit searches always cost fast-mode credits (10 Context credits).
    mode: "fast",
    body: {
      type: "explicit",
      ...(input.titles?.length && { titles: input.titles }),
      ...(input.seniorities?.length && { seniorities: input.seniorities }),
      ...(input.skills?.length && { skills: input.skills }),
      ...(input.countries?.length && {
        countries: input.countries.map((code) => code.toUpperCase()),
      }),
      ...(input.companyDomains?.length && {
        company_domains: input.companyDomains.map((d) => publicDomain(d)),
      }),
      ...(input.excludedCompanyDomains?.length && {
        excluded_company_domains: input.excludedCompanyDomains.map((d) =>
          publicDomain(d),
        ),
      }),
      ...(input.yearsOfExperienceMin !== undefined && {
        years_of_experience_min: input.yearsOfExperienceMin,
      }),
      ...(input.yearsOfExperienceMax !== undefined && {
        years_of_experience_max: input.yearsOfExperienceMax,
      }),
      ...(input.cursor && { cursor: input.cursor }),
    },
  };
}

export async function searchPeople(
  customer: BillingCustomerContext,
  input: SearchPeopleInput,
) {
  const { body, mode } = peopleSearchBody(input);
  const { timeoutMs } = deadline(mode === "ultra" ? 50_000 : 30_000);
  const json = await meteredContextCall(
    customer,
    { path: "/people/search", method: "POST", timeoutMs, body },
    contextPricing.peopleSearch({ mode }),
    WEB_RESEARCH_ERROR.personNotFound,
  );
  const data = parseContextResponse(
    "/people/search",
    peopleSearchResponseSchema,
    json,
  );
  return {
    people: data.results.map((person) => ({
      name: person.name ?? null,
      title: person.role?.title ?? null,
      seniority: person.role?.seniority ?? null,
      companyName: person.role?.company?.name ?? null,
      companyDomain: person.role?.company?.domain ?? null,
      location: formatLocation(person.location),
      yearsOfExperience: person.years_of_experience ?? null,
      isFounder: person.is_founder ?? null,
      profiles: person.profiles ?? [],
      skills: (person.skills ?? []).slice(0, 10),
      schools: (person.schools ?? []).slice(0, 5),
      description: person.description
        ? clip(person.description, 240).text
        : null,
      matchConfidence: person.match?.confidence ?? null,
    })),
    nextCursor: data.next_cursor ?? null,
  };
}

// --- enrich_person ---

const roleSchema = z.object({
  title: z.string().nullish(),
  organization: z
    .object({
      name: z.string().nullish(),
      domain: z.string().nullish(),
    })
    .nullish(),
  location: z.string().nullish(),
  start_date: z.object({ year: z.number().nullish() }).nullish(),
  end_date: z.object({ year: z.number().nullish() }).nullish(),
});

const enrichedPersonSchema = z.object({
  name: z
    .object({
      full: z.string().nullish(),
      first: z.string().nullish(),
      last: z.string().nullish(),
    })
    .nullish(),
  email: z.string().nullish(),
  bio: z.string().nullish(),
  location: z
    .object({
      display: z.string().nullish(),
      city: z.string().nullish(),
      region: z.string().nullish(),
      country: z.string().nullish(),
    })
    .nullish(),
  social_urls: z.array(z.string()).nullish(),
  website_urls: z.array(z.string()).nullish(),
  current_role: roleSchema.nullish(),
  experience: z.array(roleSchema).nullish(),
  education: z
    .array(
      z.object({
        institution: z
          .object({
            name: z.string().nullish(),
            domain: z.string().nullish(),
          })
          .nullish(),
        degree: z.string().nullish(),
        field_of_study: z.string().nullish(),
      }),
    )
    .nullish(),
  skills: z.array(z.string()).nullish(),
});

const personEnrichResponseSchema = z.object({
  partial: z.boolean().nullish(),
  match: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("not_found"),
      score: z.null().optional(),
      person: z.null().optional(),
    }),
    z.object({
      status: z.literal("candidate"),
      score: z.number(),
      person: enrichedPersonSchema,
    }),
  ]),
});

export type EnrichPersonInput = {
  socialUrls?: string[];
  email?: string;
  firstName?: string;
  lastName?: string;
  companyName?: string;
  companyDomain?: string;
  city?: string;
  region?: string;
  country?: string;
};

function formatRole(role: z.infer<typeof roleSchema>) {
  return {
    title: role.title ?? null,
    companyName: role.organization?.name ?? null,
    companyDomain: role.organization?.domain ?? null,
    location: role.location ?? null,
    startYear: role.start_date?.year ?? null,
    endYear: role.end_date?.year ?? null,
  };
}

function buildEnrichBody(
  input: EnrichPersonInput,
  timeoutOpts: { milliseconds: number; behavior: string },
) {
  const socialUrls = input.socialUrls?.map((url) => publicUrl(url));
  const hasName = Boolean(input.firstName && input.lastName);
  const hasCompany = Boolean(input.companyName || input.companyDomain);
  const hasLocation = Boolean(input.city || input.region || input.country);
  if (
    !socialUrls?.length &&
    !input.email &&
    !(hasName && (hasCompany || hasLocation))
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Pass socialUrls, a work email, or both firstName and lastName with company or location clues.",
    );
  }
  const body: Record<string, unknown> = { timeoutOpts };
  if (socialUrls?.length) body.social_urls = socialUrls;
  if (input.email) body.email = input.email.trim();
  if (input.firstName || input.lastName) {
    body.name = {
      ...(input.firstName && { first: input.firstName }),
      ...(input.lastName && { last: input.lastName }),
    };
  }
  if (hasCompany) {
    body.company = {
      ...(input.companyName && { name: input.companyName }),
      ...(input.companyDomain && { domain: publicDomain(input.companyDomain) }),
    };
  }
  if (hasLocation) {
    body.location = {
      ...(input.city && { city: input.city }),
      ...(input.region && { region: input.region }),
      ...(input.country && { country: input.country }),
    };
  }
  return body;
}

function formatEnrichedPerson(p: z.infer<typeof enrichedPersonSchema>) {
  const fullName =
    p.name?.full ||
    [p.name?.first, p.name?.last].filter(Boolean).join(" ") ||
    null;
  const location =
    p.location?.display ||
    [p.location?.city, p.location?.region, p.location?.country]
      .filter(Boolean)
      .join(", ") ||
    null;
  return {
    name: fullName,
    email: p.email ?? null,
    bio: p.bio ? clip(p.bio, 400).text : null,
    location,
    currentRole: p.current_role ? formatRole(p.current_role) : null,
    socialUrls: p.social_urls ?? [],
    websiteUrls: p.website_urls ?? [],
    experience: (p.experience ?? []).slice(0, 8).map(formatRole),
    education: (p.education ?? []).slice(0, 5).map((edu) => ({
      school: edu.institution?.name ?? null,
      degree: edu.degree ?? null,
      fieldOfStudy: edu.field_of_study ?? null,
    })),
    skills: (p.skills ?? []).slice(0, 15),
  };
}

export async function enrichPerson(
  customer: BillingCustomerContext,
  input: EnrichPersonInput,
) {
  const { timeoutMs, timeoutOpts } = deadline(45_000);
  const body = buildEnrichBody(input, timeoutOpts);
  const json = await meteredContextCall(
    customer,
    { path: "/people/enrich", method: "POST", timeoutMs, body },
    contextPricing.peopleEnrich(),
    WEB_RESEARCH_ERROR.personNotFound,
  );
  const data = parseContextResponse(
    "/people/enrich",
    personEnrichResponseSchema,
    json,
  );
  if (data.match.status === "not_found") {
    return {
      found: false as const,
      partial: Boolean(data.partial),
      score: null,
      person: null,
    };
  }
  return {
    found: true as const,
    partial: Boolean(data.partial),
    score: data.match.score,
    person: formatEnrichedPerson(data.match.person),
  };
}
