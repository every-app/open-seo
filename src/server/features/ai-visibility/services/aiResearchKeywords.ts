import { env } from "cloudflare:workers";
import { z } from "zod";
import { runBatch } from "@/db/runBatch";
import {
  checkUsageCreditsDepleted,
  type BillingCustomerContext,
} from "@/server/billing/subscription";
import { ProjectContextRepository } from "@/server/features/project-context/repositories/ProjectContextRepository";
import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { setProjectWebsite } from "@/server/features/projects/services/projects";
import { researchWebsite } from "@/server/features/projects/services/websiteResearch";
import {
  WEBSITE_UNREADABLE_MESSAGE,
  websiteResearchSchema,
  type WebsiteResearch,
} from "@/types/schemas/projectWebsite";
import { AppError } from "@/server/lib/errors";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import {
  writeConfiguration,
  writeResearchKeywords,
} from "../repositories/aiVisibilityConfigurationRepository";
import {
  prepareWebsiteTracking,
  startWebsiteTrackingRun,
} from "./websiteTrackingSetup";
import { startWorkflow } from "@/server/lib/startWorkflow";

/**
 * AI visibility is set up once the project has a tracker. Website setup
 * creates one with the Prompt Research keywords; a project without one, set up
 * before that or with a website saved another way, gets it here after the user
 * confirms the spend. Keywords saved without a tracker, such as keyword
 * research suggestions, are reused as its topics instead of generated again.
 * The paid work runs in the AI visibility workflow under one instance per
 * project, so a page reload reads the same run instead of starting another.
 * Without an overview or competitors, the website research result waits in
 * the instance output for the same competitor review as onboarding; saving
 * that review creates the tracker.
 */
const setupOutputSchema = z.object({
  // Reviews saved before suggested keywords existed still load.
  review: websiteResearchSchema
    .extend({
      suggestedKeywords: websiteResearchSchema.shape.suggestedKeywords.default(
        [],
      ),
    })
    .nullable(),
});
const setupInstanceId = (projectId: string) => `ai-research-setup-${projectId}`;
const RUNNING = ["queued", "running", "waiting", "waitingForPause", "paused"];

/** Setup researches only what is missing; the progress steps follow these. */
function missingContext(sections: { key: string }[], competitors: unknown[]) {
  return {
    missingOverview: !sections.some(
      (section) => section.key === "business_overview",
    ),
    missingCompetitors: !competitors.length,
  };
}

async function readSetupRun(projectId: string) {
  const instance = await env.AI_VISIBILITY_WORKFLOW.get(
    setupInstanceId(projectId),
  ).catch(() => null);
  const status = await instance?.status().catch(() => null);
  if (!instance || !status) return { instance: null, status: "none" as const };
  if (RUNNING.includes(status.status))
    return { instance, status: "running" as const };
  // Only a known cause leaves the server; other workflow errors stay generic.
  if (status.status !== "complete") {
    const message = status.error?.message ?? "";
    return {
      instance,
      status: "failed" as const,
      failure: message.includes(WEBSITE_UNREADABLE_MESSAGE)
        ? ("website_unreadable" as const)
        : // Setup can make more outgoing requests than the 50
          // Cloudflare Workers Free allows, so self-hosts there fail here.
          message.includes("Too many subrequests")
          ? ("subrequest_limit" as const)
          : null,
    };
  }
  const review = setupOutputSchema.safeParse(status.output).data?.review;
  return review
    ? { instance, status: "review" as const, review }
    : { instance, status: "none" as const };
}

export async function getAiResearchSetup(projectId: string) {
  const [keywords, tracker, sections, competitors] = await Promise.all([
    repo.listResearchKeywords(projectId),
    repo.getTracker(projectId),
    ProjectContextRepository.listSections(projectId),
    ProjectContextRepository.listCompetitors(projectId),
  ]);
  // A tracker saved through the MCP has no research keywords. Prompt Research
  // lists its topics instead, so the project is already set up. Keywords alone
  // don't set it up.
  const run = tracker
    ? { status: "ready" as const }
    : await readSetupRun(projectId);
  return {
    keywords,
    ...missingContext(sections, competitors),
    status: run.status,
    review: "review" in run ? run.review : null,
    failure: "failure" in run ? run.failure : null,
  };
}

/**
 * Starts the paid setup once; a running or reviewable run is left as is. A
 * project without a website takes it here, so its research runs in the same
 * workflow and a reload finds it again.
 */
export async function startAiResearchSetup(
  input: { projectId: string; website?: string },
  customer: BillingCustomerContext,
  // In-app onboarding runs seeded tracking once. MCP setup never spends on
  // answers. A restarted setup keeps the flag it was first started with.
  { runSeededTracking = false } = {},
) {
  const setup = await getAiResearchSetup(input.projectId);
  const starts = setup.status === "none" || setup.status === "failed";
  // Any user with > 0 shared usage credits can start and complete this task.
  // Once admitted, never recheck or reserve credits during research: finish
  // all model calls and searches, then bill actual spend, allowing a negative balance.
  if (
    starts &&
    (await isHostedServerAuthMode()) &&
    (await checkUsageCreditsDepleted(customer)).depleted
  )
    throw new AppError(
      "INSUFFICIENT_CREDITS",
      "You need usage credits to set up AI visibility.",
    );
  // A project that already tracks prompts saves its website without a run.
  if (input.website)
    await saveMissingWebsite(input.projectId, input.website, customer);
  if (!starts) return { ...setup, started: false };
  // Another request may have started setup during credit or website checks.
  const run = await readSetupRun(input.projectId);
  if (run.status === "running" || run.status === "review")
    return {
      ...setup,
      status: run.status,
      review: run.status === "review" ? run.review : null,
      failure: null,
      started: false,
    };
  let started = true;
  if (run.instance) await run.instance.restart();
  else
    started = await startWorkflow(
      env.AI_VISIBILITY_WORKFLOW,
      {
        id: setupInstanceId(input.projectId),
        // Only the billing fields: the request context is not serializable.
        params: {
          setupProjectId: input.projectId,
          runSeededTracking,
          customer: {
            organizationId: customer.organizationId,
            userId: customer.userId,
            userEmail: customer.userEmail,
            projectId: input.projectId,
          },
        },
      },
      "AI research setup",
    );
  return { ...setup, status: "running" as const, failure: null, started };
}

async function saveMissingWebsite(
  projectId: string,
  website: string,
  customer: BillingCustomerContext,
) {
  const project = await ProjectRepository.getProjectForOrganization(
    projectId,
    customer.organizationId,
  );
  if (!project) throw new AppError("NOT_FOUND");
  if (project.domain) return;
  await setProjectWebsite(customer.organizationId, {
    projectId,
    domain: website,
    locationCode: project.locationCode,
    languageCode: project.languageCode,
  });
}

/** The paid setup itself. Runs in the AI visibility workflow, once per start. */
export async function runAiResearchSetup(
  input: { projectId: string },
  customer: BillingCustomerContext,
  { runSeededTracking = false } = {},
): Promise<{ review: WebsiteResearch | null }> {
  const project = await ProjectRepository.getProjectForOrganization(
    input.projectId,
    customer.organizationId,
  );
  if (!project) throw new AppError("NOT_FOUND");
  if (!project.domain)
    throw new AppError(
      "VALIDATION_ERROR",
      "Set your project's website before generating keywords.",
    );
  const [tracker, sections, competitors] = await Promise.all([
    repo.getTracker(input.projectId),
    ProjectContextRepository.listSections(input.projectId),
    ProjectContextRepository.listCompetitors(input.projectId),
  ]);
  // Website setup may have created a tracker since this run started.
  if (tracker) return { review: null };
  const review = await researchWebsite(
    project.domain,
    project,
    { ...customer, projectId: input.projectId },
    { promptSavedTopics: true },
  );
  // Only newly researched basics/competitors need review. Existing context
  // stays authoritative; a topics-only result can be saved directly.
  const missing = missingContext(sections, competitors);
  if (missing.missingOverview || missing.missingCompetitors) return { review };
  const topics = review.suggestedTopics;
  // Like website setup, the first three topics seed tracking only when the
  // project has none yet.
  const tracking = await prepareWebsiteTracking(
    { projectId: input.projectId, suggestedTopics: topics },
    project,
  );
  await runBatch((tx) => [
    ...(tracking ? writeConfiguration(tx, tracking) : []),
    ...writeResearchKeywords(tx, input.projectId, [
      ...topics.map((topic) => topic.name),
      ...review.suggestedKeywords,
    ]),
  ]);
  if (tracking && runSeededTracking)
    await startWebsiteTrackingRun(input.projectId, customer);
  return { review: null };
}
