import { z } from "zod";
import { WebResearchService } from "@/server/lib/context/web-research";
import { WEB_RESEARCH_QUOTES as quote } from "@/server/lib/context/pricing";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import {
  formatMcpTable,
  truncatedCell,
  type McpTableColumn,
} from "@/server/mcp/table";
import {
  UNTRUSTED,
  paidAnnotations,
} from "@/server/mcp/tools/web-research-shared";

const countryCode = z.string().regex(/^[A-Za-z]{2}$/);

// --- search_companies ---

const searchCompaniesInput = {
  projectId: projectIdSchema,
  query: z
    .string()
    .min(1)
    .max(5000)
    .describe(
      'Plain-language description of the companies to find (such as "solar startups in California that raised a Series B" or "companies like stripe.com"). Up to 500 chars in fast mode, 5000 in ultra.',
    ),
  mode: z
    .enum(["fast", "ultra"])
    .optional()
    .describe(
      `Search depth. \`fast\` (default, ~${quote.companySearchFast} credits) returns in ~2 seconds; \`ultra\` (~${quote.companySearchUltra} credits) checks each company against every criterion.`,
    ),
  countries: z
    .array(countryCode)
    .max(25)
    .optional()
    .describe(
      "Only return companies headquartered in these countries, as ISO 3166-1 alpha-2 codes such as `US`.",
    ),
  employeesMin: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Minimum headcount."),
  employeesMax: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Maximum headcount."),
  cursor: z
    .string()
    .min(1)
    .max(64)
    .optional()
    .describe(
      "Cursor from the previous page's `nextCursor`. Send the same query, mode, and filters with it.",
    ),
} as const;

const searchCompaniesOutput = z.looseObject({
  companies: z.array(
    z.looseObject({
      name: z.string(),
      domain: z.string(),
      description: z.string().nullable(),
      industries: z.array(z.string()),
      headquarters: z.string().nullable(),
      employees: z.string().nullable(),
      foundedYear: z.number().nullable(),
      organizationType: z.string().nullable(),
      operatingStatus: z.string().nullable(),
      revenueMinUsd: z.number().nullable(),
      revenueMaxUsd: z.number().nullable(),
      fundingTotalUsd: z.number().nullable(),
      latestRound: z.string().nullable(),
      stockSymbols: z.array(z.string()),
      socials: z.looseObject({}),
    }),
  ),
  nextCursor: z.string().nullable(),
  ...optionalMetaOutputSchema,
});

type CompanyRow = Awaited<
  ReturnType<typeof WebResearchService.searchCompanies>
>["companies"][number];

const COMPANY_COLUMNS: McpTableColumn<CompanyRow>[] = [
  { header: "name", value: (row) => row.name },
  { header: "domain", value: (row) => row.domain },
  { header: "hq", value: (row) => row.headquarters },
  { header: "employees", value: (row) => row.employees },
  {
    header: "industries",
    value: (row) => row.industries.slice(0, 2).join(", "),
    format: truncatedCell(60),
  },
  {
    header: "description",
    value: (row) => row.description,
    format: truncatedCell(120),
  },
];

export const searchCompaniesTool = {
  name: "search_companies",
  config: {
    title: "Search companies",
    description: `Find companies that match a plain-language description of their industry, location, headcount, founding year, technology, web traffic, or funding, or lookalikes such as "companies like stripe.com". Returns up to 10 companies per page with domain, description, industries, headquarters, headcount, revenue range, funding, and stock symbols. Follow nextCursor for more. Use get_brand_profile for one company's full brand profile, or search_people to find people at matching companies. Costs ~${quote.companySearchFast} credits per nonempty page in fast mode and ~${quote.companySearchUltra} in ultra mode; searches with no matches are free. ${UNTRUSTED}`,
    inputSchema: searchCompaniesInput,
    outputSchema: searchCompaniesOutput,
    annotations: paidAnnotations,
  },
  handler: withMcpProjectAuth(
    async (
      args: z.infer<z.ZodObject<typeof searchCompaniesInput>>,
      context,
    ) => {
      const result = await WebResearchService.searchCompanies(context.billing, {
        query: args.query,
        mode: args.mode ?? "fast",
        countries: args.countries,
        employeesMin: args.employeesMin,
        employeesMax: args.employeesMax,
        cursor: args.cursor,
      });
      const text =
        result.companies.length === 0
          ? "No matching companies found."
          : `${result.companies.length} companies:\n${formatMcpTable(result.companies, COMPANY_COLUMNS)}${result.nextCursor ? `\n\nMore companies: pass cursor "${result.nextCursor}".` : ""}`;
      return mcpResponse({
        text,
        meta: { projectId: args.projectId },
        structuredContent: result,
      });
    },
  ),
};

// --- get_website_styleguide ---

const getWebsiteStyleguideInput = {
  projectId: projectIdSchema,
  domain: z
    .string()
    .min(1)
    .max(253)
    .optional()
    .describe(
      "Domain to analyze, such as `stripe.com`. Provide either domain or directUrl, not both.",
    ),
  directUrl: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Exact page URL to analyze. Provide either domain or directUrl, not both.",
    ),
  colorScheme: z
    .enum(["light", "dark"])
    .optional()
    .describe("Emulate a light or dark color scheme."),
} as const;

const getWebsiteStyleguideOutput = z.looseObject({
  domain: z.string().nullable(),
  finalDomState: z.string().nullable(),
  mode: z.string().nullable(),
  colors: z.looseObject({
    accent: z.string().nullable(),
    background: z.string().nullable(),
    text: z.string().nullable(),
  }),
  typography: z.record(z.string(), z.unknown()).nullable(),
  elementSpacing: z.record(z.string(), z.unknown()).nullable(),
  shadows: z.record(z.string(), z.unknown()).nullable(),
  fontLinks: z.record(z.string(), z.unknown()).nullable(),
  components: z.record(z.string(), z.unknown()).nullable(),
  ...optionalMetaOutputSchema,
});

export const getWebsiteStyleguideTool = {
  name: "get_website_styleguide",
  config: {
    title: "Get a website's styleguide",
    description: `Extract a website's design system. Returns the normalized domain and a styleguide with the color mode, colors, typography, element spacing, shadows, font links, and component styles. Use this to reproduce a brand accurately in generated UI, design audits, or creative workflows. Costs ~${quote.styleguide} credits. ${UNTRUSTED}`,
    inputSchema: getWebsiteStyleguideInput,
    outputSchema: getWebsiteStyleguideOutput,
    annotations: paidAnnotations,
  },
  handler: withMcpProjectAuth(
    async (
      args: z.infer<z.ZodObject<typeof getWebsiteStyleguideInput>>,
      context,
    ) => {
      const style = await WebResearchService.getWebsiteStyleguide(
        context.billing,
        {
          domain: args.domain,
          directUrl: args.directUrl,
          colorScheme: args.colorScheme,
        },
      );
      const text = [
        `Styleguide: ${style.domain ?? args.directUrl ?? "unknown"}${style.mode ? ` (${style.mode} mode)` : ""}`,
        `Colors: accent=${style.colors.accent ?? "—"}, background=${style.colors.background ?? "—"}, text=${style.colors.text ?? "—"}`,
        style.typography
          ? `Typography:\n${JSON.stringify(style.typography, null, 2)}`
          : "",
        style.elementSpacing
          ? `Spacing: ${JSON.stringify(style.elementSpacing)}`
          : "",
        style.shadows ? `Shadows: ${JSON.stringify(style.shadows)}` : "",
        style.components
          ? `Components:\n${JSON.stringify(style.components, null, 2)}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      return mcpResponse({
        text,
        meta: { projectId: args.projectId },
        structuredContent: style,
      });
    },
  ),
};

// --- research_web ---

const researchWebInput = {
  projectId: projectIdSchema,
  task: z
    .string()
    .min(1)
    .max(2000)
    .describe(
      "What to research across the live web, in plain language, up to 2,000 characters. Include domains or URLs to focus the research.",
    ),
  mode: z
    .enum(["fast", "ultra"])
    .optional()
    .describe(
      `Research depth. \`fast\` (default, ~${quote.answersFast} credits) finishes quickly for focused questions; \`ultra\` (~${quote.answersUltra} credits) searches and reads more sources for deeper research.`,
    ),
  jsonFormat: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      'Example output object, not JSON Schema. Use placeholder values to declare types, for example `{"answer":"","sources":[""]}`. Up to 8 levels, 500 values, and 16,000 characters. Unknown values may be null.',
    ),
  sources: z
    .array(z.string().min(1))
    .max(20)
    .optional()
    .describe(
      "Only search, read, and cite these domains, sections, or page URL prefixes (such as `example.com/docs`).",
    ),
  excludeSources: z
    .array(z.string().min(1))
    .max(100)
    .optional()
    .describe("Never search, read, or cite these domains, sections, or pages."),
} as const;

const researchWebOutput = z.looseObject({
  partial: z.boolean(),
  answer: z.record(z.string(), z.unknown()),
  sources: z.array(z.string()),
  ...optionalMetaOutputSchema,
});

export const researchWebTool = {
  name: "research_web",
  config: {
    title: "Research a web question",
    description: `Research the live web and return a sourced answer in the exact JSON shape requested. Use fast (default) for focused questions that should finish quickly or ultra for deeper research. Use search_web when ranked links or snippets are enough, or scrape_page with jsonSchema when the source URL and extraction schema are already known. Costs ~${quote.answersFast} credits in fast mode and ~${quote.answersUltra} in ultra mode. ${UNTRUSTED}`,
    inputSchema: researchWebInput,
    outputSchema: researchWebOutput,
    annotations: paidAnnotations,
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof researchWebInput>>, context) => {
      const result = await WebResearchService.researchWeb(context.billing, {
        task: args.task,
        mode: args.mode ?? "fast",
        jsonFormat: args.jsonFormat,
        sources: args.sources,
        excludeSources: args.excludeSources,
      });
      const text = [
        `${result.partial ? "Partial answer:\n" : "Answer:\n"}${JSON.stringify(result.answer, null, 2)}`,
        result.sources.length
          ? `Sources (${result.sources.length}):\n${result.sources.join("\n")}`
          : "Sources: none",
      ].join("\n\n");
      return mcpResponse({
        text,
        meta: { projectId: args.projectId },
        structuredContent: result,
      });
    },
  ),
};
