import { useState, useRef, useEffect, useLayoutEffect } from "react";
import { keys } from "remeda";
import { CaretRightIcon, CheckIcon } from "@phosphor-icons/react";
import { EngineIcon } from "@/client/features/ai-visibility/EngineIcon";
import { AI_ENGINE_LABELS } from "@/shared/ai-visibility";
import { TurnStatus, type Turn, type Activity } from "@/types/schemas/agent";
import { projectChangeUrl } from "./chatLinks";

function duration(ms: number) {
  return ms >= 60000
    ? `${Math.floor(ms / 60000)}m ${Math.floor(ms / 1000) % 60}s`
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
  const interval = elapsed < 60000 ? 100 : 1000;
  useEffect(() => {
    if (!startedAt) return;
    const timer = setInterval(
      () => setElapsed(performance.now() - start),
      interval,
    );
    return () => clearInterval(timer);
  }, [start, startedAt, interval]);
  return (
    <>
      <span className="sr-only" role="status">
        Working
      </span>
      <span className="agent-pending" role="timer">
        {startedAt ? "Working for " + duration(elapsed) : "Working"}
      </span>
    </>
  );
}

function ActionDetail({ title, detail }: { title: string; detail: string }) {
  const engine =
    title === "Get AI visibility answer"
      ? keys(AI_ENGINE_LABELS).find((key) => detail.startsWith(key + " · "))
      : undefined;
  const text = engine ? detail.slice(engine.length + 3) : detail;
  return (
    <span className="agent-action-detail" title={text}>
      {engine && (
        <EngineIcon
          engine={engine}
          role="img"
          aria-hidden={false}
          aria-label={AI_ENGINE_LABELS[engine]}
        />
      )}
      <span className="truncate">{text}</span>
    </span>
  );
}

function recentActions(activity: Activity[], running: boolean) {
  const rows: (Activity & { count: number })[] = [];
  for (const action of activity) {
    if (
      action.quote ||
      action.starter ||
      action.recommendedSkill ||
      action.suggestedConnection ||
      action.failed ||
      (action.startedAt && !running)
    )
      continue;
    const last = rows.at(-1);
    if (
      last &&
      !action.startedAt &&
      !last.startedAt &&
      !action.changesProject &&
      !last.changesProject &&
      last.title === action.title &&
      last.detail === action.detail
    ) {
      last.count++;
    } else {
      rows.push({ ...action, count: 1 });
    }
  }
  return rows;
}

export function Progress({ turn }: { turn: Turn }) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    if (open) panel.current?.scrollIntoView({ block: "nearest" });
  }, [open]);
  const running = turn.status === TurnStatus.Running;
  const actions = recentActions(turn.activity, running);
  const list = useRef<HTMLUListElement>(null);
  const follow = useRef(true);
  useLayoutEffect(() => {
    const node = list.current;
    if (!node) {
      follow.current = true;
      return;
    }
    if (follow.current) node.scrollTop = node.scrollHeight;
  }, [open, actions.length]);
  const label = running ? (
    <Working startedAt={turn.startedAt} updatedAt={turn.updatedAt} />
  ) : turn.startedAt && turn.status === TurnStatus.Complete ? (
    <span className="agent-duration">
      Worked for{" "}
      {duration(Date.parse(turn.updatedAt) - Date.parse(turn.startedAt))}
    </span>
  ) : actions.some(projectChangeUrl) ? (
    <span>Actions</span>
  ) : null;
  if (!label || !actions.length) return label;
  return (
    <details
      ref={panel}
      className="agent-progress"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        {label}
        <CaretRightIcon weight="bold" aria-hidden />
      </summary>
      {open && (
        <ul
          ref={list}
          aria-label="Recent actions"
          tabIndex={0}
          onScroll={(event) => {
            const node = event.currentTarget;
            node.toggleAttribute("data-scrolled", node.scrollTop > 0);
            follow.current =
              node.scrollHeight - node.clientHeight - node.scrollTop < 2;
          }}
        >
          {actions.map((item, i) => {
            const url = projectChangeUrl(item);
            return (
              <li key={i}>
                {item.startedAt ? (
                  <span
                    className="agent-active-dot"
                    role="img"
                    aria-label="In progress"
                  />
                ) : (
                  <CheckIcon aria-label="Done" />
                )}
                <span className="agent-action-name truncate">
                  {url ? (
                    <a href={url} target="_blank" rel="noreferrer">
                      {item.title}
                    </a>
                  ) : (
                    item.title
                  )}
                </span>
                {item.detail && (
                  <ActionDetail title={item.title} detail={item.detail} />
                )}
                {item.count > 1 && (
                  <span className="agent-action-count">×{item.count}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </details>
  );
}
