import { Link, useLocation } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ArchiveIcon, PlusIcon, XIcon } from "@phosphor-icons/react";
import { archiveSamSession } from "@/serverFunctions/sam";
import {
  invalidateSamSessions,
  samSessionsQueryOptions,
} from "@/client/features/sam/samQueries";
import { QueryState } from "@/client/components/QueryState";
import { cn } from "cn";
import { Btn, btnClass } from "@/client/components/optic";
import { SidebarMenu } from "@/client/components/ui/sidebar";
import { useSamBetaOptIn } from "./samBetaOptIn";
import { useSamSessions } from "./useSamSessions";

const BETA_NOTICE_DISMISSED_KEY = "sam-beta-notice-dismissed";

// The MCP nudge for users who already opted into SAM: SamBetaGate carries it
// before opt-in, and this card keeps it in view afterwards. Dismissible per
// browser; localStorage is read in an effect so SSR and the first client
// render stay identical.
function BetaNotice() {
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => {
    setDismissed(localStorage.getItem(BETA_NOTICE_DISMISSED_KEY) === "1");
  }, []);
  if (dismissed) return null;

  return (
    <div className="o-sam-beta mx-2 mb-2 p-3 text-xs">
      <div className="flex items-center justify-between">
        <span className="o-badge">Beta</span>
        <button
          type="button"
          aria-label="Dismiss"
          className={cn(btnClass("quiet", "sm"), "o-icon-btn -my-1 -mr-1")}
          onClick={() => {
            localStorage.setItem(BETA_NOTICE_DISMISSED_KEY, "1");
            setDismissed(true);
          }}
        >
          <XIcon aria-hidden />
        </button>
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">
        For more powerful AI workflows, use the OpenSEO MCP with your own agent
        like Claude Code or Hermes.
      </p>
      <Link to="/ai" className="o-ws-link mt-1.5 inline-block">
        Set up the MCP →
      </Link>
    </div>
  );
}

// Compact age label for the session list (PostHog-style "3h" / "12d").
// Timestamps come back as UTC from both backends: D1 as "YYYY-MM-DD HH:MM:SS"
// (no zone marker), Postgres as ISO-8601 with a trailing Z.
function ageLabel(timestamp: string): string {
  const iso = timestamp.includes("T") ? timestamp : `${timestamp}Z`;
  const then = new Date(iso.replace(" ", "T")).getTime();
  if (Number.isNaN(then)) return "";
  const minutes = Math.max(0, Math.floor((Date.now() - then) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/** The chat list's rows while the chats load. */
const SKELETON_WIDTHS = ["72%", "58%", "80%", "64%"];

export function SamChatListSkeleton() {
  return (
    <SidebarMenu aria-busy>
      {SKELETON_WIDTHS.map((width) => (
        <div key={width} className="flex h-8 items-center px-2">
          <span className="o-ghost" style={{ width, height: 10 }} />
        </div>
      ))}
    </SidebarMenu>
  );
}

/**
 * The sidebar while the SAM route is open: the active project's chat history
 * plus a new-chat button. Selecting (or creating) a session navigates to the
 * SAM route; the conversation itself renders in the main content panel.
 */
export function SamSidebarPanel({
  projectId,
  onNavigate,
}: {
  projectId: string;
  onNavigate?: () => void;
}) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const activeSessionId = (location.search as { s?: string }).s;
  const optedIn = useSamBetaOptIn();
  const { sessionsQuery, goToSession, createSession } = useSamSessions(
    projectId,
    { onNavigate },
  );

  const archiveSession = useMutation({
    mutationFn: (sessionId: string) =>
      archiveSamSession({ data: { sessionId } }),
    onSuccess: (_result, sessionId) => {
      // Drop the chat from the cached list before leaving it, so the chat
      // route cannot pick it again as the most recent chat.
      queryClient.setQueryData(
        samSessionsQueryOptions(projectId).queryKey,
        (current) => current?.filter((session) => session.id !== sessionId),
      );
      void invalidateSamSessions(projectId);
      if (sessionId === activeSessionId) goToSession();
    },
  });

  // Until the user opts in, the chat route shows SamBetaGate, so there is no
  // chat list that can be used yet.
  if (!optedIn) {
    return (
      <p className="px-4 py-6 text-center text-xs text-muted-foreground">
        Your chats will show here once you opt in to the beta.
      </p>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-2 pb-1">
        {/* Ghost row styled like a list item so the sidebar header doesn't
            stack three heavy full-width controls. */}
        <Btn
          variant="quiet"
          size="sm"
          className="o-sam-new"
          icon={<PlusIcon aria-hidden />}
          pending={createSession.isPending}
          onClick={() => createSession.mutate()}
        >
          New chat
        </Btn>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1">
        <QueryState
          query={sessionsQuery}
          errorFallback="Failed to load chats."
          loading={<SamChatListSkeleton />}
        >
          {(loadedSessions) =>
            loadedSessions.length === 0 ? (
              <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                No chats yet. Start a new one.
              </p>
            ) : (
              loadedSessions.map((session) => {
                const isActive = session.id === activeSessionId;
                return (
                  <div
                    key={session.id}
                    className={`group flex items-center gap-1 rounded-md px-1 ${
                      isActive
                        ? "bg-sidebar-accent"
                        : "hover:bg-sidebar-accent/50"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => goToSession(session.id)}
                      className="min-w-0 flex-1 truncate px-2 py-1.5 text-left text-sm text-sidebar-foreground/80"
                    >
                      {session.title}
                    </button>
                    {/* The age and the Archive button share one grid cell, so the
                    button takes the place of the age when it shows. */}
                    <div className="grid shrink-0 place-items-center *:col-start-1 *:row-start-1">
                      <span className="pointer-events-none text-xs text-muted-foreground/75 transition-opacity group-hover:opacity-0 group-focus-within:opacity-0 pointer-coarse:opacity-0">
                        {ageLabel(session.updatedAt)}
                      </span>
                      <button
                        type="button"
                        aria-label="Archive chat"
                        className={cn(
                          btnClass("quiet", "sm"),
                          "o-icon-btn reveal-on-hover",
                        )}
                        disabled={archiveSession.isPending}
                        onClick={() => archiveSession.mutate(session.id)}
                      >
                        <ArchiveIcon aria-hidden />
                      </button>
                    </div>
                  </div>
                );
              })
            )
          }
        </QueryState>
      </div>

      <BetaNotice />
    </div>
  );
}
