import { and, desc, eq, gte, lt, ne, or } from "drizzle-orm";
import { db } from "@/db";
import { reportRuns } from "@/db/schema";
import type { AgentOwner } from "@/server/features/agent/access";
import { AppError } from "@/server/lib/errors";
import { TurnStatus, type Turn } from "@/types/schemas/agent";
import {
  REPORT_MAX_EXPLANATION_CHARS,
  type ReportSkill,
} from "@/types/schemas/reportRuns";

// The worker checkpoints every three seconds. A lost worker must eventually
// release its slot even when nobody returns to the original project.
const STALE_MS = 45_000;
const staleBefore = () => new Date(Date.now() - STALE_MS).toISOString();

function workspace(organizationId: string) {
  return db
    .select()
    .from(reportRuns)
    .where(eq(reportRuns.organizationId, organizationId))
    .orderBy(desc(reportRuns.startedAt));
}

async function start(
  { organizationId, projectId, userId }: AgentOwner,
  skill: ReportSkill,
  id: string,
  limit: number,
) {
  const cutoff = staleBefore();
  const runs = await workspace(organizationId);
  const occupied = new Set(
    runs
      .filter(
        (run) => run.status === TurnStatus.Running && run.updatedAt >= cutoff,
      )
      .map((run) => run.slot),
  );
  // Include higher slots left by a downgrade. The unique index and conditional
  // update, not this snapshot, arbitrate simultaneous claims from different tabs.
  if (occupied.size >= limit) throw new AppError("CONFLICT");
  const now = new Date().toISOString();
  const values = {
    id,
    projectId,
    userId,
    skill,
    status: TurnStatus.Running,
    startedAt: now,
    updatedAt: now,
    error: null,
  };
  for (let slot = 0; slot < limit; slot++) {
    if (occupied.has(slot)) continue;
    const [claimed] = await db
      .insert(reportRuns)
      .values({ ...values, organizationId, slot })
      .onConflictDoUpdate({
        target: [reportRuns.organizationId, reportRuns.slot],
        set: values,
        setWhere: or(
          ne(reportRuns.status, TurnStatus.Running),
          lt(reportRuns.updatedAt, cutoff),
        ),
      })
      .returning({ id: reportRuns.id });
    if (claimed) return;
  }
  throw new AppError("CONFLICT");
}

async function list(owner: AgentOwner) {
  const cutoff = staleBefore();
  const rows = await workspace(owner.organizationId);
  const runs = [];
  let activeCount = 0;
  for (const row of rows) {
    const expired = row.status === TurnStatus.Running && row.updatedAt < cutoff;
    const status = expired ? TurnStatus.Interrupted : row.status;
    if (status === TurnStatus.Running) activeCount++;
    if (row.projectId === owner.projectId && row.userId === owner.userId) {
      runs.push({
        id: row.id,
        status,
        skill: row.skill,
        startedAt: row.startedAt,
        // A lost worker's slot expires one timeout after its last heartbeat.
        updatedAt: expired
          ? new Date(Date.parse(row.updatedAt) + STALE_MS).toISOString()
          : row.updatedAt,
        error: row.error,
      });
    }
  }
  return { runs, activeCount };
}

async function checkpoint(turn: Turn) {
  // Keep short no-evidence explanations local to the run. turn.error is also
  // used as a telemetry code and must never contain model output.
  const explanation =
    turn.status === TurnStatus.Failed ? turn.answer.trim() : "";
  const error =
    turn.error ??
    (explanation && explanation.length <= REPORT_MAX_EXPLANATION_CHARS
      ? explanation
      : null);
  const [updated] = await db
    .update(reportRuns)
    .set({ status: turn.status, error, updatedAt: turn.updatedAt })
    .where(
      and(
        eq(reportRuns.id, turn.id),
        eq(reportRuns.status, TurnStatus.Running),
        gte(reportRuns.updatedAt, staleBefore()),
      ),
    )
    .returning({ id: reportRuns.id });
  return !!updated;
}

async function stop(owner: AgentOwner, id: string) {
  await db
    .update(reportRuns)
    .set({ status: TurnStatus.Stopped, updatedAt: new Date().toISOString() })
    .where(
      and(
        eq(reportRuns.organizationId, owner.organizationId),
        eq(reportRuns.projectId, owner.projectId),
        eq(reportRuns.userId, owner.userId),
        eq(reportRuns.id, id),
        eq(reportRuns.status, TurnStatus.Running),
      ),
    );
}

export const ReportRunRepository = { start, list, checkpoint, stop };
