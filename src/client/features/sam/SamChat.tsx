import { Link } from "@tanstack/react-router";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { BrainIcon, ChatCenteredSlashIcon } from "@phosphor-icons/react";
import { Panel, SectionMessage, Spinner } from "@/client/components/optic";
import { useSamAccess } from "./useSamAccess";
import { useSamSessions } from "./useSamSessions";
import { optInToSamBeta, useSamBetaOptIn } from "./samBetaOptIn";
import { SamBetaGate } from "./SamBetaGate";
import { SamSetupGate } from "./SamSetupGate";
import { SAM_DEV_SLOT, SamConversation } from "./SamConversation";
import { SamError, SamPending, SamScreen } from "./SamScreens";

/**
 * The SAM route's content: the active conversation, full-width. The chat
 * history list lives in the app sidebar's Chat tab (SamSidebarPanel); this
 * component gates on the beta opt-in, then lands the user in the most recent
 * session, creating one when the project has none.
 */
export function SamChat({
  projectId,
  activeSessionId,
}: {
  projectId: string;
  activeSessionId: string | undefined;
}) {
  const optedIn = useSamBetaOptIn();
  const access = useSamAccess(projectId);

  // The ref (not isPending) guards the auto-create below: React can re-run the
  // effect before the mutation state updates, and it resets on settle so
  // archiving the last chat starts a fresh one.
  const creating = useRef(false);
  // Kept in state: the mutation's own callbacks fire for the create started
  // from the effect below, but the hook's `isError` can miss it and leave the
  // spinner up.
  const [createError, setCreateError] = useState<Error | null>(null);
  const { sessionsQuery, sessions, goToSession, createSession } =
    useSamSessions(projectId, {
      replace: true,
      onCreateError: setCreateError,
      onCreateSettled: () => {
        creating.current = false;
      },
    });
  const { mutate: createSessionMutate } = createSession;
  const startChat = useCallback(() => {
    creating.current = true;
    setCreateError(null);
    createSessionMutate();
  }, [createSessionMutate]);

  // Landing without a session: open the most recent one, or start a fresh
  // chat when the project has none.
  const firstSessionId = sessions[0]?.id;
  useEffect(() => {
    if (activeSessionId || !optedIn || access.status !== "ready") return;
    if (firstSessionId) {
      goToSession(firstSessionId);
      return;
    }
    if (!sessionsQuery.isSuccess || creating.current) return;
    startChat();
  }, [
    activeSessionId,
    optedIn,
    access.status,
    firstSessionId,
    sessionsQuery.isSuccess,
    goToSession,
    startChat,
  ]);

  // The list holds every chat the user can open, so an id missing from it is
  // archived, deleted, or not theirs. The cached list can predate the link,
  // though (a chat started in another tab), so refetch once before saying so.
  const activeSession = sessions.find(
    (session) => session.id === activeSessionId,
  );
  // Gated on the cached list, not on isSuccess: a failed refetch keeps the
  // old list but leaves the query in error.
  const isMissing =
    activeSessionId !== undefined &&
    !activeSession &&
    sessionsQuery.data !== undefined;
  const [recheckedSessionId, setRecheckedSessionId] = useState<string>();
  const { refetch: refetchSessions } = sessionsQuery;
  useEffect(() => {
    if (!isMissing || recheckedSessionId === activeSessionId) return;
    void refetchSessions().finally(() =>
      setRecheckedSessionId(activeSessionId),
    );
  }, [isMissing, recheckedSessionId, activeSessionId, refetchSessions]);

  if (!optedIn) {
    return <SamBetaGate onContinue={optInToSamBeta} />;
  }

  if (access.status === "checking") {
    return <SamPending label="Checking AI setup" />;
  }

  if (access.status === "error") {
    return (
      <SamError
        title="Couldn't check AI setup"
        error={access.error}
        fallback="Could not load AI agent setup status."
        onRetry={access.onRetry}
        retrying={access.isRetrying}
      />
    );
  }

  // SAM cannot answer a turn without OPENROUTER_API_KEY, so surface setup
  // instructions instead of letting a chat fail mid-stream (self-hosted only).
  if (access.status === "setup") {
    return (
      <SamSetupGate
        errorMessage={access.errorMessage}
        isRefetching={access.isRefetching}
        onRetry={access.onRetry}
      />
    );
  }

  if (!activeSessionId) {
    // Sessions are loading or a fresh chat is being created; the effect above
    // redirects into it. Either request can fail, and neither retries itself.
    if (sessionsQuery.isError && !sessionsQuery.data) {
      return (
        <SamError
          title="Couldn't load your chats"
          error={sessionsQuery.error}
          fallback="Failed to load your chats."
          onRetry={() => void sessionsQuery.refetch()}
          retrying={sessionsQuery.isFetching}
        />
      );
    }
    if (createError) {
      return (
        <SamError
          title="Couldn't start a new chat"
          error={createError}
          fallback="Failed to start a new chat."
          onRetry={startChat}
        />
      );
    }
    return <SamPending label="Opening your chat" />;
  }

  // Never open a chat the list has not confirmed. Wait for the list and the
  // one refetch, show the list error if either fails, else say it is gone.
  if (!activeSession) {
    const confirmed =
      sessionsQuery.data !== undefined &&
      recheckedSessionId === activeSessionId;
    if (sessionsQuery.isFetching || (!confirmed && !sessionsQuery.isError)) {
      return <SamPending label="Opening your chat" />;
    }
    if (sessionsQuery.isError) {
      return (
        <SamError
          title="Couldn't load your chats"
          error={sessionsQuery.error}
          fallback="Failed to load your chats."
          onRetry={() => void refetchSessions()}
        />
      );
    }
    return (
      <SamScreen>
        <Panel>
          <SectionMessage
            icon={ChatCenteredSlashIcon}
            title="This chat isn't here"
            actions={
              <button
                type="button"
                className="o-btn o-btn-secondary o-sm"
                onClick={() => goToSession()}
              >
                Go to your latest chat
              </button>
            }
          >
            It was archived, or it does not exist.
          </SectionMessage>
        </Panel>
      </SamScreen>
    );
  }

  return (
    <div className="o-area-reports">
      <div className="o-page o-sam">
        {/* Session title, and the shortest path to inspect or correct the
            shared memory SAM reads and writes during the conversation. */}
        <header className="o-head o-sam-head">
          <h1 title={activeSession.title}>{activeSession.title}</h1>
          <span className="o-grow" />
          {/* The conversation puts its dev-only tools here. */}
          {import.meta.env.DEV ? (
            <span id={SAM_DEV_SLOT} className="o-sam-devslot" />
          ) : null}
          <Link
            className="o-btn o-btn-quiet o-sm"
            to="/p/$projectId/context"
            params={{ projectId }}
          >
            <BrainIcon aria-hidden />
            Project memory
          </Link>
        </header>
        {/* useAgentChat suspends while it fetches the session's history; this
            boundary keeps that suspension inside the chat panel instead of
            letting it bubble up and swap out the whole shell, which read as
            a full page refresh on every session switch. */}
        <Suspense
          fallback={
            <div className="o-sam-wait o-sam-fill" role="status">
              <Spinner />
              <span>Loading the conversation</span>
            </div>
          }
        >
          <SamConversation
            key={activeSessionId}
            projectId={projectId}
            sessionId={activeSessionId}
          />
        </Suspense>
      </div>
    </div>
  );
}
