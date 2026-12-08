import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  gte,
  isNull,
  notExists,
} from "drizzle-orm";
import { db } from "@/db";
import {
  accountDeletionRequests,
  gscConnections,
  member,
  projects,
  session,
  user,
  weeklyReportSends,
} from "@/db/schema";
import { connectorIsMember } from "@/server/features/google/connectorIsMember";
import { WeeklyReportSendStatus } from "@/shared/weekly-report";

/** Verified users with product updates on who used the app since
 *  `activeSince`, in an organization with a Search Console connection and not
 *  yet handled this week. Walks `user.id` with a keyset cursor and `EXISTS`
 *  so large batches never materialize `member × gsc_connections` before LIMIT.
 *  Whether the project the report is about has GSC, and whether they may open
 *  it, is checked per user. */
async function listCandidates(input: {
  weekStart: string;
  activeSince: Date;
  afterUserId?: string;
  limit: number;
}) {
  const { weekStart, activeSince, afterUserId, limit } = input;
  return db
    .select({
      id: user.id,
      email: user.email,
      lastProjectId: user.lastProjectId,
      lastActiveOrganizationId: user.lastActiveOrganizationId,
    })
    .from(user)
    .where(
      and(
        eq(user.emailVerified, true),
        eq(user.productUpdatesOptIn, true),
        ...(afterUserId ? [gt(user.id, afterUserId)] : []),
        // A signed-in session's updated_at moves at least daily while in use.
        exists(
          db
            .select({ id: session.id })
            .from(session)
            .where(
              and(
                eq(session.userId, user.id),
                gte(session.updatedAt, activeSince),
              ),
            ),
        ),
        exists(
          db
            .select({ id: gscConnections.id })
            .from(member)
            .innerJoin(
              gscConnections,
              eq(gscConnections.organizationId, member.organizationId),
            )
            .where(eq(member.userId, user.id)),
        ),
        notExists(
          db
            .select({ userId: weeklyReportSends.userId })
            .from(weeklyReportSends)
            .where(
              and(
                eq(weeklyReportSends.userId, user.id),
                eq(weeklyReportSends.weekStart, weekStart),
              ),
            ),
        ),
        // Sign-in is blocked while a deletion is pending.
        notExists(
          db
            .select({ userId: accountDeletionRequests.userId })
            .from(accountDeletionRequests)
            .where(eq(accountDeletionRequests.userId, user.id)),
        ),
      ),
    )
    .orderBy(asc(user.id))
    .limit(limit);
}

/** Takes this user's week. False when another worker already has it. */
async function claim(userId: string, weekStart: string) {
  const claimed = await db
    .insert(weeklyReportSends)
    .values({
      userId,
      weekStart,
      status: WeeklyReportSendStatus.Sending,
      updatedAt: new Date().toISOString(),
    })
    .onConflictDoNothing()
    .returning({ userId: weeklyReportSends.userId });
  return claimed.length > 0;
}

async function finish(input: {
  userId: string;
  weekStart: string;
  projectId: string | null;
  status: Exclude<WeeklyReportSendStatus, WeeklyReportSendStatus.Sending>;
}) {
  await db
    .update(weeklyReportSends)
    .set({
      projectId: input.projectId,
      status: input.status,
      updatedAt: new Date().toISOString(),
    })
    .where(
      and(
        eq(weeklyReportSends.userId, input.userId),
        eq(weeklyReportSends.weekStart, input.weekStart),
      ),
    );
}

/** The organization's live projects with a working Search Console
 *  connection, the most recently connected first. */
async function listConnectedProjects(organizationId: string) {
  return db
    .select({ id: projects.id })
    .from(gscConnections)
    .innerJoin(projects, eq(projects.id, gscConnections.projectId))
    .where(
      and(
        eq(gscConnections.organizationId, organizationId),
        eq(projects.organizationId, organizationId),
        isNull(projects.archivedAt),
        await connectorIsMember(gscConnections),
      ),
    )
    .orderBy(desc(gscConnections.updatedAt), asc(projects.id));
}

async function setLastProjectId(userId: string, projectId: string) {
  await db
    .update(user)
    .set({ lastProjectId: projectId })
    .where(eq(user.id, userId));
}

async function hasProductUpdatesOptIn(userId: string) {
  const [row] = await db
    .select({ optIn: user.productUpdatesOptIn })
    .from(user)
    .where(eq(user.id, userId));
  return row?.optIn === true;
}

export const WeeklyReportRepository = {
  listCandidates,
  claim,
  finish,
  listConnectedProjects,
  setLastProjectId,
  hasProductUpdatesOptIn,
};
