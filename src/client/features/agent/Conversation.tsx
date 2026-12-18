import { Fragment, memo, useEffect, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowBendUpLeftIcon, CheckIcon } from "@phosphor-icons/react";
import { Btn, CopyButton } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { safeHttpUrl } from "@/shared/safe-url";
import {
  TurnStatus,
  type ChatReference,
  type ChatRequest,
  type Turn,
} from "@/types/schemas/agent";
import { SkillCard } from "./Skills";
import { Feedback } from "./Feedback";

function isChatLink(href?: string): href is string {
  return !!href && (/^\/[a-z0-9]/i.test(href) || safeHttpUrl(href) !== null);
}

const Answer = memo(function Answer({ text }: { text: string }) {
  return (
    <div className="agent-prose">
      <Markdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        components={{
          img: () => null,
          a: ({ href, children }) =>
            isChatLink(href) ? (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            ) : (
              <>{children}</>
            ),
          table: ({ children }) => (
            <div className="agent-table">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  );
});

function ProjectChanges({ turn }: { turn: Turn }) {
  const changes = turn.activity.filter(
    (item) =>
      item.changesProject &&
      !item.failed &&
      !item.startedAt &&
      // Previous turns also marked paid lookups as project changes.
      !/^(Read|Get|Search|Research|Explore|Find|Crawl|Map|Generate|Enrich|Who) /.test(
        item.title,
      ),
  );
  if (!changes.length) return null;
  return (
    <ul className="agent-changes">
      {changes.map((item, i) => (
        <li key={i}>
          <CheckIcon aria-hidden />
          {isChatLink(item.url) ? (
            <a href={item.url} target="_blank" rel="noreferrer">
              {item.title}
            </a>
          ) : (
            item.title
          )}
        </li>
      ))}
    </ul>
  );
}

function duration(ms: number) {
  return ms >= 60000
    ? Math.floor(ms / 60000) + "m"
    : (Math.floor(Math.max(0, ms) / 100) / 10).toFixed(1) + "s";
}

function Working({
  startedAt,
  updatedAt,
}: Pick<Turn, "startedAt" | "updatedAt">) {
  // Anchor once per turn. Stream updates can come from a different clock.
  const [start] = useState(
    () =>
      performance.now() -
      (startedAt ? Date.parse(updatedAt) - Date.parse(startedAt) : 0),
  );
  const [elapsed, setElapsed] = useState(() => performance.now() - start);
  useEffect(() => {
    if (!startedAt) return;
    const interval = elapsed < 60000 ? 100 : 60000;
    const timer = setTimeout(
      () => setElapsed(performance.now() - start),
      interval - (elapsed % interval),
    );
    return () => clearTimeout(timer);
  }, [start, startedAt, elapsed]);
  return (
    <>
      <span className="sr-only" role="status">
        Working
      </span>
      <span className="agent-pending" role="timer">
        {startedAt ? "Working for " + duration(elapsed) : "Working"}
        <span />
        <span />
        <span />
      </span>
    </>
  );
}

function failedText(turn: Turn) {
  if (turn.status === TurnStatus.Interrupted)
    return "The reply was interrupted. Check any work already started before continuing.";
  if (turn.status === TurnStatus.Stopped) return "You stopped this reply.";
  if (turn.status !== TurnStatus.Failed) return null;
  switch (turn.error) {
    case "AUTH_CONFIG_MISSING":
      return "Chat needs an OpenRouter connection. Ask your workspace owner to set it up.";
    case "INTERNAL_ERROR":
      return "I couldn’t finish this reply. Try again in a moment.";
    default:
      return getStandardErrorMessage(new Error(turn.error ?? "INTERNAL_ERROR"));
  }
}

// Compare local calendar dates, including days with a daylight saving change.
function calendarDay(date: Date) {
  return (
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000
  );
}

const clock = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
});
const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long" });
const monthDay = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});

function dayLabel(date: Date, daysAgo: number) {
  if (daysAgo === 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  if (daysAgo > 1 && daysAgo < 7) return weekday.format(date);
  return monthDay.format(date);
}

export function Conversation({
  turns,
  target,
  retry,
  reply,
}: {
  turns: Turn[];
  target?: string;
  retry: (request: ChatRequest) => void;
  reply: (turn: ChatReference) => void;
}) {
  const today = calendarDay(new Date());
  let previousDay: number | undefined;
  return turns.map((turn, index) => {
    const date = new Date(turn.updatedAt);
    const day = calendarDay(date);
    const firstOfDay = day !== previousDay;
    previousDay = day;
    return (
      <Fragment key={turn.id}>
        {firstOfDay && (
          <time className="agent-date" dateTime={turn.updatedAt}>
            {dayLabel(date, today - day)} {clock.format(date)}
          </time>
        )}
        <Exchange
          turn={turn}
          matched={turn.id === target}
          retry={!target && index === turns.length - 1 ? retry : undefined}
          reply={reply}
        />
      </Fragment>
    );
  });
}

const Exchange = memo(function Exchange({
  turn,
  matched,
  retry,
  reply,
}: {
  turn: Turn;
  matched: boolean;
  retry?: (request: ChatRequest) => void;
  reply: (turn: ChatReference) => void;
}) {
  const issue = failedText(turn);
  const quote = turn.activity.find((action) => action.quote);
  const skill = turn.activity.find((action) => action.starter)?.starter;
  return (
    <article
      className="agent-turn"
      data-turn={turn.id}
      data-match={matched ? "" : undefined}
    >
      {skill ? (
        <SkillCard skill={skill} picked />
      ) : (
        <div className="agent-question">
          {quote && (
            <div className="agent-reference">
              <ArrowBendUpLeftIcon aria-hidden />
              <span className="truncate">{quote.title}</span>
            </div>
          )}
          {turn.question}
        </div>
      )}
      <ProjectChanges turn={turn} />
      {turn.answer ? <Answer text={turn.answer} /> : null}
      {turn.status === TurnStatus.Running && (
        <Working startedAt={turn.startedAt} updatedAt={turn.updatedAt} />
      )}
      {issue ? (
        <p role="status" className="agent-issue">
          {issue}
        </p>
      ) : null}
      {turn.status !== TurnStatus.Running ? (
        <div className="agent-reply-actions">
          {turn.answer ? (
            <CopyButton
              value={turn.answer}
              label="Copy reply"
              variant="quiet"
              iconOnly
              successMessage="Reply copied"
            />
          ) : null}
          {turn.answer && (
            <Btn
              variant="quiet"
              size="sm"
              className="o-icon-btn"
              title="Reply to this message"
              aria-label="Reply to this message"
              onClick={() => reply(turn)}
            >
              <ArrowBendUpLeftIcon />
            </Btn>
          )}
          {turn.status === TurnStatus.Complete && turn.answer && (
            <Feedback id={turn.id} rating={turn.rating} />
          )}
          {turn.status === TurnStatus.Complete && turn.startedAt && (
            <span className="agent-duration">
              Worked for{" "}
              {duration(
                Date.parse(turn.updatedAt) - Date.parse(turn.startedAt),
              )}
            </span>
          )}
          {retry && issue ? (
            <Btn
              variant="secondary"
              size="sm"
              onClick={() => retry({ text: turn.question, skill })}
            >
              {skill ? "Retry" : "Edit and retry"}
            </Btn>
          ) : null}
        </div>
      ) : null}
    </article>
  );
});
