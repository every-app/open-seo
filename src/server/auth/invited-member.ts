import { sql } from "drizzle-orm";
import { db } from "@/db";
import { userOnboardingAnswers } from "@/db/schema";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { TeamAccessRepository } from "@/server/auth/repositories/TeamAccessRepository";

// Runs after an invitation is accepted: give a member the projects the
// invitation picked, point the user's next sign-in at the org they just
// joined, and skip first-run onboarding — the wizard configures the org's
// project (domain, market) and spends org credits, which must not be re-run
// against an already-configured workspace.
export async function onInvitationAccepted(input: {
  invitationId: string;
  memberId: string;
  userId: string;
  organizationId: string;
}) {
  const now = new Date().toISOString();

  await TeamAccessRepository.grantInvitationProjects(
    input.invitationId,
    input.memberId,
  );

  await AuthRepository.setLastActiveOrganization(
    input.userId,
    input.organizationId,
  );

  await db
    .insert(userOnboardingAnswers)
    .values({
      userId: input.userId,
      organizationId: input.organizationId,
      completedAt: now,
      gscNudgeDismissedAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: userOnboardingAnswers.userId,
      // Keep an earlier completion, as the wizard and agent paths do.
      set: {
        completedAt: sql`coalesce(${userOnboardingAnswers.completedAt}, ${now})`,
        gscNudgeDismissedAt: now,
        updatedAt: now,
      },
    });
}
