import { Fragment, lazy, memo, Suspense } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowBendUpLeftIcon,
  FileTextIcon,
  ArrowUpRightIcon,
} from "@phosphor-icons/react";
import { Btn, CopyButton } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { isChatLink, projectChangeUrl } from "./chatLinks";
import { AgentCell, AgentTable } from "./AgentTable";
import { Progress } from "./Progress";
import {
  TurnStatus,
  type Activity,
  type ChatReference,
  type ChatRequest,
  type Turn,
} from "@/types/schemas/agent";
import { SkillCard } from "./Skills";
import { Feedback } from "./Feedback";

// Few replies have one, and it brings code from the settings page.
const ConnectionCard = lazy(() => import("./ConnectionCard"));
const WebsiteChangeCard = lazy(() => import("./WebsiteChangeCard"));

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
          td: AgentCell,
          table: AgentTable,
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
  const reports = new Map<string, NonNullable<Activity["report"]>>();
  for (const item of turn.activity) {
    if (!item.report) continue;
    const url = projectChangeUrl(item);
    if (url) reports.set(url, item.report);
  }
  return reports;
}

function copyReply(turn: Turn) {
  const links = Array.from(savedReports(turn).keys()).filter(
    (url) => !turn.answer.includes(url),
  );
  return [chatText(turn.answer), ...links].join("\n\n");
}

function Reports({ turn }: { turn: Turn }) {
  const reports = savedReports(turn);
  if (!reports.size) return null;
  return (
    <ul className="agent-changes">
      {Array.from(reports, ([url, report]) => (
        <li key={url}>
          <a
            className="agent-report"
            href={url}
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

/** What the reply asks the user to decide: website changes and connections. */
function Suggestions({ turn, projectId }: { turn: Turn; projectId: string }) {
  const changes = turn.activity.flatMap((item) => item.websiteChangeId ?? []);
  const connections = new Set(
    turn.activity.flatMap((item) => item.suggestedConnection ?? []),
  );
  if (!changes.length && !connections.size) return null;
  return (
    <div className="agent-suggestions">
      <Suspense fallback={<div className="agent-approval-loading" />}>
        {changes.map((id) => (
          <WebsiteChangeCard key={id} projectId={projectId} id={id} />
        ))}
        {Array.from(connections, (connection) => (
          <ConnectionCard
            key={connection}
            projectId={projectId}
            connection={connection}
          />
        ))}
      </Suspense>
    </div>
  );
}

function failedText(turn: Turn) {
  if (turn.status === TurnStatus.Interrupted)
    return "The reply was interrupted. Check any work already started before continuing.";
  if (turn.status === TurnStatus.Stopped) return "You stopped this reply.";
  if (turn.status !== TurnStatus.Failed) return null;
  switch (turn.error) {
    case "INSUFFICIENT_CREDITS":
      return "There weren't enough credits to finish this turn.";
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

export type Retry = (request: ChatRequest | "continue") => void;

export function Conversation({
  projectId,
  turns,
  target,
  retry,
  reply,
}: {
  projectId: string;
  turns: Turn[];
  target?: string;
  retry?: Retry;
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
          projectId={projectId}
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
  projectId,
  turn,
  matched,
  retry,
  reply,
}: {
  projectId: string;
  turn: Turn;
  matched: boolean;
  retry?: Retry;
  reply: (turn: ChatReference) => void;
}) {
  const issue = failedText(turn);
  const canContinue =
    turn.error === "INSUFFICIENT_CREDITS" &&
    (turn.answer ||
      turn.activity.some(
        (item) =>
          !item.starter &&
          !item.quote &&
          !item.failed &&
          !item.startedAt &&
          !item.loadedSkill,
      ));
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
      <Suggestions turn={turn} projectId={projectId} />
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
              onClick={() =>
                retry(canContinue ? "continue" : { text: turn.question, skill })
              }
            >
              {canContinue ? "Continue" : skill ? "Retry" : "Edit and retry"}
            </Btn>
          ) : null}
        </div>
      ) : null}
    </article>
  );
});
