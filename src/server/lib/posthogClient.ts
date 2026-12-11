import { z } from "zod";
import { publicFetch } from "@/server/lib/public-fetch";
import {
  AnalyticsApiError,
  AnalyticsMalformedResponseError,
  SelfHostedUnavailableError,
} from "@/server/lib/analyticsApiErrors";
import { screenSelfHostedOrigin } from "@/server/lib/selfHostedOrigin";
import { PosthogCloudHost } from "@/shared/analytics";
import { timeZoneSchema } from "@/types/schemas/schedule-time";

const PROVIDER_NAME = "PostHog";

// PostHog's query API stops a query at about 10 s on its side; past this the
// instance itself is stuck.
const POSTHOG_TIMEOUT_MS = 30_000;
const PROJECTS_PAGE_SIZE = 100;
const MAX_PROJECT_PAGES = 10;

const projectSchema = z.object({
  id: z.number().int(),
  name: z.string(),
});
const projectsPageSchema = z.object({
  results: z.array(projectSchema),
  next: z.string().nullable().optional(),
});
const projectDetailSchema = projectSchema.extend({
  timezone: timeZoneSchema,
});
const queryResponseSchema = z.object({
  columns: z.array(z.string()),
  results: z.array(z.array(z.unknown())),
});

export type PosthogProject = z.infer<typeof projectSchema>;
export type PosthogQueryRow = Record<string, unknown>;

export function isPosthogCloudHost(host: string): boolean {
  return Object.values<string>(PosthogCloudHost).includes(host);
}

/**
 * The origin requests go to: a cloud region as is, or a screened self-hosted
 * origin (see screenSelfHostedOrigin).
 */
export async function normalizePosthogHost(input: string): Promise<string> {
  const trimmed = input.trim().replace(/\/+$/, "");
  if (isPosthogCloudHost(trimmed)) return trimmed;
  return screenSelfHostedOrigin(trimmed, PROVIDER_NAME);
}

function retryAfterSeconds(response: Response): number | null {
  const value = Number(response.headers.get("retry-after"));
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * How requests authenticate: a personal API key sent as a bearer token, or an
 * Every App gateway's fetch, which puts the gateway's key on each call and
 * reaches PostHog Cloud only.
 */
export type PosthogAuth = { apiKey: string } | { gatewayFetch: typeof fetch };

export function createPosthogClient(input: {
  host: string;
  auth: PosthogAuth;
}) {
  async function request(path: string, init: RequestInit = {}) {
    // A self-hosted host is re-screened on every call: its DNS can change
    // after the connection was saved.
    const origin = await normalizePosthogHost(input.host);
    const headers = new Headers({ "Content-Type": "application/json" });
    let send: (url: string, init: RequestInit) => Promise<Response>;
    if ("apiKey" in input.auth) {
      headers.set("Authorization", `Bearer ${input.auth.apiKey}`);
      send = isPosthogCloudHost(origin) ? fetch : publicFetch;
    } else {
      if (!isPosthogCloudHost(origin))
        throw new SelfHostedUnavailableError(PROVIDER_NAME);
      send = input.auth.gatewayFetch;
    }
    const response = await send(`${origin}${path}`, {
      ...init,
      redirect: "manual",
      headers,
      signal: AbortSignal.timeout(POSTHOG_TIMEOUT_MS),
    });
    if (!response.ok) {
      // Drain the body so the connection is released; PostHog's error text
      // can echo the query, so it isn't passed on.
      await response.body?.cancel();
      throw new AnalyticsApiError(
        response.status,
        `PostHog answered ${response.status}.`,
        retryAfterSeconds(response),
      );
    }
    try {
      const body: unknown = await response.json();
      return body;
    } catch {
      throw new AnalyticsMalformedResponseError(PROVIDER_NAME);
    }
  }

  function parse<T>(schema: z.ZodType<T>, value: unknown): T {
    const parsed = schema.safeParse(value);
    if (!parsed.success)
      throw new AnalyticsMalformedResponseError(PROVIDER_NAME);
    return parsed.data;
  }

  return {
    /** Projects the key can read, in the key owner's current organization. */
    async listProjects(): Promise<PosthogProject[]> {
      const projects: PosthogProject[] = [];
      for (let page = 0; page < MAX_PROJECT_PAGES; page++) {
        const body = parse(
          projectsPageSchema,
          await request(
            `/api/projects/?limit=${PROJECTS_PAGE_SIZE}&offset=${page * PROJECTS_PAGE_SIZE}`,
          ),
        );
        projects.push(...body.results);
        if (!body.next || body.results.length < PROJECTS_PAGE_SIZE) break;
      }
      return projects;
    },

    async getProject(projectId: string) {
      return parse(
        projectDetailSchema,
        await request(`/api/projects/${encodeURIComponent(projectId)}/`),
      );
    },

    /** Runs one HogQL query and returns its rows keyed by column name. */
    async query(projectId: string, hogql: string): Promise<PosthogQueryRow[]> {
      const body = parse(
        queryResponseSchema,
        await request(`/api/projects/${encodeURIComponent(projectId)}/query/`, {
          method: "POST",
          body: JSON.stringify({
            query: { kind: "HogQLQuery", query: hogql },
            name: "openseo",
          }),
        }),
      );
      return body.results.map((row) =>
        Object.fromEntries(
          body.columns.map((column, index) => [column, row[index]]),
        ),
      );
    },
  };
}
