import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { omit } from "remeda";
import { z } from "zod";
import { db } from "@/db";
import { getDatabaseProvider } from "@/db/provider";
import { agentThreads, agentTurns, savedKeywords } from "@/db/schema";
import { AppError } from "@/server/lib/errors";
import {
  CHAT_PAGE_SIZE as PAGE_SIZE,
  TurnStatus,
  activitySchema,
  chatCursor,
  type AgentRating,
  type ChatCursor,
  type HistoryOptions,
  type Turn,
} from "@/types/schemas/agent";

type Owner = { userId: string; projectId: string };
const STALE_MS = 45000;
const UNICODE_CANDIDATES = 60;

function cursor({ updatedAt, position, id }: ChatCursor) {
  return sql`(${updatedAt}, ${position}, ${id})`;
}

function messageFilter(query: string) {
  if (getDatabaseProvider() === "d1") {
    const needle = query.toLowerCase();
    if (/^\p{ASCII}+$/u.test(needle)) {
      return {
        limit: PAGE_SIZE,
        where: or(
          sql`instr(lower(${agentTurns.question}), ${needle})`,
          sql`instr(lower(${agentTurns.answer}), ${needle})`,
        ),
      };
    }
    // D1 folds only ASCII and caps GLOB patterns at 50 bytes. Narrow the
    // candidates with four characters (at most 10 bytes per case pair).
    const prefix = Array.from(needle)
      .slice(0, 4)
      .map((char) => {
        if ("*?[".includes(char)) return `[${char}]`;
        const upper = char.toUpperCase();
        if (char === upper) return char;
        return Array.from(upper).length === 1 ? `[${char}${upper}]` : "?";
      })
      .join("");
    return {
      limit: UNICODE_CANDIDATES,
      where: or(
        sql`${agentTurns.question} glob ${"*" + prefix + "*"}`,
        sql`${agentTurns.answer} glob ${"*" + prefix + "*"}`,
      ),
    };
  }
  const pattern = "%" + query.replace(/[!%_]/g, "!$&") + "%";
  return {
    limit: PAGE_SIZE,
    where: or(
      sql`${agentTurns.question} ilike ${pattern} escape '!'`,
      sql`${agentTurns.answer} ilike ${pattern} escape '!'`,
    ),
  };
}

function ownedBy(owner: Owner) {
  return and(
    eq(agentThreads.userId, owner.userId),
    eq(agentThreads.projectId, owner.projectId),
  );
}

// Positions increase within each thread. Seek into the position index before
// sorting across threads, so opening a long chat only reads its recent rows.
function recentPositions(count: number) {
  return sql`${agentTurns.position} >= coalesce((
    select tail.position from ${agentTurns} as tail
    where tail.thread_id = ${agentThreads.id}
    order by tail.position desc limit 1 offset ${count - 1}
  ), 0)`;
}

type ReadOptions = HistoryOptions & { ids?: string[]; count?: number };
const timelineKey = sql`(${agentTurns.updatedAt}, ${agentTurns.position}, ${agentTurns.id})`;

async function readBatch(
  owner: Owner,
  { page, query, ids, count }: ReadOptions,
) {
  const forward = page && !("before" in page);
  const order = forward ? asc : desc;
  const filter = query ? messageFilter(query) : undefined;
  const limit = count ?? ids?.length ?? filter?.limit ?? PAGE_SIZE;
  const take = ids || count ? limit : limit + 1;
  const batch = await db
    .select({
      threadId: agentTurns.threadId,
      position: agentTurns.position,
      id: agentTurns.id,
      startedAt: agentTurns.startedAt,
      updatedAt: agentTurns.updatedAt,
      question: agentTurns.question,
      answer: agentTurns.answer,
      activity: agentTurns.activity,
      rating: agentTurns.rating,
      status: agentTurns.status,
      error: agentTurns.error,
    })
    .from(agentThreads)
    .innerJoin(agentTurns, eq(agentTurns.threadId, agentThreads.id))
    .where(
      and(
        ownedBy(owner),
        !ids && !page && !filter ? recentPositions(take) : undefined,
        ids && inArray(agentTurns.id, ids),
        page &&
          ("before" in page
            ? sql`${timelineKey} < ${cursor(page.before)}`
            : "after" in page
              ? sql`${timelineKey} > ${cursor(page.after)}`
              : sql`${timelineKey} >= ${cursor(page.from)}`),
        filter?.where,
      ),
    )
    .orderBy(
      order(agentTurns.updatedAt),
      order(agentTurns.position),
      order(agentTurns.id),
    )
    .limit(take);
  return { batch, limit, forward };
}

// One timeline per owner, including messages stored before the chat UI.
// Late tool receipts never change updatedAt, so they can't reorder history.
async function read(owner: Owner, options: ReadOptions = {}) {
  const { page, query } = options;
  const { batch, limit, forward } = await readBatch(owner, options);

  // One bounded candidate batch per request. Resume after the last row
  // examined, even when none of the prefix matches contained the full phrase.
  const needle = query?.toLowerCase();
  const rows = [];
  let scanned = 0;
  while (scanned < batch.length && scanned < limit && rows.length < PAGE_SIZE) {
    const row = batch[scanned++];
    if (
      !needle ||
      row.question.toLowerCase().includes(needle) ||
      row.answer.toLowerCase().includes(needle)
    )
      rows.push(row);
  }
  const more = scanned < batch.length ? batch[scanned - 1] : undefined;
  if (!forward) rows.reverse();
  // Jumping to a result starts at the match. Check whether there's any
  // earlier history before offering the control to load it.
  let older = forward ? rows[0] : more;
  if (page && "from" in page) {
    const earlier = await db
      .select({ id: agentTurns.id })
      .from(agentThreads)
      .innerJoin(agentTurns, eq(agentTurns.threadId, agentThreads.id))
      .where(and(ownedBy(owner), sql`${timelineKey} < ${cursor(page.from)}`))
      .limit(1);
    if (!earlier.length) older = undefined;
  }
  const latest = rows.at(-1);
  // A terminated Worker cannot mark its own turn interrupted. Never replay
  // that work. A concurrent checkpoint wins if it refreshed the timestamp.
  let recovered = false;
  if (
    !page &&
    !query &&
    latest?.status === TurnStatus.Running &&
    Date.parse(latest.updatedAt) < Date.now() - STALE_MS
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
    if (changed.length) {
      latest.status = TurnStatus.Interrupted;
      recovered = true;
    }
  }
  const turns = rows.map(({ activity, ...turn }): Turn => ({
    ...omit(turn, ["threadId"]),
    activity: z.array(activitySchema).parse(JSON.parse(activity)),
  }));
  const newer = forward ? more : page && latest;
  return {
    turns,
    latest,
    recovered,
    older: older ? chatCursor(older) : null,
    newer: newer ? chatCursor(newer) : null,
  };
}

function newThread(owner: Owner) {
  return {
    id: encodeURIComponent(owner.projectId) + ":" + owner.userId,
    projectId: owner.projectId,
    userId: owner.userId,
    title: "Agent",
  };
}

// The accepted turn position is the cache key. A rejected send leaves it
// unchanged, and another tab can only claim a newer position or a timed-out job.
async function claimSuggestion(owner: Owner, parentId: string | null) {
  const recent = await db
    .select({
      id: agentTurns.id,
      threadId: agentThreads.id,
      position: agentTurns.position,
      status: agentTurns.status,
      question: agentTurns.question,
      suggestionPosition: agentThreads.suggestionPosition,
      suggestionStartedAt: agentThreads.suggestionStartedAt,
      suggestedQuestion: agentThreads.suggestedQuestion,
    })
    .from(agentThreads)
    .leftJoin(
      agentTurns,
      and(eq(agentThreads.id, agentTurns.threadId), recentPositions(3)),
    )
    .where(ownedBy(owner))
    .orderBy(
      desc(agentTurns.updatedAt),
      desc(agentTurns.position),
      desc(agentTurns.id),
    )
    .limit(3);
  const last = recent[0];
  if ((last?.id ?? null) !== parentId || last?.status === TurnStatus.Running)
    return null;
  const position = last?.position ?? -1;
  if (last?.suggestionPosition === position && !last.suggestionStartedAt)
    return last.suggestedQuestion;

  const thread = newThread(owner);
  const id = last?.threadId ?? thread.id;
  const stamp = new Date().toISOString();
  const claim = {
    suggestionPosition: position,
    suggestionStartedAt: stamp,
    suggestedQuestion: null,
  };
  const [claimed] = await db
    .insert(agentThreads)
    .values({ ...thread, id, ...claim })
    .onConflictDoUpdate({
      target: agentThreads.id,
      set: claim,
      setWhere: and(
        ownedBy(owner),
        or(
          isNull(agentThreads.suggestionPosition),
          lt(agentThreads.suggestionPosition, position),
          and(
            eq(agentThreads.suggestionPosition, position),
            lt(
              agentThreads.suggestionStartedAt,
              new Date(Date.now() - 60_000).toISOString(),
            ),
          ),
        ),
      ),
    })
    .returning({ id: agentThreads.id });
  if (!claimed) return null;
  return {
    questions: recent.flatMap(({ question }) =>
      question ? [question.slice(0, 250)] : [],
    ),
    async save(suggestedQuestion: string | null) {
      const [saved] = await db
        .update(agentThreads)
        .set({ suggestedQuestion, suggestionStartedAt: null })
        .where(
          and(
            ownedBy(owner),
            eq(agentThreads.id, id),
            eq(agentThreads.suggestionPosition, position),
            eq(agentThreads.suggestionStartedAt, stamp),
          ),
        )
        .returning({ suggestedQuestion: agentThreads.suggestedQuestion });
      return saved?.suggestedQuestion ?? null;
    },
  };
}

async function recentKeywords(projectId: string) {
  const rows = await db
    .select({ keyword: savedKeywords.keyword })
    .from(savedKeywords)
    .where(eq(savedKeywords.projectId, projectId))
    .orderBy(desc(savedKeywords.createdAt))
    .limit(5);
  return rows.map(({ keyword }) => keyword.slice(0, 90));
}

async function start(
  owner: Owner,
  last: { threadId: string } | undefined,
  turn: Turn,
) {
  // Derive the first key on the server. Two tabs opening an empty chat
  // address the same row, even if the first request died before inserting a turn.
  const thread = newThread(owner);
  const threadId = last?.threadId ?? thread.id;
  if (!last) {
    await db.insert(agentThreads).values(thread).onConflictDoNothing();
  }
  // A unique position claims the next message once across tabs and Workers.
  const inserted = await db
    .insert(agentTurns)
    .values({
      id: turn.id,
      threadId,
      position: turn.position,
      question: turn.question,
      answer: "",
      activity: JSON.stringify(turn.activity),
      status: TurnStatus.Running,
      startedAt: turn.startedAt,
      updatedAt: turn.updatedAt,
    })
    .onConflictDoNothing()
    .returning({ id: agentTurns.id });
  if (!inserted.length) throw new AppError("CONFLICT");
  return threadId;
}

async function checkpoint(threadId: string, turn: Turn) {
  const rows = await db
    .update(agentTurns)
    .set({
      status: turn.status,
      answer: turn.answer,
      activity: JSON.stringify(turn.activity),
      error: turn.error,
      updatedAt: turn.updatedAt,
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
          inArray(agentTurns.status, [
            TurnStatus.Stopped,
            TurnStatus.Interrupted,
          ]),
        ),
      );
  }
  return rows.length > 0;
}

async function rate(owner: Owner, id: string, rating: AgentRating | null) {
  const [updated] = await db
    .update(agentTurns)
    .set({ rating })
    .where(
      and(
        eq(agentTurns.id, id),
        eq(agentTurns.status, TurnStatus.Complete),
        inArray(
          agentTurns.threadId,
          db
            .select({ id: agentThreads.id })
            .from(agentThreads)
            .where(ownedBy(owner)),
        ),
      ),
    )
    .returning({ id: agentTurns.id });
  if (!updated) throw new AppError("NOT_FOUND");
}

async function stop(owner: Owner, id: string) {
  const { latest } = await read(owner, { count: 1 });
  if (latest?.id !== id) throw new AppError("CONFLICT");
  await db
    .update(agentTurns)
    .set({ status: TurnStatus.Stopped, updatedAt: new Date().toISOString() })
    .where(
      and(eq(agentTurns.id, id), eq(agentTurns.status, TurnStatus.Running)),
    );
}

export const AgentRepository = {
  rate,
  read,
  start,
  checkpoint,
  stop,
  claimSuggestion,
  recentKeywords,
};
