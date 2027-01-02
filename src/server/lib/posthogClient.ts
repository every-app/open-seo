import { z } from "zod";
import {
  AnalyticsMalformedResponseError,
  SelfHostedUnavailableError,
} from "@/server/lib/analyticsApiErrors";
import {
  requestAnalyticsApi,
  type AnalyticsKeyAuth,
} from "@/server/lib/analyticsKeyRequest";
import {
  isTrustedAnalyticsOrigin,
  screenSelfHostedOrigin,
} from "@/server/lib/selfHostedOrigin";
import { PosthogCloudHost } from "@/shared/analytics";
import { timeZoneSchema } from "@/types/schemas/schedule-time";

const PROVIDER_NAME = "PostHog";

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

/**
 * Behind an Every App gateway, the gateway's key works on PostHog Cloud only.
 */
export function createPosthogClient(input: {
  host: string;
  auth: AnalyticsKeyAuth;
}) {
  /** A GET, or a POST of `body`. */
  async function request(path: string, body?: unknown) {
    // A self-hosted host is re-screened on every call: its DNS can change
    // after the connection was saved.
    const origin = await normalizePosthogHost(input.host);
    if ("gatewayFetch" in input.auth && !isPosthogCloudHost(origin))
      throw new SelfHostedUnavailableError(PROVIDER_NAME);
    return requestAnalyticsApi({
      providerName: PROVIDER_NAME,
      auth: input.auth,
      cloud:
        isPosthogCloudHost(origin) || (await isTrustedAnalyticsOrigin(origin)),
      url: `${origin}${path}`,
      ...(body === undefined ? {} : { method: "POST" as const, body }),
    });
  }

  // oxlint-disable-next-line unicorn/consistent-function-scoping -- existing nested helper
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
          query: { kind: "HogQLQuery", query: hogql },
          name: "openseo",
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
