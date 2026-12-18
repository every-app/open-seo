import { reverse } from "remeda";
import { and, desc, eq, max } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { agentThreads, agentTurns } from "@/db/schema";
import { AppError } from "@/server/lib/errors";
import {
  TurnStatus,
  activitySchema,
  previewSchema,
  type Turn,
} from "@/types/schemas/agent";

export type Owner = { userId: string; projectId: string };
const owned = ({ userId, projectId }: Owner) =>
  and(eq(agentThreads.userId, userId), eq(agentThreads.projectId, projectId));

const pendingSchema = z.object({
  name: z.string(),
  title: z.string(),
  input: z.record(z.string(), z.unknown()),
});
export type PendingAction = z.infer<typeof pendingSchema>;
const proposalSchema = z.object({
  action: pendingSchema,
  preview: previewSchema,
});

export type Proposal = z.infer<typeof proposalSchema>;

function list(owner: Owner) {
  const updatedAt = max(agentTurns.updatedAt);
  return db
    .select({ id: agentThreads.id, title: agentThreads.title, updatedAt })
    .from(agentThreads)
    .innerJoin(agentTurns, eq(agentTurns.threadId, agentThreads.id))
    .where(owned(owner))
    .groupBy(agentThreads.id, agentThreads.title)
    .orderBy(desc(updatedAt))
    .limit(50);
}

async function read(owner: Owner, threadId: string) {
  const rows = await db
    .select({ turn: agentTurns })
    .from(agentThreads)
    .innerJoin(agentTurns, eq(agentTurns.threadId, agentThreads.id))
    .where(and(owned(owner), eq(agentThreads.id, threadId)))
    .orderBy(desc(agentTurns.position))
    .limit(40);
  const latest = rows[0]?.turn;
  if (!latest) throw new AppError("NOT_FOUND");
  // A terminated Worker cannot mark its own turn interrupted. Never replay
  // that work. A concurrent checkpoint wins if it refreshed the timestamp.
  if (
    latest.status === TurnStatus.Running &&
    Date.parse(latest.updatedAt) < Date.now() - 45000
  ) {
    const changed = await db
      .update(agentTurns)
      .set({ status: TurnStatus.Interrupted })
      .where(
        and(
          eq(agentTurns.id, latest.id),
          eq(agentTurns.status, TurnStatus.Running),
          eq(agentTurns.updatedAt, latest.updatedAt),
        ),
      )
      .returning({ id: agentTurns.id });
    if (changed.length) latest.status = TurnStatus.Interrupted;
  }
  const pending = latest.pendingAction
    ? proposalSchema.parse(JSON.parse(latest.pendingAction))
    : null;
  const turns = reverse(rows).map(({ turn }): Turn => ({
    id: turn.id,
    question: turn.question,
    answer: turn.answer,
    status: turn.status,
    error: turn.error,
    activity: z.array(activitySchema).parse(JSON.parse(turn.activity)),
    approval: turn.pendingAction
      ? proposalSchema.parse(JSON.parse(turn.pendingAction)).preview
      : null,
  }));
  return { turns, pending, latest };
}

async function start(
  owner: Owner,
  threadId: string,
  position: number,
  turn: Turn,
) {
  if (!position) {
    const inserted = await db
      .insert(agentThreads)
      .values({
        id: threadId,
        projectId: owner.projectId,
        userId: owner.userId,
        title: turn.question.slice(0, 80),
      })
      .onConflictDoNothing()
      .returning({ id: agentThreads.id });
    if (!inserted.length) throw new AppError("CONFLICT");
  }
  // The unique position makes the next message (including approval of a
  // pending action) a single-use claim, even across tabs and Workers.
  const inserted = await db
    .insert(agentTurns)
    .values({
      id: turn.id,
      threadId,
      position,
      question: turn.question,
      answer: "",
      activity: "[]",
      status: TurnStatus.Running,
      updatedAt: new Date().toISOString(),
    })
    .onConflictDoNothing()
    .returning({ id: agentTurns.id });
  if (!inserted.length) throw new AppError("CONFLICT");
}

async function checkpoint(
  threadId: string,
  turn: Turn,
  action: PendingAction | null = null,
) {
  const rows = await db
    .update(agentTurns)
    .set({
      status: turn.status,
      answer: turn.answer,
      activity: JSON.stringify(turn.activity),
      error: turn.error,
      pendingAction:
        action && turn.approval
          ? JSON.stringify({ action, preview: turn.approval })
          : null,
      updatedAt: new Date().toISOString(),
    })
    .where(
      and(
        eq(agentTurns.id, turn.id),
        eq(agentTurns.threadId, threadId),
        eq(agentTurns.status, TurnStatus.Running),
      ),
    )
    .returning({ id: agentTurns.id });
  // Stop cannot undo a dispatched tool. Keep its receipt and link without
  // overwriting the stopped state, partial answer or subsequent turns.
  if (
    !rows.length &&
    turn.status !== TurnStatus.Running &&
    turn.activity.length
  ) {
    await db
      .update(agentTurns)
      .set({ activity: JSON.stringify(turn.activity) })
      .where(
        and(
          eq(agentTurns.id, turn.id),
          eq(agentTurns.threadId, threadId),
          eq(agentTurns.status, TurnStatus.Stopped),
        ),
      );
  }
  return rows.length > 0;
}

async function stop(owner: Owner, threadId: string, id: string) {
  const { latest } = await read(owner, threadId);
  if (latest.id !== id) throw new AppError("CONFLICT");
  await db
    .update(agentTurns)
    .set({ status: TurnStatus.Stopped })
    .where(
      and(eq(agentTurns.id, id), eq(agentTurns.status, TurnStatus.Running)),
    );
}

export const AgentRepository = { list, read, start, checkpoint, stop };
