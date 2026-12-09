import { useAgent } from "agents/react";
// Think speaks the same chat protocol as @cloudflare/ai-chat, but its hook
// variant skips the client->server transcript sync Think doesn't support.
import { useAgentChat } from "@cloudflare/think/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { findLast } from "remeda";
import { toast } from "sonner";
import { ChatComposer } from "@/client/features/sam/ChatComposer";
import { invalidateSamSessions } from "@/client/features/sam/samQueries";
import { captureClientEvent } from "@/client/lib/posthog";
import {
  WarningIcon,
  CaretRightIcon,
  ChatCenteredIcon,
  ArrowClockwiseIcon,
  SparkleIcon,
} from "@phosphor-icons/react";
import { Spinner } from "@/client/components/optic";
import {
  ChatMessage,
  messageHasVisibleContent,
} from "@/client/components/chat/ChatMessage";
import { useStickToBottom } from "@/client/components/chat/useStickToBottom";

/** Where the conversation puts its dev-only tools, in the chat's head. */
export const SAM_DEV_SLOT = "sam-dev-tools";

const SUGGESTIONS = [
  "What keywords should I focus on next?",
  "Who are my top SERP competitors?",
  "How is my Search Console traffic trending?",
  "Find quick-win keywords I already rank for",
];

export function SamConversation({
  projectId,
  sessionId,
}: {
  projectId: string;
  sessionId: string;
}) {
  // The conversation lives in the SamChatAgent Durable Object, keyed by the
  // session id. The WebSocket is authorized in the Worker (src/server.ts) before
  // it reaches the DO; billing gates come back as normal assistant messages.
  const agent = useAgent({ agent: "sam-chat", name: sessionId });
  // Sam streams dense tool-input deltas; unthrottled per-chunk store fanout
  // re-renders the transcript per delta and trips React #185 (cloudflare/agents#1361).
  const {
    messages,
    sendMessage,
    setMessages,
    clearHistory,
    status,
    stop,
    isRecovering,
    connectionError,
  } = useAgentChat({ agent, experimental_throttle: 50 });

  // isRecovering: the DO is settling a turn a reset interrupted (persisting
  // the partial reply). Nothing can be sent into it until that lands.
  const isBusy =
    status === "submitted" || status === "streaming" || isRecovering;
  const { scrollRef, onScroll, pinToBottom } = useStickToBottom(
    messages,
    status,
  );
  // Client-side send counts, to set against the server's sam:turn events: a
  // send with no matching turn is a message that never reached the DO.
  const sendText = (
    text: string,
    source: "composer" | "suggestion" | "edit" | "retry" = "composer",
  ) => {
    pinToBottom();
    captureClientEvent("sam:message_send", {
      session_id: sessionId,
      project_id: projectId,
      source,
      chars: text.length,
    });
    void sendMessage({ text });
  };

  // What the user sees as a failure: the turn-level error banner below, or
  // the socket dropping (code/reason from the close frame). The server side
  // of the same failure is the sam:turn event with status "error".
  useEffect(() => {
    if (status !== "error" && !connectionError) return;
    captureClientEvent("sam:client_error", {
      session_id: sessionId,
      project_id: projectId,
      kind: connectionError ? "connection" : "turn",
      code: connectionError?.code,
      reason: connectionError?.reason,
    });
  }, [status, connectionError, sessionId, projectId]);

  // The socket reconnects on its own after a drop; a close the server marks
  // terminal sets connectionError and stops retrying until the user asks.
  // `identified` is false before the first connect too, so "reconnecting"
  // waits until one connect has succeeded.
  const [hasConnected, setHasConnected] = useState(false);
  useEffect(() => {
    if (agent.identified) setHasConnected(true);
  }, [agent.identified]);
  const isReconnecting = hasConnected && !agent.identified && !connectionError;

  // Rewind the server-side conversation to before `messageId`: the DO aborts
  // any in-flight turn, then deletes the message and everything after it. Sync
  // the local view from the server afterwards rather than slicing locally —
  // an aborted turn may have persisted (or removed) more than we can see, and
  // on Think setMessages is local-only, so this is a pure view update.
  const rewindTo = async (messageId: string) => {
    const response = await fetch(`/agents/sam-chat/${sessionId}/rewind`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messageId }),
    }).catch(() => null);
    if (!response?.ok) {
      toast.error("Couldn't change the conversation. Try again.");
      return false;
    }
    const fresh = await fetch(
      `/agents/sam-chat/${sessionId}/get-messages`,
    ).then((res) => (res.ok ? res.json() : null));
    if (Array.isArray(fresh)) setMessages(fresh);
    return true;
  };

  const undoFrom = (messageId: string) => void rewindTo(messageId);
  const editAndResend = async (
    messageId: string,
    newText: string,
    source: "edit" | "retry" = "edit",
  ) => {
    if (await rewindTo(messageId)) sendText(newText, source);
  };
  // Retry after a failed turn goes through the same rewind-then-resend path
  // as edit, so the failed partial reply is deleted server-side before the
  // new one streams in. Each click is one human-gated turn, metered per step;
  // the DO never re-runs a turn on its own (see onChatRecovery).
  const lastUserMessage = findLast(messages, (m) => m.role === "user");
  const retryLast = () => {
    if (!lastUserMessage) return;
    const text = lastUserMessage.parts
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\n");
    void editAndResend(lastUserMessage.id, text, "retry");
  };

  // The DO names the session from its first message during the turn, so refresh
  // the side-panel once the turn settles (busy -> idle) to pick up the title.
  const wasBusyRef = useRef(false);
  useEffect(() => {
    if (isBusy) {
      wasBusyRef.current = true;
      return;
    }
    if (wasBusyRef.current) {
      wasBusyRef.current = false;
      void invalidateSamSessions(projectId);
    }
  }, [isBusy, projectId]);

  const [devSlot, setDevSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (import.meta.env.DEV) setDevSlot(document.getElementById(SAM_DEV_SLOT));
  }, []);

  const lastMessage = messages[messages.length - 1];
  const showTyping =
    isBusy &&
    (lastMessage?.role !== "assistant" ||
      !messageHasVisibleContent(lastMessage));
  const showSuggestions = messages.length === 0 && !isBusy;

  return (
    <div className="o-sam-body">
      <div ref={scrollRef} onScroll={onScroll} className="o-sam-scroll">
        <div className="o-sam-col">
          {devSlot
            ? // Dev-only escape hatch, in the chat's head: wipes this session's
              // persisted transcript on the server (Think's
              // cf_agent_chat_clear), for testing fresh-session behavior
              // without creating a new chat.
              createPortal(
                <button
                  type="button"
                  className="o-btn o-btn-quiet o-sm"
                  onClick={() => clearHistory()}
                >
                  Clear history (dev)
                </button>,
                devSlot,
              )
            : null}

          {messages.length === 0 ? (
            <Welcome
              suggestions={showSuggestions ? SUGGESTIONS : []}
              onPick={(question) => sendText(question, "suggestion")}
            />
          ) : null}

          {messages.map((message, index) => (
            <ChatMessage
              key={message.id}
              message={message}
              streaming={
                isBusy &&
                index === messages.length - 1 &&
                message.role === "assistant"
              }
              onUndo={
                // Allowed even mid-turn: rewind aborts the in-flight turn
                // server-side, so undo doubles as "stop and take it back".
                message.role === "user" ? () => undoFrom(message.id) : undefined
              }
              onEdit={
                message.role === "user"
                  ? (newText) => void editAndResend(message.id, newText)
                  : undefined
              }
            />
          ))}

          {showTyping ? (
            <div
              className="o-sam-typing"
              role="status"
              aria-label="Sam is replying"
            >
              <i />
              <i />
              <i />
            </div>
          ) : null}

          {isRecovering ? (
            <p className="o-sam-note" role="status">
              <Spinner size="xs" />
              Saving the reply that got cut off…
            </p>
          ) : null}

          {status === "error" ? (
            <div className="o-error-strip o-sam-strip" role="alert">
              <WarningIcon aria-hidden />
              <span>Sam stopped before finishing this reply.</span>
              {lastUserMessage ? (
                <button
                  type="button"
                  className="o-btn o-btn-secondary o-sm"
                  disabled={isBusy}
                  onClick={retryLast}
                >
                  {isBusy ? (
                    <Spinner size="xs" />
                  ) : (
                    <ArrowClockwiseIcon aria-hidden />
                  )}
                  Try again
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <div className="o-sam-foot">
        <div className="o-sam-col">
          {connectionError ? (
            <div className="o-error-strip o-sam-strip" role="alert">
              <WarningIcon aria-hidden />
              <span>Lost the connection to Sam.</span>
              <button
                type="button"
                className="o-btn o-btn-secondary o-sm"
                onClick={() => agent.reconnect()}
              >
                Reconnect
              </button>
            </div>
          ) : isReconnecting ? (
            <p className="o-sam-note" role="status">
              <Spinner size="xs" />
              Reconnecting…
            </p>
          ) : null}
          <ChatComposer
            busy={isBusy}
            onSend={sendText}
            onStop={() => void stop()}
          />
        </div>
      </div>
    </div>
  );
}

/** The empty conversation: who Sam is, and questions worth starting with. */
function Welcome({
  suggestions,
  onPick,
}: {
  suggestions: string[];
  onPick: (question: string) => void;
}) {
  return (
    <section
      className="o-panel o-thick o-cast o-sam-welcome"
      aria-labelledby="sam-hello"
    >
      <div className="o-sam-hello">
        <span className="o-sam-avatar" aria-hidden>
          <SparkleIcon />
        </span>
        <div>
          <h2 id="sam-hello">Hey, I’m Sam</h2>
          <p>
            Your in-app SEO agent. I can research keywords, size up competitors,
            read your SERPs, backlinks, rank tracking and Search Console, and
            turn it into next steps for this project.
          </p>
        </div>
      </div>
      {suggestions.length > 0 ? (
        <>
          <ul className="o-tiles o-sam-tries">
            {suggestions.map((question) => (
              <li key={question}>
                <button
                  type="button"
                  className="o-tile o-sam-suggest"
                  onClick={() => onPick(question)}
                >
                  <ChatCenteredIcon aria-hidden />
                  <span className="o-tile-main">
                    <b>{question}</b>
                  </span>
                  <CaretRightIcon className="o-chev" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
