import { Fragment, memo } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowBendUpLeftIcon,
  FileTextIcon,
  ArrowUpRightIcon,
} from "@phosphor-icons/react";
import { Btn, CopyButton, RateBar } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { isChatLink, projectChangeUrl } from "./chatLinks";
import { Progress } from "./Progress";
import {
  TurnStatus,
  type ChatReference,
  type ChatRequest,
  type Turn,
} from "@/types/schemas/agent";
import { SkillCard } from "./Skills";
import { Feedback } from "./Feedback";

// Older replies sometimes put a run UUID in parentheses. Leave URL paths
// and query parameters intact so the linked records still open.
function chatText(text: string) {
  return text
    .replace(
      /(?<![\w/=?#%-])`?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b`?/gi,
      "…",
    )
    .replace(/ \(…\)/g, "");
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
          td: ({ children, style }) => {
            const rate =
              typeof children === "string" &&
              /^\d{1,3}(?:\.\d+)?%$/.test(children)
                ? Number(children.slice(0, -1))
                : null;
            return (
              <td style={style}>
                {rate !== null && rate <= 100 ? (
                  <span className="agent-rate">
                    <RateBar value={rate} />
                    {children}
                  </span>
                ) : (
                  children
                )}
              </td>
            );
          },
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

const reportDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

function savedReports(turn: Turn) {
  return turn.activity.flatMap((item) => {
    if (!item.report) return [];
    const url = projectChangeUrl(item);
    return url ? [{ ...item.report, url }] : [];
  });
}

function copyReply(turn: Turn) {
  const links = new Set(
    savedReports(turn)
      .map((report) => report.url)
      .filter((url) => !turn.answer.includes(url)),
  );
  return [chatText(turn.answer), ...links].join("\n\n");
}

function Reports({ turn }: { turn: Turn }) {
  const reports = savedReports(turn);
  if (!reports.length) return null;
  return (
    <ul className="agent-changes">
      {reports.map((report, i) => (
        <li key={i}>
          <a
            className="agent-report"
            href={report.url}
            target="_blank"
            rel="noreferrer"
          >
            <FileTextIcon aria-hidden />
            <span>
              {report.title}
              <time>{reportDate.format(report.savedAt)}</time>
            </span>
            <ArrowUpRightIcon aria-hidden />
          </a>
        </li>
      ))}
    </ul>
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
      <Progress turn={turn} />
      {turn.answer ? <Answer text={chatText(turn.answer)} /> : null}
      <Reports turn={turn} />
      {issue ? (
        <p role="status" className="agent-issue">
          {issue}
        </p>
      ) : null}
      {turn.status !== TurnStatus.Running ? (
        <div className="agent-reply-actions">
          {turn.answer ? (
            <CopyButton
              value={copyReply(turn)}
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
