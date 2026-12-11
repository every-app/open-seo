import { type UIMessage } from "ai";
import { useState } from "react";
import {
  WarningIcon,
  CheckIcon,
  CaretRightIcon,
  CopyIcon,
  PencilSimpleIcon,
  ArrowUUpLeftIcon,
} from "@phosphor-icons/react";
import { Markdown } from "@/client/components/Markdown";
import { Spinner } from "@/client/components/optic";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/client/components/ui/collapsible";
import { useCopy } from "@/client/hooks/useCopy";

// Turn a tool part type ("tool-get_serp_results") into a readable label
// ("Get serp results"). Sam exposes the full MCP tool surface, too many tools
// to curate a per-tool label map by hand.
function humanizeToolLabel(partType: string): string {
  const name = partType.replace(/^tool-/, "").replace(/_/g, " ");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

// activate_skill is the one tool where the target matters more than the tool
// name: surface which skill the agent loaded instead of a bare "Activate
// skill" badge.
function skillNameFromPart(part: UIMessage["parts"][number]): string | null {
  if (part.type !== "tool-activate_skill" || !("input" in part)) return null;
  const input: unknown = part.input;
  return typeof input === "object" &&
    input !== null &&
    "name" in input &&
    typeof input.name === "string"
    ? input.name
    : null;
}

// Whether an assistant message already shows something — visible text, reasoning,
// or a tool badge. Used to decide when the standalone typing indicator is still
// needed: a running tool badge already reads as progress, so the dots would
// double up.
export function messageHasVisibleContent(message: UIMessage): boolean {
  return message.parts.some(
    (part) =>
      (part.type === "text" && part.text.trim().length > 0) ||
      (part.type === "reasoning" && part.text.trim().length > 0) ||
      part.type.startsWith("tool-"),
  );
}

// Plain text of a message for the clipboard: its visible text parts only (no
// reasoning traces, no tool payloads).
function messageText(message: UIMessage): string {
  return message.parts
    .filter(
      (part): part is Extract<typeof part, { type: "text" }> =>
        part.type === "text",
    )
    .map((part) => part.text)
    .join("\n")
    .trim();
}

// Hover action bar under a message: copy for every message, undo/edit for user
// messages when the chat wires up the handlers (rewinding needs server support,
// so chats opt in per handler).
function MessageActions({
  message,
  onUndo,
  onStartEdit,
}: {
  message: UIMessage;
  onUndo?: () => void;
  onStartEdit?: () => void;
}) {
  const { copied, copy } = useCopy();
  return (
    <div className="o-sam-acts">
      <button
        type="button"
        className="o-btn o-btn-quiet o-sm o-icon-btn"
        aria-label="Copy message"
        title="Copy"
        onClick={() => void copy(messageText(message), "Message copied")}
      >
        {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
      </button>
      {onStartEdit ? (
        <button
          type="button"
          className="o-btn o-btn-quiet o-sm o-icon-btn"
          aria-label="Edit message"
          title="Edit and resend"
          onClick={onStartEdit}
        >
          <PencilSimpleIcon aria-hidden />
        </button>
      ) : null}
      {onUndo ? (
        <button
          type="button"
          className="o-btn o-btn-quiet o-sm o-icon-btn"
          aria-label="Undo from this message"
          title="Undo: remove this message and everything after it"
          onClick={onUndo}
        >
          <ArrowUUpLeftIcon aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

// Collapsible "thinking" block for the model's reasoning stream. Collapsed by
// default so the chain-of-thought doesn't bury the answer; while it's still
// streaming it doubles as the progress indicator ("Thinking…" + spinner).
function ReasoningBlock({
  part,
  live,
}: {
  part: Extract<UIMessage["parts"][number], { type: "reasoning" }>;
  live: boolean;
}) {
  // Persisted parts can keep a stale state:"streaming" (interrupted or
  // multi-segment turns), so only trust it while the message is actually
  // being generated; otherwise finished replies show hanging spinners.
  const isStreaming = live && part.state === "streaming";
  return (
    <Collapsible className="o-sam-think">
      <CollapsibleTrigger className="o-sam-think-trigger">
        {isStreaming ? <Spinner size="xs" /> : <CaretRightIcon aria-hidden />}
        <span>{isStreaming ? "Thinking…" : "Thought process"}</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="o-sam-think-body">
        {part.text}
      </CollapsibleContent>
    </Collapsible>
  );
}

// A small inline chip for one tool call, rendered in document order inside the
// assistant message so the sequence of work stays visible after it completes.
function ToolBadge({
  part,
  live,
}: {
  part: UIMessage["parts"][number];
  live: boolean;
}) {
  const label = humanizeToolLabel(part.type);
  const skillName = skillNameFromPart(part);
  const runningText = skillName ? `Activating ${skillName}` : label;
  const doneText = skillName ? `Skill: ${skillName}` : label;
  const state = "state" in part ? part.state : undefined;
  const isDone = state === "output-available";
  // A "running" part in a message that is no longer being generated never
  // finished: the turn was interrupted. Show it as failed, not spinning.
  const isError = state === "output-error" || (!isDone && !live);
  const isRunning = !isError && !isDone;
  return (
    <span
      className="o-sam-tool"
      data-state={isRunning ? "running" : isError ? "error" : "done"}
    >
      {isRunning ? (
        <Spinner size="xs" />
      ) : isError ? (
        <WarningIcon aria-hidden />
      ) : (
        <CheckIcon aria-hidden />
      )}
      {isRunning ? `${runningText}…` : doneText}
    </span>
  );
}

/**
 * One chat message. User turns are a raised glass bubble on the right;
 * assistant turns render each part (reasoning, markdown text, tool chips) in
 * document order, flush with the column.
 *
 * Every settled message gets a hover copy button. User messages additionally
 * get undo (rewind the conversation to before this message) and edit (rewind,
 * then resend the edited text) when the chat passes the handlers; both need
 * server support, so chats opt in.
 */
export function ChatMessage({
  message,
  streaming,
  onUndo,
  onEdit,
}: {
  message: UIMessage;
  /** True while this message is still being generated: reasoning spinners
   * stay live and the hover actions (copy) are held back until it settles. */
  streaming?: boolean;
  onUndo?: () => void;
  onEdit?: (newText: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  if (message.role === "user") {
    if (editing && onEdit) {
      const submit = () => {
        const text = draft.trim();
        setEditing(false);
        if (text && text !== messageText(message)) onEdit(text);
      };
      return (
        <div className="o-sam-msg o-user o-sam-editing">
          <textarea
            className="o-textarea"
            aria-label="Edit message"
            value={draft}
            autoFocus
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                submit();
              }
              if (event.key === "Escape") setEditing(false);
            }}
          />
          <div className="o-sam-edit-acts">
            <button
              type="button"
              className="o-btn o-btn-quiet o-sm"
              onClick={() => setEditing(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="o-btn o-btn-primary o-sm"
              onClick={submit}
            >
              Save and resend
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="o-sam-msg o-user">
        <div className="o-sam-bubble">
          {message.parts.map((part, index) =>
            part.type === "text" ? <span key={index}>{part.text}</span> : null,
          )}
        </div>
        <MessageActions
          message={message}
          onUndo={onUndo}
          onStartEdit={
            onEdit
              ? () => {
                  setDraft(messageText(message));
                  setEditing(true);
                }
              : undefined
          }
        />
      </div>
    );
  }

  return (
    <div className="o-sam-msg o-assistant">
      <div className="o-sam-parts">
        {message.parts.map((part, index) => {
          if (part.type === "reasoning") {
            return part.text.trim() ? (
              <ReasoningBlock
                key={index}
                part={part}
                live={Boolean(streaming)}
              />
            ) : null;
          }
          if (part.type === "text") {
            return part.text.trim() ? (
              <Markdown key={index} className="o-sam-md">
                {part.text}
              </Markdown>
            ) : null;
          }
          if (part.type.startsWith("tool-")) {
            return (
              <ToolBadge key={index} part={part} live={Boolean(streaming)} />
            );
          }
          return null;
        })}
      </div>
      {streaming ? null : <MessageActions message={message} />}
    </div>
  );
}
