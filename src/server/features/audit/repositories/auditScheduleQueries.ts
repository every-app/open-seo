import { and, asc, eq, exists, isNull, lte, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditSchedules as schedules, projects } from "@/db/schema";
import type { saveAuditScheduleSchema } from "@/types/schemas/audit";
import type { z } from "zod";

type Schedule = typeof schedules.$inferSelect;
type Identity = Pick<
  z.output<typeof saveAuditScheduleSchema>,
  "projectId" | "revision"
>;
type Settings = Pick<
  Schedule,
  | "startUrl"
  | "scope"
  | "excludePaths"
  | "maxPages"
  | "renderJavaScript"
  | "lighthouseStrategy"
> & {
  scheduleInterval: Exclude<Schedule["scheduleInterval"], "manual">;
  nextRunAt: string;
};

async function get(projectId: string) {
  const [row] = await db
    .select()
    .from(schedules)
    .where(eq(schedules.projectId, projectId));
  return row;
}

// Revision zero means the editor saw no row. Disabling retains the reviewed
// target and options, even if they can no longer pass launch validation.
async function save(
  { projectId, revision }: Identity,
  settings: Settings | null,
) {
  const updatedAt = new Date().toISOString();
  if (revision === 0 && settings) {
    const [created] = await db
      .insert(schedules)
      .values({ projectId, ...settings, createdAt: updatedAt, updatedAt })
      .onConflictDoNothing()
      .returning();
    return created;
  }
  const [updated] = await db
    .update(schedules)
    .set({
      ...(settings ?? { scheduleInterval: "manual" as const, nextRunAt: null }),
      updatedAt,
      retryAfter: null,
      lastSkipReason: null,
      revision: revision + 1,
    })
    .where(
      and(eq(schedules.projectId, projectId), eq(schedules.revision, revision)),
    )
    .returning();
  return updated;
}

async function listDue(now: string) {
  return db
    .select({ schedule: schedules, organizationId: projects.organizationId })
    .from(schedules)
    .innerJoin(projects, eq(schedules.projectId, projects.id))
    .where(
      and(
        isNull(projects.archivedAt),
        ne(schedules.scheduleInterval, "manual"),
        lte(schedules.nextRunAt, now),
        or(isNull(schedules.retryAfter), lte(schedules.retryAfter, now)),
      ),
    )
    .orderBy(asc(schedules.nextRunAt), asc(schedules.projectId))
    .limit(50);
}

// All cron writes compare the same snapshot. Even an options-only edit
// changes the revision, so a late restore cannot overwrite a user's edit.
async function updateSlot(
  observed: Schedule,
  organizationId: string,
  changes: Partial<
    Pick<Schedule, "retryAfter" | "lastSkipReason" | "lastScheduledRunAt">
  > & { nextRunAt: string },
) {
  if (!observed.nextRunAt || observed.scheduleInterval === "manual") return;
  const [row] = await db
    .update(schedules)
    .set({ ...changes, revision: observed.revision + 1 })
    .where(
      and(
        eq(schedules.projectId, observed.projectId),
        eq(schedules.revision, observed.revision),
        eq(schedules.scheduleInterval, observed.scheduleInterval),
        eq(schedules.nextRunAt, observed.nextRunAt),
        exists(
          db
            .select({ one: sql`1` })
            .from(projects)
            .where(
              and(
                eq(projects.id, observed.projectId),
                eq(projects.organizationId, organizationId),
                isNull(projects.archivedAt),
              ),
            ),
        ),
      ),
    )
    .returning();
  return row;
}

export const AuditScheduleQueries = { get, save, listDue, updateSlot };
