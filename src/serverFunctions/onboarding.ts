import { canWorkInProjects } from "@/lib/org-permissions";
import { waitUntil } from "cloudflare:workers";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { user, userOnboardingAnswers } from "@/db/schema";
import { db } from "@/db";
import { ActivationRepository } from "@/server/features/activation/repositories/ActivationRepository";
import { ProjectService } from "@/server/features/projects/services/ProjectService";
import { McpConnectionsService } from "@/server/mcp/connections";
import { captureServerEvent } from "@/server/lib/posthog";
import {
  requireAuthenticatedContext,
  requireAuthenticatedRead,
} from "@/serverFunctions/middleware";

const onboardingAnswersSchema = z.object({
  interestedFeatures: z.array(z.string()).optional(),
  workFor: z.string().optional(),
  clientWebsiteCount: z.string().optional(),
  foundVia: z.string().optional(),
  completed: z.boolean().optional(),
});

export const getOnboardingAnswers = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedRead)
  .handler(async ({ context }) => {
    const answers = await db.query.userOnboardingAnswers.findFirst({
      columns: {
        completedAt: true,
        gscNudgeDismissedAt: true,
        sidebarNoticeDismissedAt: true,
        interestedFeatures: true,
        workFor: true,
        clientWebsiteCount: true,
        foundVia: true,
      },
      where: eq(userOnboardingAnswers.userId, context.userId),
    });
    const userRecord = await db.query.user.findFirst({
      columns: {
        createdAt: true,
      },
      where: eq(user.id, context.userId),
    });

    let interestedFeatures: string[] = [];
    if (answers?.interestedFeatures) {
      try {
        const parsed: unknown = JSON.parse(answers.interestedFeatures);
        if (Array.isArray(parsed)) {
          interestedFeatures = parsed.filter(
            (value): value is string => typeof value === "string",
          );
        }
      } catch {
        interestedFeatures = [];
      }
    }

    return {
      readOnly: !canWorkInProjects(context.role),
      completedAt: answers?.completedAt ?? null,
      gscNudgeDismissedAt: answers?.gscNudgeDismissedAt ?? null,
      sidebarNoticeDismissedAt: answers?.sidebarNoticeDismissedAt ?? null,
      userCreatedAt: userRecord?.createdAt?.toISOString() ?? null,
      answers: {
        interestedFeatures,
        workFor: answers?.workFor ?? null,
        clientWebsiteCount: answers?.clientWebsiteCount ?? null,
        foundVia: answers?.foundVia ?? null,
      },
    };
  });

export const getOnboardingAgent = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedContext)
  .handler(async ({ context }) => {
    const activation = await ActivationRepository.getOrganizationActivation(
      context.organizationId,
    );
    // Most polls end here. A teammate can set this milestone, so confirm
    // the caller's own connection before offering the first task.
    if (!activation?.firstMcpAuthorizedAt) return null;
    const agent = await McpConnectionsService.getConnectedAgent(
      context,
      getRequest().headers,
    );
    if (!agent) return null;

    // The website step saves the first project this user can access.
    const [project] = await ProjectService.listProjects(context);
    return { webChat: agent.webChat, domain: project?.domain ?? null };
  });

export const saveOnboardingAnswers = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(onboardingAnswersSchema)
  .handler(async ({ data, context }) => {
    const now = new Date().toISOString();
    const completedAt = data.completed ? now : undefined;
    const set = {
      ...(data.interestedFeatures
        ? { interestedFeatures: JSON.stringify(data.interestedFeatures) }
        : {}),
      ...(data.workFor !== undefined ? { workFor: data.workFor } : {}),
      ...(data.clientWebsiteCount !== undefined
        ? { clientWebsiteCount: data.clientWebsiteCount }
        : {}),
      ...(data.foundVia !== undefined ? { foundVia: data.foundVia } : {}),
      // Completing onboarding means the user passed the Search Console step, so
      // resolve the GSC prompt — the legacy re-engagement nudge must not fire
      // for anyone who already saw that step. COALESCE keeps an earlier
      // completion, such as an agent's create_project.
      ...(completedAt !== undefined
        ? {
            completedAt: sql`coalesce(${userOnboardingAnswers.completedAt}, ${completedAt})`,
            gscNudgeDismissedAt: completedAt,
          }
        : {}),
      updatedAt: now,
    };

    const [saved] = await db
      .insert(userOnboardingAnswers)
      .values({
        userId: context.userId,
        organizationId: context.organizationId,
        interestedFeatures: JSON.stringify(data.interestedFeatures ?? []),
        workFor: data.workFor,
        clientWebsiteCount: data.clientWebsiteCount,
        foundVia: data.foundVia,
        completedAt,
        gscNudgeDismissedAt: completedAt,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: userOnboardingAnswers.userId,
        set,
      })
      .returning({ completedAt: userOnboardingAnswers.completedAt });

    if (completedAt && saved?.completedAt === completedAt) {
      waitUntil(
        captureServerEvent({
          distinctId: context.userId,
          event: "onboarding:completed",
          organizationId: context.organizationId,
          properties: { via: "wizard" },
        }),
      );
    }

    return { ok: true };
  });

async function recordDismissal(
  { userId, organizationId }: { userId: string; organizationId: string },
  field: "gscNudgeDismissedAt" | "sidebarNoticeDismissedAt",
) {
  const now = new Date().toISOString();
  const changes = { [field]: now, updatedAt: now };
  await db
    .insert(userOnboardingAnswers)
    .values({ userId, organizationId, ...changes })
    .onConflictDoUpdate({
      target: userOnboardingAnswers.userId,
      set: changes,
    });
  return now;
}

export const dismissGscNudge = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .handler(async ({ context }) => {
    await recordDismissal(context, "gscNudgeDismissedAt");
    return { ok: true };
  });

export const dismissSidebarNotice = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .handler(({ context }) =>
    recordDismissal(context, "sidebarNoticeDismissedAt"),
  );
