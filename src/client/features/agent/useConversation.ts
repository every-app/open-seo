import { useCreditBalance } from "@/client/features/billing/useCreditBalance";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import { billingAccountQueryOptions } from "@/client/features/billing/billingAccountQuery";
import { reverse } from "remeda";
import {
  useMutation,
  useInfiniteQuery,
  useQueryClient,
  useQuery,
} from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { refreshGoogleConnection } from "@/client/features/integrations/googleProviders";
import { captureClientEvent } from "@/client/lib/posthog";
import { getErrorCode } from "@/client/lib/error-messages";
import {
  getChatHistory,
  getSuggestedQuestion,
  getChatUpdates,
  sendMessage,
  stopReply,
} from "@/serverFunctions/agent";
import {
  CHAT_PAGE_SIZE,
  TurnStatus,
  chatCursor,
  initialActivity,
  turnSchema,
  type ChatCursor,
  type ChatRequest,
  type HistoryOptions,
  type Turn,
} from "@/types/schemas/agent";

const RECEIPT_POLL_WINDOW_MS = 240000;

function pendingReceipt(turn: Turn) {
  const last = turn.activity.at(-1);
  return (
    (turn.status === TurnStatus.Stopped ||
      turn.status === TurnStatus.Interrupted) &&
    last?.changesProject &&
    last.startedAt &&
    Date.now() - Date.parse(turn.updatedAt) < RECEIPT_POLL_WINDOW_MS
  );
}

function historyKey(projectId: string, query?: string, from?: ChatCursor) {
  return ["agent", projectId, query, from] as const;
}

export function useHistory(
  projectId: string,
  options: { query?: string; from?: ChatCursor } = {},
) {
  const { query, from } = options;
  const history = useInfiniteQuery({
    queryKey: historyKey(projectId, query, from),
    queryFn: ({ pageParam }) =>
      getChatHistory({ data: { projectId, page: pageParam, query } }),
    initialPageParam: from
      ? { from: chatCursor(from) }
      : (undefined as HistoryOptions["page"]),
    getNextPageParam: ({ older }) => (older ? { before: older } : undefined),
    getPreviousPageParam: ({ newer }) => (newer ? { after: newer } : undefined),
    retry: false,
    enabled: query !== "",
    // Keep the pages for this visit only. Refetching an infinite query
    // would download every earlier page the user has opened.
    staleTime: Infinity,
    gcTime: 0,
  });
  const turns = useMemo(
    () => reverse(history.data?.pages ?? []).flatMap((p) => p.turns),
    [history.data],
  );
  return { ...history, turns };
}

function decodeTurns() {
  let answer = "";
  let buffer = "";
  function parse(line: string) {
    const turn = turnSchema.parse(JSON.parse(line));
    answer += turn.answer;
    return { ...turn, answer };
  }
  return new TransformStream<string, Turn>({
    transform(chunk, controller) {
      const lines = (buffer + chunk).split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) controller.enqueue(parse(line));
    },
    // A normal end can finish the last record. Stop cancels without flushing.
    flush(controller) {
      if (buffer.trim()) controller.enqueue(parse(buffer));
    },
  });
}

type ActiveReply = {
  id: string;
  reader?: ReadableStreamDefaultReader<Turn>;
  stopRequested: boolean;
};

export function useConversation(projectId: string) {
  const client = useQueryClient();
  const active = useRef<ActiveReply | null>(null);
  const [hasSent, setHasSent] = useState(false);
  const history = useHistory(projectId);
  const hosted = isHostedClientAuthMode();
  const { accountQuery, isOutOfCredits, isPausedByBudget } =
    useCreditBalance(hosted);
  const blocked =
    hosted && !!accountQuery.data && (isOutOfCredits || isPausedByBudget);
  const loading = history.isPending || (hosted && accountQuery.isPending);

  // Pick up top-ups and released holds without reloading the chat.
  useQuery({
    ...billingAccountQueryOptions(),
    enabled: blocked,
    refetchInterval: 15_000,
  });

  // Streams and polling both repeat the full activity log. Refresh each
  // completed property change once, including receipts that arrive after Stop.
  const refreshed = useRef(new Set<string>());
  const refreshConnections = useCallback(
    (turn: Turn) => {
      for (const [index, item] of turn.activity.entries()) {
        if (!item.changedGoogleConnection) continue;
        const key = `${turn.id}:${index}`;
        if (refreshed.current.has(key)) continue;
        refreshed.current.add(key);
        refreshGoogleConnection(
          client,
          item.changedGoogleConnection,
          projectId,
        );
      }
    },
    [client, projectId],
  );
  // Keep streamed replies separate so an earlier page arriving mid-stream
  // can't overwrite them. Updating an existing ID preserves its position.
  const [live, setLive] = useState(() => new Map<string, Turn>());
  const turns = useMemo(() => {
    const rows = new Map(history.turns.map((turn) => [turn.id, turn]));
    for (const [id, turn] of live) rows.set(id, turn);
    return Array.from(rows.values());
  }, [history.turns, live]);
  const last = turns.at(-1);
  const ids = turns
    .filter(
      (turn) =>
        (turn === last &&
          turn.status === TurnStatus.Running &&
          turn.id !== active.current?.id) ||
        pendingReceipt(turn),
    )
    .slice(-CHAT_PAGE_SIZE)
    .map((turn) => turn.id);
  const updates = useQuery({
    queryKey: ["agentUpdates", projectId, ids],
    queryFn: () => getChatUpdates({ data: { projectId, ids } }),
    enabled: ids.length > 0,
    refetchInterval: ({ state }) =>
      state.data?.every(
        (turn) => turn.status !== TurnStatus.Running && !pendingReceipt(turn),
      )
        ? false
        : 2000,
    retry: false,
    gcTime: 0,
  });
  useEffect(() => {
    const fresh = updates.data;
    if (!fresh?.length) return;
    fresh.forEach(refreshConnections);
    setLive((prior) => {
      const next = new Map(prior);
      for (const turn of fresh) next.set(turn.id, turn);
      return next;
    });
  }, [updates.data, refreshConnections]);
  const stop = useMutation({
    meta: { errorToast: false },
    mutationFn: (id: string) => stopReply({ data: { projectId, id } }),
    onSuccess: (_, id) => {
      if (active.current?.id === id) void active.current.reader?.cancel();
      else if (ids.includes(id)) void updates.refetch();
    },
  });
  const send = useMutation({
    meta: { errorToast: false },
    mutationFn: async ({ text, skill, replyTo }: ChatRequest) => {
      if (active.current) return;
      const id = crypto.randomUUID();
      const reply: ActiveReply = { id, stopRequested: false };
      const show = (turn: Turn) =>
        setLive((prior) => new Map(prior).set(id, turn));
      let started = false;
      active.current = reply;
      try {
        const startedAt = new Date().toISOString();
        show({
          id,
          question: text,
          startedAt,
          updatedAt: startedAt,
          position: (last?.position ?? -1) + 1,
          answer: "",
          status: TurnStatus.Running,
          rating: null,
          activity: initialActivity(skill, replyTo),
          error: null,
        });
        const response = await sendMessage({
          data: {
            projectId,
            id,
            parentId: last?.id ?? null,
            text,
            skill,
            replyToId: replyTo?.id,
          },
        });
        started = true;
        setHasSent(true);
        if (!response.body) throw new Error("No reply");
        const stream = response.body
          .pipeThrough(new TextDecoderStream())
          .pipeThrough(decodeTurns())
          .getReader();
        reply.reader = stream;
        if (reply.stopRequested) stop.mutate(id);
        while (true) {
          const { value, done } = await stream.read();
          if (done) break;
          refreshConnections(value);
          show(value);
        }
      } catch (error) {
        // Once accepted, the server owns this turn. The targeted update
        // query rejoins it if the stream disconnects. Don't offer a duplicate send.
        if (started) return;
        if (getErrorCode(error) === "CONFLICT") {
          // Another tab advanced the timeline. Restart at its latest page.
          setLive(new Map());
          void client.resetQueries({
            queryKey: historyKey(projectId),
            exact: true,
          });
        } else {
          setLive((prior) => {
            const next = new Map(prior);
            next.delete(id);
            return next;
          });
        }
        throw error;
      } finally {
        if (active.current === reply) active.current = null;
        if (started) {
          for (const resource of [
            "projectContext",
            "savedKeywords",
            "rankTrackingConfigSummaries",
            "rankTrackingConfigs",
            "rankTrackingLatestRun",
            "rankTrackingResults",
            "reports",
            "report",
            "aiVisibility",
            "keywordSuggestions",
          ]) {
            void client.invalidateQueries({ queryKey: [resource, projectId] });
          }
        }
      }
    },
    retry: false,
  });
  const pending = send.isPending || last?.status === TurnStatus.Running;
  // A turn can finish on the stream or through polling after reconnecting.
  const wasPending = useRef(false);
  useEffect(() => {
    if (
      hosted &&
      !pending &&
      (wasPending.current || last?.error === "INSUFFICIENT_CREDITS")
    ) {
      void client.invalidateQueries({
        queryKey: billingAccountQueryOptions().queryKey,
      });
    }
    wasPending.current = pending;
  }, [client, hosted, pending, last?.error]);
  // The refreshed balance owns the banner, even if credits arrived after the refusal.
  const refused = getErrorCode(send.error) === "INSUFFICIENT_CREDITS";
  return {
    error:
      refused && (blocked || accountQuery.isSuccess)
        ? null
        : (send.error ?? stop.error),
    loading,
    blocked,
    disabled: pending || loading || blocked,
    history: { ...history, turns },
    updates,
    send,
    hasSent,
    pending,
    stop: () => {
      const reply = active.current;
      if (reply) {
        if (reply.reader) stop.mutate(reply.id);
        else reply.stopRequested = true;
      } else if (last?.status === TurnStatus.Running) {
        stop.mutate(last.id);
      }
    },
    stopping: stop.isPending,
  };
}

export function useSuggestedQuestion(
  projectId: string,
  parentId: string | null,
  canSuggest: boolean,
) {
  const { data: suggestion } = useQuery({
    queryKey: ["agentQuestion", projectId, parentId],
    queryFn: () => getSuggestedQuestion({ data: { projectId, parentId } }),
    enabled: canSuggest,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const suggestedQuestion = canSuggest ? suggestion : null;
  const shown = useRef(false);
  useEffect(() => {
    if (!suggestedQuestion || shown.current) return;
    shown.current = true;
    captureClientEvent("agent:suggestion_shown", { project_id: projectId });
  }, [suggestedQuestion, projectId]);
  return suggestedQuestion;
}
