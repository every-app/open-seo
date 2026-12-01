import { useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowUpIcon, SquareIcon } from "@phosphor-icons/react";

/**
 * The message bar: the same refracting glass as the search bar, a text area
 * that grows with the message, and one round-cornered button that sends, or
 * stops the running turn.
 */
export function ChatComposer({
  busy,
  onSend,
  onStop,
}: {
  busy: boolean;
  onSend: (text: string) => void;
  /** Cancels the running turn; while busy the send button becomes Stop. */
  onStop: () => void;
}) {
  const [value, setValue] = useState("");

  function submit() {
    const text = value.trim();
    if (!text || busy) return;
    onSend(text);
    setValue("");
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    submit();
  }

  function handleKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <form
      className="o-search o-lens o-thick o-cast o-sam-composer"
      data-glass="search"
      onSubmit={handleSubmit}
    >
      <label className="o-q">
        <span className="o-sr">Message SAM</span>
        <textarea
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={handleKey}
          rows={1}
          placeholder="Ask SAM to research, analyze, or track anything…"
        />
      </label>
      <div className="o-search-tools">
        {busy ? (
          <button
            type="button"
            className="o-btn o-btn-secondary o-icon-btn o-sam-send"
            aria-label="Stop"
            title="Stop"
            onClick={onStop}
          >
            <SquareIcon aria-hidden />
          </button>
        ) : (
          <button
            type="submit"
            className="o-btn o-btn-primary o-icon-btn o-sam-send"
            aria-label="Send message"
            title="Send (Enter)"
            disabled={!value.trim()}
          >
            <ArrowUpIcon aria-hidden />
          </button>
        )}
      </div>
    </form>
  );
}
