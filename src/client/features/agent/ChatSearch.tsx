import { reverse } from "remeda";
import { useState } from "react";
import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { Btn, GlassDialog, Spinner } from "@/client/components/optic";
import { useDebouncedDraft } from "@/client/hooks/useDebouncedDraft";
import type { Turn } from "@/types/schemas/agent";
import { useHistory } from "./useConversation";

function Snippet({ turn, query }: { turn: Turn; query: string }) {
  const needle = query.toLowerCase();
  const question = turn.question.toLowerCase().includes(needle);
  const source = question ? turn.question : turn.answer;
  // Keep a literal search for punctuation intact while trimming Markdown decoration.
  const plain = question
    ? source
    : source.replace(/\*\*|__|`|^#{1,6}\s+|^>\s?/gm, "");
  const text = plain.toLowerCase().includes(needle) ? plain : source;
  const index = Math.max(0, text.toLowerCase().indexOf(needle));
  const start = Math.max(0, index - 45);
  return (
    <>
      <span className="agent-search-meta">
        <span>{question ? "You" : "Agent"}</span>
        <time dateTime={turn.updatedAt}>
          {new Date(turn.updatedAt).toLocaleString(undefined, {
            month: "short",
            day: "numeric",
            year: "numeric",
            hour: "numeric",
            minute: "2-digit",
          })}
        </time>
      </span>
      <span className="agent-snippet">
        {start > 0 ? "…" : null}
        {text.slice(start, index)}
        {query ? <mark>{text.slice(index, index + query.length)}</mark> : null}
        {text.slice(index + query.length, index + query.length + 180)}
      </span>
    </>
  );
}

export function ChatSearch({
  projectId,
  recent,
  onClose,
  jump,
}: {
  projectId: string;
  recent: ReturnType<typeof useHistory>;
  onClose: () => void;
  jump: (target: Turn) => void;
}) {
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useDebouncedDraft(
    query,
    setQuery,
    (s) => s.trim(),
    200,
  );
  const results = useHistory(projectId, { query });
  const matches = query ? results : recent;
  const loading = matches.isPending || query !== draft.trim();
  return (
    <GlassDialog
      title="Search chat"
      size="lg"
      closeButton
      onClose={onClose}
      className="agent-search"
    >
      <label className="o-field">
        <MagnifyingGlassIcon aria-hidden />
        <input
          type="search"
          placeholder="Search messages and replies…"
          aria-label="Search messages and replies"
          maxLength={180}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.nativeEvent.isComposing &&
              !loading &&
              matches.turns.length
            ) {
              e.preventDefault();
              jump(matches.turns[matches.turns.length - 1]);
            }
          }}
        />
      </label>
      <div className="agent-search-list" key={query}>
        {loading ? (
          <div className="agent-loading">
            <Spinner />
          </div>
        ) : matches.isError && !matches.data ? (
          <p role="alert">
            Couldn’t search this chat.{" "}
            <Btn onClick={() => void matches.refetch()}>Retry</Btn>
          </p>
        ) : (
          <>
            {matches.turns.length ? (
              <p className="agent-search-heading">
                {query ? "Matching messages" : "Recent messages"}
              </p>
            ) : (
              <p role="status">
                {matches.hasNextPage
                  ? "No matches so far"
                  : query
                    ? "No matching messages"
                    : "No messages yet"}
              </p>
            )}
            {reverse(matches.turns).map((turn) => (
              <button type="button" key={turn.id} onClick={() => jump(turn)}>
                <Snippet turn={turn} query={query} />
              </button>
            ))}
            {matches.hasNextPage && (
              <Btn
                variant="quiet"
                pending={matches.isFetchingNextPage}
                onClick={() => void matches.fetchNextPage()}
              >
                {matches.isFetchNextPageError
                  ? "Try again"
                  : query
                    ? "Search older messages"
                    : "Show more"}
              </Btn>
            )}
          </>
        )}
      </div>
    </GlassDialog>
  );
}
