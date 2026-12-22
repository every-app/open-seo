import { useId, useState } from "react";
import { captureClientEvent } from "@/client/lib/posthog";
import { useAgentAccess } from "./useAgentAccess";
import { FeedbackProvider } from "./Feedback";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownIcon,
  ArrowBendUpLeftIcon,
  ArrowUpIcon,
  MagnifyingGlassIcon,
  SquareIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  Btn,
  usePageShortcuts,
  PageFrame,
  PageHead,
  Panel,
  SectionMessage,
  Spinner,
} from "@/client/components/optic";
import { Textarea } from "@/client/components/ui/textarea";
import { ProjectCrumb } from "@/client/features/projects/ProjectCrumb";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { getLastProjectId } from "@/client/lib/active-project";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";

import { GOAL_INTRO, type ChatCursor } from "@/types/schemas/agent";
import { AgentWelcome, AgentSettings } from "./ProjectGoal";
import { Match, Messages } from "./Messages";
import { useConversation, useSuggestedQuestion } from "./useConversation";
import { useChatDraft } from "./useChatDraft";
import type { Retry } from "./Conversation";
import { ChatSearch } from "./ChatSearch";
import { SkillOptions } from "./Skills";

const CONTINUE = {
  text: "Continue where you left off without repeating completed work.",
};

type Props = {
  project?: string;
  open: (project: string) => void;
};

export function AgentPage({ project, open }: Props) {
  const query = useQuery(projectsQueryOptions());
  const active =
    query.data?.find((item) => item.id === (project ?? getLastProjectId())) ??
    (project ? undefined : query.data?.[0]);
  const access = useAgentAccess(active?.id);
  if (!active)
    return (
      <PageFrame head={<PageHead title="Agent" />}>
        {query.isPending ? (
          <Spinner />
        ) : (
          <Panel>
            <SectionMessage
              size="page"
              title={
                query.isError ? "Couldn’t load projects" : "Project unavailable"
              }
              actions={
                query.isError ? (
                  <Btn onClick={() => void query.refetch()}>Try again</Btn>
                ) : query.data?.length ? (
                  <Btn onClick={() => open(query.data[0].id)}>
                    Open {query.data[0].name}
                  </Btn>
                ) : null
              }
            >
              {query.isError
                ? getStandardErrorMessage(query.error)
                : "Ask a workspace admin for access to this project."}
            </SectionMessage>
          </Panel>
        )}
      </PageFrame>
    );
  if (!access.data)
    return (
      <PageFrame head={<PageHead title="Agent" />}>
        {access.isPending ? (
          <Spinner />
        ) : (
          <Panel>
            <SectionMessage
              size="page"
              title="Agent unavailable"
              actions={
                access.isError ? (
                  <Btn onClick={() => void access.refetch()}>Try again</Btn>
                ) : undefined
              }
            >
              {access.isError
                ? getStandardErrorMessage(access.error)
                : "The agent isn’t available for this workspace right now."}
            </SectionMessage>
          </Panel>
        )}
      </PageFrame>
    );
  return (
    <FeedbackProvider key={active.id} projectId={active.id}>
      <Chat project={active} />
    </FeedbackProvider>
  );
}

type Project = { id: string; name: string; domain: string | null };

function Chat({ project }: { project: Project }) {
  const chat = useConversation(project.id);
  const { history, updates, send, pending, loading, blocked, disabled } = chat;
  const { draft, setDraft, replyTo, field, reply, clearReply, clear, restore } =
    useChatDraft(project.id);
  const [started, setStarted] = useState(Boolean(draft));
  const hintId = useId();
  const [following, setFollowing] = useState(true);
  const [search, setSearch] = useState(false);
  const [target, setTarget] = useState<ChatCursor>();
  const empty = !history.turns.length && !loading && !history.isError;
  const lastTurn = history.turns.at(-1);
  usePageShortcuts(lastTurn ? { "/": () => setSearch(true) } : {});
  const error = chat.error;
  const canSuggest =
    !!lastTurn &&
    !disabled &&
    !chat.hasSent &&
    !draft &&
    !target &&
    !replyTo &&
    following;
  const suggestedQuestion = useSuggestedQuestion(
    project.id,
    lastTurn?.id ?? null,
    canSuggest,
  );

  function latest() {
    setTarget(undefined);
    setFollowing(true);
  }
  const retry: Retry = (request) => {
    if (disabled) return;
    if (request === "continue" || request.skill) {
      latest();
      return send.mutate(request === "continue" ? CONTINUE : request);
    }
    clearReply();
    setDraft(request.text);
    field.current?.focus();
  };
  function submit() {
    const text = draft.trim();
    if (!text || disabled) return;
    latest();
    clear();
    send.mutate({ text, replyTo }, { onError: restore });
    field.current?.focus();
  }

  const composer = (
    <div className="agent-compose-area">
      {updates.isError ? (
        <div role="alert" className="agent-error">
          Couldn’t refresh the chat.{" "}
          <Btn size="sm" onClick={() => void updates.refetch()}>
            Retry
          </Btn>
        </div>
      ) : null}
      {error ? (
        <div role="alert" className="agent-error">
          {getErrorCode(error) === "CONFLICT"
            ? "This chat changed in another tab. Check the latest reply before sending again."
            : getStandardErrorMessage(error)}
        </div>
      ) : null}
      <SkillOptions
        lastTurn={lastTurn}
        disabled={disabled}
        run={(skill, text) => retry({ skill, text })}
      />
      <form
        className="agent-compose"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {replyTo && (
          <div className="agent-reference">
            <ArrowBendUpLeftIcon aria-hidden />
            <span className="truncate" title={replyTo.question}>
              {replyTo.question}
            </span>
            <Btn
              type="button"
              variant="quiet"
              size="sm"
              className="o-icon-btn"
              aria-label="Remove reply context"
              onClick={clearReply}
            >
              <XIcon />
            </Btn>
          </div>
        )}
        <div className="agent-input">
          <Textarea
            ref={field}
            aria-label="Ask about SEO or AI search visibility"
            aria-describedby={suggestedQuestion ? hintId : undefined}
            enterKeyHint="enter"
            placeholder={
              suggestedQuestion ??
              (replyTo ? "Ask a follow-up…" : "Ask about SEO or AI visibility…")
            }
            rows={1}
            maxLength={12000}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing)
                return;
              if (e.repeat) {
                e.preventDefault();
                return;
              }
              if (suggestedQuestion) {
                e.preventDefault();
                setDraft(suggestedQuestion);
                captureClientEvent("agent:suggestion_used", {
                  project_id: project.id,
                });
              } else if (!window.matchMedia("(pointer: coarse)").matches) {
                e.preventDefault();
                submit();
              }
            }}
          />
          {suggestedQuestion && (
            <div className="agent-placeholder" aria-hidden="true">
              {suggestedQuestion}
            </div>
          )}
        </div>
        <div className="agent-controls">
          {suggestedQuestion && (
            <span id={hintId} className="agent-hint">
              <span>Press Enter to use</span>
              <span>Press Return to use</span>
            </span>
          )}
          {pending ? (
            <Btn
              key="stop"
              variant="primary"
              aria-label="Stop reply"
              title="Stop"
              className="agent-submit o-icon-btn"
              disabled={chat.stopping}
              onClick={chat.stop}
            >
              <SquareIcon weight="fill" />
            </Btn>
          ) : (
            <Btn
              key="send"
              variant="primary"
              type="submit"
              aria-label="Send message"
              title="Send message"
              className="agent-submit o-icon-btn"
              disabled={disabled || !draft.trim()}
            >
              <ArrowUpIcon weight="bold" />
            </Btn>
          )}
        </div>
      </form>
    </div>
  );

  return (
    <main className="o-page agent-page">
      <PageHead
        parent={<ProjectCrumb project={project} />}
        title="Agent"
        actions={
          lastTurn && (
            <>
              <AgentSettings projectId={project.id} />
              <Btn
                icon={<MagnifyingGlassIcon />}
                aria-label="Search chat"
                title="Search chat (/)"
                onClick={() => setSearch(true)}
              >
                <span>Search chat</span>
              </Btn>
            </>
          )
        }
      />
      {search && (
        <ChatSearch
          projectId={project.id}
          recent={history}
          onClose={() => setSearch(false)}
          jump={({ id, updatedAt, position, question }) => {
            setSearch(false);
            setFollowing(false);
            setTarget({ id, updatedAt, position });
            if (!draft) reply({ id, question }, false);
          }}
        />
      )}
      {loading ? (
        <div className="agent-loading">
          <Spinner />
        </div>
      ) : history.isError && !history.data ? (
        <div className="agent-state">
          <Panel>
            <SectionMessage
              size="page"
              tone="bad"
              title="Couldn’t open this chat"
              actions={
                <Btn onClick={() => void history.refetch()}>Try again</Btn>
              }
            >
              {getStandardErrorMessage(history.error)}
            </SectionMessage>
          </Panel>
        </div>
      ) : empty ? (
        <AgentWelcome
          projectId={project.id}
          site={project.domain || project.name}
          started={started}
          introduce={() => {
            setStarted(true);
            if (blocked) return setDraft(GOAL_INTRO);
            send.mutate(
              { text: GOAL_INTRO },
              { onError: () => setDraft(GOAL_INTRO) },
            );
          }}
        >
          {composer}
        </AgentWelcome>
      ) : (
        <>
          {target ? (
            <Match
              key={target.id}
              target={target}
              projectId={project.id}
              latest={latest}
              reply={reply}
            />
          ) : (
            <Messages
              projectId={project.id}
              history={history}
              following={following}
              setFollowing={setFollowing}
              retry={disabled ? undefined : retry}
              reply={reply}
            />
          )}
          <div className="agent-dock">
            {(!following || target) && (
              <Btn
                className="agent-jump o-icon-btn"
                aria-label="Jump to latest"
                title="Jump to latest"
                onClick={() => {
                  if (target?.id === replyTo?.id && !draft) clearReply();
                  latest();
                }}
              >
                <ArrowDownIcon weight="bold" />
              </Btn>
            )}
            <div className="agent-column">{composer}</div>
          </div>
        </>
      )}
    </main>
  );
}
