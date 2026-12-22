import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  ChartLineUpIcon,
  MagnifyingGlassIcon,
  SlidersHorizontalIcon,
  SparkleIcon,
  TargetIcon,
} from "@phosphor-icons/react";
import {
  Btn,
  GlassDialog,
  SectionMessage,
  Spinner,
  SkeletonRows,
} from "@/client/components/optic";
import { Textarea } from "@/client/components/ui/textarea";
import { websiteConnectionsOptions } from "@/client/features/integrations/WebsiteSettings";
import { keywordSuggestionsQueryOptions } from "@/client/features/keywords/page/KeywordSuggestions";
import { KeywordSuggestionReason } from "@/shared/keyword-suggestions";
import {
  projectContextQueryKey,
  useContextUpdate,
  type ProjectContextData,
} from "@/client/features/projects/project-context/shared";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  getProjectContext,
  saveProjectGoal,
} from "@/serverFunctions/projectContext";
import { PROSE_MAX_CHARS } from "@/types/schemas/projectContext";

function useGoalContext(projectId: string) {
  return useQuery({
    queryKey: projectContextQueryKey(projectId),
    queryFn: () => getProjectContext({ data: { projectId } }),
    staleTime: 0,
  });
}

function savedGoal(context?: ProjectContextData) {
  return (
    context?.sections
      .find((section) => section.key === "current_goal")
      ?.content.trim() ?? ""
  );
}

const SETTINGS_TITLE = "Agent settings";

export function AgentSettings({ projectId }: { projectId: string }) {
  const context = useGoalContext(projectId);
  // Null while Website management is off for this member.
  const websites = useQuery(websiteConnectionsOptions(projectId));
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Btn
        variant="quiet"
        icon={<SlidersHorizontalIcon />}
        aria-label={SETTINGS_TITLE}
        title={SETTINGS_TITLE}
        onClick={() => setOpen(true)}
      >
        <span>{SETTINGS_TITLE}</span>
      </Btn>
      {open &&
        (context.data ? (
          <AgentSettingsDialog
            projectId={projectId}
            goal={savedGoal(context.data)}
            hasWebsites={Boolean(websites.data)}
            close={close}
          />
        ) : (
          <GlassDialog title={SETTINGS_TITLE} onClose={close} closeButton>
            {context.isError ? (
              <SectionMessage
                title="Couldn’t load your SEO goal"
                actions={
                  <Btn onClick={() => void context.refetch()}>Retry</Btn>
                }
              />
            ) : (
              <Spinner />
            )}
          </GlassDialog>
        ))}
    </>
  );
}

function AgentSettingsDialog({
  projectId,
  goal,
  hasWebsites,
  close,
}: {
  projectId: string;
  goal: string;
  hasWebsites: boolean;
  close: () => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const update = useContextUpdate(projectId);
  const value = draft ?? goal;
  return (
    <GlassDialog
      className="agent-goal"
      title={SETTINGS_TITLE}
      onClose={close}
      busy={update.isPending}
      actions={
        <>
          <Btn onClick={close} disabled={update.isPending}>
            Cancel
          </Btn>
          <Btn
            variant="primary"
            pending={update.isPending}
            disabled={!value.trim() || value.trim() === goal}
            onClick={() =>
              update.mutate(
                [{ section: "current_goal", content: value.trim() }],
                { onSuccess: close },
              )
            }
          >
            Save goal
          </Btn>
        </>
      }
    >
      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold">SEO goal</h3>
          <p className="text-sm text-(--o-ink-2)">
            Give the agent a goal to guide its recommendations.
          </p>
        </div>
        <Textarea
          ref={field}
          autoFocus
          aria-label="SEO goal"
          className="min-h-28 max-h-[40dvh] resize-y"
          placeholder="Type your SEO goal or choose one below…"
          value={value}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={PROSE_MAX_CHARS}
          disabled={update.isPending}
        />
        <div className="agent-goal-suggestions">
          <GoalSuggestions
            projectId={projectId}
            onSelect={(suggestion) => {
              setDraft(suggestion);
              field.current?.focus();
            }}
          />
        </div>
        {update.isError && (
          <p role="alert" className="text-sm text-(--o-bad)">
            {getStandardErrorMessage(update.error)}
          </p>
        )}
      </section>
      <section>
        <h3 className="text-sm font-semibold">Integrations</h3>
        <p className="text-sm text-(--o-ink-2)">
          Connect your {hasWebsites && "website and "}analytics in{" "}
          <Link
            to="/p/$projectId/settings/integrations"
            params={{ projectId }}
            className="o-ws-link"
          >
            Integrations
          </Link>
          .
        </p>
      </section>
    </GlassDialog>
  );
}

export function AgentWelcome({
  projectId,
  site,
  started,
  introduce,
  children,
}: {
  projectId: string;
  site: string;
  started: boolean;
  introduce: () => void;
  children: ReactNode;
}) {
  const context = useGoalContext(projectId);
  const [draft, setDraft] = useState("");
  const [manual, setManual] = useState(false);
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (goal: string) =>
      saveProjectGoal({
        data: { projectId, goal },
      }),
    onSuccess() {
      void client.invalidateQueries({
        queryKey: projectContextQueryKey(projectId),
      });
      introduce();
    },
  });
  const hasGoal = Boolean(savedGoal(context.data));
  const requested = useRef(false);
  useEffect(() => {
    if (
      started ||
      requested.current ||
      !hasGoal ||
      context.isFetching ||
      context.isError ||
      save.isPending
    )
      return;
    requested.current = true;
    introduce();
  }, [
    started,
    hasGoal,
    context.isFetching,
    context.isError,
    save.isPending,
    introduce,
  ]);

  if (!started && context.isError)
    return (
      <SectionMessage
        title="Couldn’t load your SEO goal"
        actions={<Btn onClick={() => void context.refetch()}>Retry</Btn>}
      />
    );
  if (!started && (context.isPending || hasGoal))
    return (
      <div className="agent-loading">
        <Spinner />
      </div>
    );
  return (
    <div className="o-scroll agent-welcome">
      <div className="agent-column">
        {started ? (
          children
        ) : (
          <div className="agent-setup">
            <header>
              <TargetIcon
                className="agent-goal-icon"
                weight="duotone"
                aria-hidden
              />
              <h2>
                Set your SEO goal for <span>{site}</span>
              </h2>
              <p>
                OpenSEO Agent will suggest what to do next to rank higher on
                Google and get cited in AI answers.
              </p>
            </header>
            <div className="agent-goal-suggestions">
              <GoalSuggestions
                projectId={projectId}
                disabled={save.isPending}
                onSelect={(goal) => save.mutate(goal)}
              />
            </div>
            {!manual ? (
              <Btn
                variant="quiet"
                className="agent-manual-goal"
                disabled={save.isPending}
                onClick={() => setManual(true)}
              >
                Or enter a new goal
              </Btn>
            ) : (
              <form
                className="agent-compose"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!draft.trim() || save.isPending) return;
                  save.mutate(draft.trim());
                }}
              >
                <div className="agent-input">
                  <Textarea
                    autoFocus
                    aria-label="SEO goal"
                    rows={2}
                    maxLength={PROSE_MAX_CHARS}
                    disabled={save.isPending}
                    placeholder="What would you like to improve?"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                  />
                </div>
                <div className="agent-controls">
                  <Btn
                    type="button"
                    variant="quiet"
                    disabled={save.isPending}
                    onClick={() => {
                      setDraft("");
                      setManual(false);
                      save.reset();
                    }}
                  >
                    Cancel
                  </Btn>
                  <Btn
                    variant="primary"
                    type="submit"
                    pending={save.isPending}
                    disabled={!draft.trim()}
                  >
                    Continue <ArrowRightIcon aria-hidden />
                  </Btn>
                </div>
              </form>
            )}
            {save.isError && (
              <p className="agent-error" role="alert">
                {getStandardErrorMessage(save.error)}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function GoalSuggestions({
  disabled,
  projectId,
  onSelect,
}: {
  projectId: string;
  disabled?: boolean;
  onSelect: (goal: string) => void;
}) {
  const query = useQuery({
    ...keywordSuggestionsQueryOptions(projectId),
    retry: false,
  });
  if (query.isPending)
    return <SkeletonRows label="Loading suggested goals" rows={3} />;

  const first = query.data?.goalKeyword;
  const goals = [
    {
      icon: MagnifyingGlassIcon,
      text:
        first?.reason === KeywordSuggestionReason.CloseToTopThree
          ? `Rank in the top 3 for “${first.keyword}”`
          : first
            ? `Reach page one for “${first.keyword}”`
            : "Rank on page one for my top keywords",
    },
    {
      icon: ChartLineUpIcon,
      text: "Grow traffic to my most important pages",
    },
    { icon: SparkleIcon, text: "Get my site cited more often in AI answers" },
  ];
  return (
    <ul className="o-tiles" aria-label="Suggested SEO goals">
      {goals.map(({ text: goal, icon: Icon }) => (
        <li key={goal}>
          <button
            type="button"
            disabled={disabled}
            className="o-tile"
            onClick={() => onSelect(goal)}
          >
            <Icon aria-hidden />
            <span className="o-tile-main">
              <b className="line-clamp-3">{goal}</b>
            </span>
            <ArrowUpRightIcon className="o-chev" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}
