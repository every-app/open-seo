import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { enrichPersonTool, searchPeopleTool } from "./people-research-tools";
import {
  getWebsiteStyleguideTool,
  researchWebTool,
  searchCompaniesTool,
} from "./web-insights-tools";
import { makeToolContext, textContent } from "./tool-test-support";

const mocks = vi.hoisted(() => ({
  contextFetch: vi.fn<typeof fetch>(),
  getContextFetch: vi.fn(),
  isHosted: vi.fn(),
  authMode: vi.fn(),
  reserve: vi.fn(),
  settle: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: {}, waitUntil: vi.fn() }));

vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: { getAccessibleProject: async () => ({ id: "project_1" }) },
}));

vi.mock("@/server/lib/provider-access", () => ({
  getContextFetch: mocks.getContextFetch,
}));

vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: mocks.isHosted,
  getOptionalEnvValue: mocks.authMode,
}));

vi.mock("@/server/billing/subscription", () => ({
  getOrCreateOrganizationCustomer: async () => ({ id: "org_123" }),
  reserveUsageCredits: mocks.reserve,
  settleUsageCredits: mocks.settle,
}));

const toolContext = makeToolContext();
const hold = { lockId: "lock_1" };

function contextResponse(body: Record<string, unknown>, status = 200) {
  return Response.json(
    { key_metadata: { credits_consumed: 1 }, ...body },
    { status },
  );
}

function sentBody(): unknown {
  const body = mocks.contextFetch.mock.calls[0]?.[1]?.body;
  return typeof body === "string" ? JSON.parse(body) : body;
}

beforeEach(() => {
  mocks.getContextFetch.mockResolvedValue(mocks.contextFetch);
  mocks.isHosted.mockResolvedValue(true);
  mocks.authMode.mockResolvedValue(undefined);
  mocks.reserve.mockResolvedValue({ holds: [hold], refusedCalls: [] });
  mocks.settle.mockResolvedValue(undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("company, people, styleguide, and web answer tools", () => {
  it("search_companies holds fast-mode credits and formats matching companies", async () => {
    mocks.contextFetch.mockResolvedValue(
      contextResponse({
        results: [
          {
            name: "Acme",
            domain: "acme.com",
            description: "B2B analytics",
            industries: ["Software"],
            headquarters: { city: "Austin", region: "TX", country_code: "US" },
            employees: { min: 50, max: 200 },
          },
        ],
        next_cursor: "cur_2",
        key_metadata: { credits_consumed: 2 },
      }),
    );

    const result = await searchCompaniesTool.handler(
      {
        projectId: "project_1",
        query: "companies like stripe.com",
        countries: ["us"],
      },
      toolContext,
    );

    expect(mocks.reserve).toHaveBeenCalledWith(
      expect.objectContaining({
        callCredits: [3],
        creditFeature: "web_research",
      }),
    );
    expect(sentBody()).toEqual({
      query: "companies like stripe.com",
      mode: "fast",
      filters: { countries: ["US"] },
      tags: ["org_123"],
    });
    expect(textContent(result)).toContain("acme.com");
    expect(result.structuredContent).toMatchObject({ nextCursor: "cur_2" });
  });

  it("search_companies accepts omitted next_cursor and null collections", async () => {
    mocks.contextFetch.mockResolvedValue(
      contextResponse({
        results: [
          {
            name: "Acme",
            domain: "acme.com",
            industries: null,
            stock_symbols: null,
            socials: null,
          },
        ],
        key_metadata: { credits_consumed: 2 },
      }),
    );

    const result = await searchCompaniesTool.handler(
      { projectId: "project_1", query: "acme" },
      toolContext,
    );

    expect(result.structuredContent).toMatchObject({
      companies: [{ name: "Acme", industries: [], socials: {} }],
      nextCursor: null,
    });
  });

  it("search_people supports explicit employer filters, omitted next_cursor, and long cursors", async () => {
    await expect(
      searchPeopleTool.handler(
        {
          projectId: "project_1",
          query: "SEO editors",
          companyDomains: ["example.com"],
        },
        toolContext,
      ),
    ).rejects.toThrow("not both");
    expect(mocks.reserve).not.toHaveBeenCalled();

    expect(
      z.object(searchPeopleTool.config.inputSchema).safeParse({
        projectId: "project_1",
        query: "SEO editors",
        cursor: "c".repeat(500),
      }).success,
    ).toBe(true);

    mocks.contextFetch.mockResolvedValue(
      contextResponse({
        results: [
          {
            name: "Jane Doe",
            profiles: ["https://linkedin.com/in/janedoe"],
            role: {
              title: "Managing Editor",
              company: { name: "Example", domain: "example.com" },
            },
          },
        ],
        key_metadata: { credits_consumed: 10 },
      }),
    );

    const result = await searchPeopleTool.handler(
      {
        projectId: "project_1",
        companyDomains: ["example.com"],
        titles: ["editor"],
      },
      toolContext,
    );

    expect(sentBody()).toEqual({
      type: "explicit",
      titles: ["editor"],
      company_domains: ["example.com"],
      tags: ["org_123"],
    });
    expect(textContent(result)).toContain("Jane Doe");
    expect(result.structuredContent).toMatchObject({ nextCursor: null });
  });

  it("enrich_person maps education institution.name and nullable role fields", async () => {
    mocks.contextFetch.mockResolvedValue(
      contextResponse({
        match: {
          status: "candidate",
          score: 92,
          person: {
            name: { full: "Jane Doe" },
            email: null,
            bio: null,
            current_role: {
              title: "VP of Marketing",
              organization: { name: "Acme", domain: null },
              start_date: { year: 2023 },
              end_date: null,
            },
            education: [
              {
                institution: { name: "MIT", domain: "mit.edu" },
                degree: "BS",
                field_of_study: null,
              },
            ],
          },
        },
        key_metadata: { credits_consumed: 20 },
      }),
    );

    const result = await enrichPersonTool.handler(
      {
        projectId: "project_1",
        socialUrls: ["https://linkedin.com/in/janedoe"],
      },
      toolContext,
    );

    expect(result.structuredContent).toMatchObject({
      found: true,
      score: 92,
      person: {
        name: "Jane Doe",
        currentRole: {
          title: "VP of Marketing",
          companyName: "Acme",
          companyDomain: null,
          endYear: null,
        },
        education: [{ school: "MIT", degree: "BS", fieldOfStudy: null }],
      },
    });
  });

  it("enrich_person refuses private socialUrls and settles not_found for free", async () => {
    await expect(
      enrichPersonTool.handler(
        { projectId: "project_1", socialUrls: ["http://127.0.0.1/profile"] },
        toolContext,
      ),
    ).rejects.toThrow("public http or https URL");
    expect(mocks.reserve).not.toHaveBeenCalled();

    mocks.contextFetch.mockResolvedValue(
      contextResponse({
        match: { status: "not_found", score: null, person: null },
        key_metadata: { credits_consumed: 0 },
      }),
    );

    const result = await enrichPersonTool.handler(
      {
        projectId: "project_1",
        socialUrls: ["https://linkedin.com/in/nobody"],
      },
      toolContext,
    );

    expect(mocks.reserve).toHaveBeenCalledWith(
      expect.objectContaining({
        callCredits: [24],
        creditFeature: "web_research",
      }),
    );
    expect(mocks.settle).toHaveBeenCalledWith(
      expect.objectContaining({ costs: [] }),
    );
    expect(result.structuredContent).toMatchObject({ found: false });
  });

  it("get_website_styleguide refuses private directUrl and returns extracted design tokens", async () => {
    await expect(
      getWebsiteStyleguideTool.handler(
        { projectId: "project_1", directUrl: "http://169.254.169.254/latest" },
        toolContext,
      ),
    ).rejects.toThrow("public http or https URL");
    expect(mocks.reserve).not.toHaveBeenCalled();

    mocks.contextFetch.mockResolvedValue(
      contextResponse({
        domain: "stripe.com",
        finalDOMState: "loaded",
        styleguide: {
          mode: "light",
          colors: { accent: "#635bff", background: "#ffffff", text: "#0a2540" },
          typography: { headings: { h1: { fontFamily: "Sohne" } } },
        },
        key_metadata: { credits_consumed: 10 },
      }),
    );

    const result = await getWebsiteStyleguideTool.handler(
      { projectId: "project_1", domain: "stripe.com" },
      toolContext,
    );

    expect(mocks.reserve).toHaveBeenCalledWith(
      expect.objectContaining({
        callCredits: [12],
        creditFeature: "web_research",
      }),
    );
    expect(result.structuredContent).toMatchObject({
      domain: "stripe.com",
      colors: { accent: "#635bff" },
    });
  });

  it("research_web defaults to fast mode (12 credits) and returns sourced answers", async () => {
    mocks.contextFetch.mockResolvedValue(
      contextResponse({
        partial: false,
        json_content: { tools: [{ name: "OpenSEO", price: "$10/mo" }] },
        sources: ["https://openseo.so/pricing"],
        key_metadata: { credits_consumed: 10 },
      }),
    );

    const result = await researchWebTool.handler(
      {
        projectId: "project_1",
        task: "Compare OpenSEO pricing",
        jsonFormat: { tools: [{ name: "", price: "" }] },
        sources: ["openseo.so"],
      },
      toolContext,
    );

    expect(mocks.reserve).toHaveBeenCalledWith(
      expect.objectContaining({
        callCredits: [12],
        creditFeature: "web_research",
      }),
    );
    expect(sentBody()).toMatchObject({
      task: "Compare OpenSEO pricing",
      mode: "fast",
      json_format: { tools: [{ name: "", price: "" }] },
      controls: { sources: ["openseo.so"] },
      tags: ["org_123"],
    });
    expect(result.structuredContent).toMatchObject({
      answer: { tools: [{ name: "OpenSEO", price: "$10/mo" }] },
      sources: ["https://openseo.so/pricing"],
    });
  });
});
