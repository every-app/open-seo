import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/db";
import {
  notifications as events,
  notificationReads as reads,
  projects,
  gscConnections,
} from "@/db/schema";
import type { EnsuredUserContext } from "@/middleware/ensure-user/types";
import { connectorIsMember } from "@/server/features/google/connectorIsMember";
import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { isLimitedToPickedProjects } from "@/server/features/projects/services/projects";

type Access = Pick<EnsuredUserContext, "userId" | "organizationId" | "role">;
type Cursor = { id: string; createdAt: string };
const pageSize = 5;

function cutoff() {
  return new Date(Date.now() - 30 * 86400000).toISOString();
}

export async function expireNotifications() {
  await db.delete(events).where(lte(events.createdAt, cutoff()));
}

async function visible({ organizationId, userId, role }: Access) {
  const picked = ProjectRepository.selectMemberProjects(
    organizationId,
    userId,
  ).as("picked");
  const projectIds = db
    .select({ id: projects.id })
    .from(projects)
    .where(
      and(
        eq(projects.organizationId, organizationId),
        isNull(projects.archivedAt),
        (await isLimitedToPickedProjects(role))
          ? inArray(projects.id, db.select({ id: picked.id }).from(picked))
          : undefined,
      ),
    );
  const connections = db
    .select({ id: gscConnections.id })
    .from(gscConnections)
    .where(
      and(
        eq(gscConnections.organizationId, organizationId),
        await connectorIsMember(gscConnections),
      ),
    );
  return and(
    gt(events.createdAt, cutoff()),
    inArray(events.projectId, projectIds),
    or(isNull(events.connectionId), inArray(events.connectionId, connections)),
  );
}

function receipt(userId: string) {
  return and(eq(reads.notificationId, events.id), eq(reads.userId, userId));
}

async function hasUnread(access: Access) {
  const rows = await db
    .select({ id: events.id })
    .from(events)
    .leftJoin(reads, receipt(access.userId))
    .where(and(await visible(access), isNull(reads.notificationId)))
    .limit(1);
  return rows.length > 0;
}

async function list(access: Access, before?: Cursor) {
  const rows = await db
    .select({
      event: {
        id: events.id,
        projectId: events.projectId,
        createdAt: events.createdAt,
        kind: events.kind,
        auditId: events.auditId,
        issueType: events.issueType,
        affectedPages: events.affectedPages,
        endDate: events.endDate,
        clicks: events.clicks,
        previousClicks: events.previousClicks,
      },
      projectName: projects.name,
      readAt: reads.readAt,
    })
    .from(events)
    .innerJoin(projects, eq(events.projectId, projects.id))
    .leftJoin(reads, receipt(access.userId))
    .where(
      and(
        await visible(access),
        before
          ? or(
              lt(events.createdAt, before.createdAt),
              and(
                eq(events.createdAt, before.createdAt),
                lt(events.id, before.id),
              ),
            )
          : undefined,
      ),
    )
    .orderBy(desc(events.createdAt), desc(events.id))
    .limit(pageSize + 1);
  const tail = rows[pageSize - 1]?.event;
  return {
    rows: rows.slice(0, pageSize),
    next:
      rows.length > pageSize && tail
        ? { createdAt: tail.createdAt, id: tail.id }
        : null,
  };
}

async function markRead(
  access: Access,
  target: { id: string } | { through: Cursor },
) {
  const filter =
    "id" in target
      ? eq(events.id, target.id)
      : or(
          lt(events.createdAt, target.through.createdAt),
          and(
            eq(events.createdAt, target.through.createdAt),
            lte(events.id, target.through.id),
          ),
        );
  // Check access in the write itself, including for unloaded pages.
  await db
    .insert(reads)
    .select(
      db
        .select({
          notificationId: events.id,
          userId: sql<string>`${access.userId}`.as("user_id"),
          readAt: sql<string>`${new Date().toISOString()}`.as("read_at"),
        })
        .from(events)
        .where(and(await visible(access), filter)),
    )
    .onConflictDoNothing();
}

export const NotificationRepository = { list, hasUnread, markRead };
