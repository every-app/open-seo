import { z } from "zod";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import {
  deadline,
  meteredContextCall,
  parseContextResponse,
  WEB_RESEARCH_ERROR,
  publicDomain,
  publicUrl,
} from "@/server/lib/context/metered-call";
import { contextPricing } from "@/server/lib/context/pricing";
import { AppError } from "@/server/lib/errors";

// Website styleguides and sourced web research answers via Context.

const MAX_ANSWER_FORMAT_CHARS = 16_000;

// --- get_website_styleguide ---

const styleguideResponseSchema = z.object({
  finalDOMState: z.string().nullish(),
  domain: z.string().nullish(),
  styleguide: z
    .object({
      mode: z.string().nullish(),
      colors: z
        .object({
          accent: z.string().nullish(),
          background: z.string().nullish(),
          text: z.string().nullish(),
        })
        .nullish(),
      typography: z.record(z.string(), z.unknown()).nullish(),
      elementSpacing: z.record(z.string(), z.unknown()).nullish(),
      shadows: z.record(z.string(), z.unknown()).nullish(),
      fontLinks: z.record(z.string(), z.unknown()).nullish(),
      components: z.record(z.string(), z.unknown()).nullish(),
    })
    .nullish(),
});

export type WebsiteStyleguideInput = {
  domain?: string;
  directUrl?: string;
  colorScheme?: "light" | "dark";
};

export async function getWebsiteStyleguide(
  customer: BillingCustomerContext,
  input: WebsiteStyleguideInput,
) {
  if (Boolean(input.domain) === Boolean(input.directUrl)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Pass exactly one of domain or directUrl.",
    );
  }
  const { timeoutMs, timeoutOpts } = deadline(60_000);
  const query: Record<string, string> = {
    "timeoutOpts[milliseconds]": String(timeoutOpts.milliseconds),
    "timeoutOpts[behavior]": timeoutOpts.behavior,
  };
  if (input.domain) query.domain = publicDomain(input.domain);
  else query.directUrl = publicUrl(input.directUrl ?? "");
  if (input.colorScheme) query.colorScheme = input.colorScheme;
  const json = await meteredContextCall(
    customer,
    {
      path: "/web/styleguide",
      timeoutMs,
      query,
    },
    contextPricing.styleguide(),
    WEB_RESEARCH_ERROR.styleguideNotFound,
  );
  const data = parseContextResponse(
    "/web/styleguide",
    styleguideResponseSchema,
    json,
  );
  if (!data.styleguide) {
    throw new AppError("NOT_FOUND", WEB_RESEARCH_ERROR.styleguideNotFound);
  }
  return {
    domain: data.domain ?? input.domain ?? null,
    finalDomState: data.finalDOMState ?? null,
    mode: data.styleguide.mode ?? null,
    colors: {
      accent: data.styleguide.colors?.accent ?? null,
      background: data.styleguide.colors?.background ?? null,
      text: data.styleguide.colors?.text ?? null,
    },
    typography: data.styleguide.typography ?? null,
    elementSpacing: data.styleguide.elementSpacing ?? null,
    shadows: data.styleguide.shadows ?? null,
    fontLinks: data.styleguide.fontLinks ?? null,
    components: data.styleguide.components ?? null,
  };
}

// --- research_web ---

const webAnswersResponseSchema = z.object({
  partial: z.boolean().nullish(),
  json_content: z.record(z.string(), z.unknown()),
  sources: z.array(z.string()).nullish(),
});

export type ResearchWebInput = {
  task: string;
  mode: "fast" | "ultra";
  jsonFormat?: Record<string, unknown>;
  sources?: string[];
  excludeSources?: string[];
};

export async function researchWeb(
  customer: BillingCustomerContext,
  input: ResearchWebInput,
) {
  if (
    input.jsonFormat &&
    JSON.stringify(input.jsonFormat).length > MAX_ANSWER_FORMAT_CHARS
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      `jsonFormat must be ${MAX_ANSWER_FORMAT_CHARS.toLocaleString("en-US")} characters or fewer.`,
    );
  }
  const controls: Record<string, unknown> = {};
  if (input.sources?.length) controls.sources = input.sources;
  if (input.excludeSources?.length) {
    controls.excludeSources = input.excludeSources;
  }
  const { timeoutMs, timeoutOpts } = deadline(
    input.mode === "ultra" ? 110_000 : 55_000,
  );
  const json = await meteredContextCall(
    customer,
    {
      path: "/web/answers",
      method: "POST",
      timeoutMs,
      body: {
        task: input.task,
        mode: input.mode,
        ...(input.jsonFormat && { json_format: input.jsonFormat }),
        ...(Object.keys(controls).length > 0 && { controls }),
        timeoutOpts,
      },
    },
    contextPricing.answers({ mode: input.mode }),
    WEB_RESEARCH_ERROR.answerNotFound,
  );
  const data = parseContextResponse(
    "/web/answers",
    webAnswersResponseSchema,
    json,
  );
  return {
    partial: Boolean(data.partial),
    answer: data.json_content,
    sources: data.sources ?? [],
  };
}
