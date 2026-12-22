import { useLayoutEffect, useRef } from "react";
import { Btn, Spinner, SectionMessage } from "@/client/components/optic";
import type { ChatCursor, ChatReference } from "@/types/schemas/agent";
import { Conversation, type Retry } from "./Conversation";
import { useHistory } from "./useConversation";

export function Match({
  target,
  projectId,
  latest,
  reply,
}: {
  target: ChatCursor;
  projectId: string;
  latest: () => void;
  reply: (turn: ChatReference) => void;
}) {
  const history = useHistory(projectId, { from: target });
  if (history.isPending)
    return (
      <div className="agent-loading">
        <Spinner />
      </div>
    );
  if (!history.data)
    return (
      <div className="agent-loading">
        <SectionMessage
          title="Couldn’t open this message"
          actions={<Btn onClick={latest}>Back to latest</Btn>}
        />
      </div>
    );
  return (
    <Messages
      projectId={projectId}
      history={history}
      target={target.id}
      following={false}
      reply={reply}
    />
  );
}

export function Messages({
  projectId,
  history,
  target,
  following,
  setFollowing,
  retry,
  reply,
}: {
  projectId: string;
  history: ReturnType<typeof useHistory>;
  target?: string;
  following: boolean;
  setFollowing?: (next: boolean) => void;
  retry?: Retry;
  reply: (turn: ChatReference) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ id: string; top: number } | null>(null);
  // Keep the reply in view when a multiline draft or a mobile keyboard
  // changes the available height, or a card under it finishes loading. Leave
  // the scroll position alone on readback.
  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node || !following) return;
    const resize = new ResizeObserver(() => {
      node.scrollTop = node.scrollHeight;
    });
    resize.observe(node);
    for (const cards of node.querySelectorAll(".agent-suggestions"))
      resize.observe(cards);
    return () => resize.disconnect();
  }, [following, history.turns]);
  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node) return;
    if (following) {
      anchor.current = null;
      node.scrollTop = node.scrollHeight;
    } else if (anchor.current && !history.isFetchingNextPage) {
      const item = node.querySelector<HTMLElement>(
        `[data-turn="${anchor.current.id}"]`,
      );
      if (item)
        node.scrollTop += item.getBoundingClientRect().top - anchor.current.top;
      anchor.current = null;
    }
  }, [history.turns, following, history.isFetchingNextPage]);
  function earlier() {
    const item = viewport.current?.querySelector<HTMLElement>("[data-turn]");
    if (item)
      anchor.current = {
        id: history.turns[0].id,
        top: item.getBoundingClientRect().top,
      };
    setFollowing?.(false);
    void history.fetchNextPage();
  }
  return (
    <div
      ref={viewport}
      className="o-scroll agent-log"
      onScroll={(e) => {
        const node = e.currentTarget;
        setFollowing?.(
          node.scrollHeight - node.clientHeight - node.scrollTop < 56,
        );
      }}
    >
      <div className="agent-column">
        {history.hasNextPage && (
          <Btn
            variant="quiet"
            className="agent-more"
            onClick={earlier}
            pending={history.isFetchingNextPage}
          >
            {history.isFetchNextPageError
              ? "Retry loading earlier results"
              : "Load earlier results"}
          </Btn>
        )}
        <Conversation
          projectId={projectId}
          turns={history.turns}
          target={target}
          retry={retry}
          reply={reply}
        />
        {history.hasPreviousPage && (
          <Btn
            variant="quiet"
            className="agent-more"
            onClick={() => void history.fetchPreviousPage()}
            pending={history.isFetchingPreviousPage}
          >
            {history.isFetchPreviousPageError
              ? "Retry newer messages"
              : "Newer messages"}
          </Btn>
        )}
      </div>
    </div>
  );
}
