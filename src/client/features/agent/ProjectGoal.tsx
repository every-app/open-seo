import { useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  ChartLineUpIcon,
  MagnifyingGlassIcon,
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

type GoalProps = { projectId: string; site: string };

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

export function ProjectGoal({ projectId, site }: GoalProps) {
  const context = useGoalContext(projectId);
  const goal = savedGoal(context.data);
  const [open, setOpen] = useState(false);
  const title = !context.data
    ? "SEO goal"
    : goal
      ? "Edit SEO goal"
      : "Set your SEO goal";
  const close = () => setOpen(false);
  return (
    <>
      <Btn
        icon={<TargetIcon />}
        aria-label={title}
        title={title}
        onClick={() => setOpen(true)}
      >
        <span>{title}</span>
      </Btn>
      {open &&
        (context.data ? (
          <GoalEditor
            projectId={projectId}
            site={site}
            goal={goal}
            title={title}
            keyPages={context.data.keyPages}
            close={close}
          />
        ) : (
          <GlassDialog title={title} onClose={close} closeButton>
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

function GoalEditor({
  projectId,
  site,
  title,
  goal,
  keyPages,
  close,
}: GoalProps & {
  title: string;
  goal: string;
  keyPages: ProjectContextData["keyPages"];
  close: () => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const update = useContextUpdate(projectId);
  const value = draft ?? goal;
  return (
    <GlassDialog
      className="agent-goal"
      title={title}
      description={
        <>
          Give the agent a goal to guide its recommendations for{" "}
          <strong>{site}</strong>.
        </>
      }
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
          keyPages={keyPages}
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
    </GlassDialog>
  );
}

export function AgentWelcome({
  projectId,
  site,
  started,
  introduce,
  children,
}: GoalProps & {
  started: boolean;
  introduce: () => void;
  children: ReactNode;
}) {
  const context = useGoalContext(projectId);
  const [edit, setEdit] = useState<{ original: string; value: string }>();
  const original = edit?.original ?? savedGoal(context.data);
  const draft = edit?.value ?? original;
  const setDraft = (value: string) => setEdit({ original, value });
  const field = useRef<HTMLTextAreaElement>(null);
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      saveProjectGoal({
        data: { projectId, goal: draft.trim(), expected: original },
      }),
    onSuccess(current) {
      void client.invalidateQueries({
        queryKey: projectContextQueryKey(projectId),
      });
      if (current !== null && current !== draft.trim()) {
        setEdit({ original: current, value: draft });
        return;
      }
      introduce();
    },
  });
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
            <form
              className="agent-compose"
              onSubmit={(event) => {
                event.preventDefault();
                if (!draft.trim() || save.isPending) return;
                save.mutate();
              }}
            >
              <div className="agent-input">
                <Textarea
                  ref={field}
                  aria-label="SEO goal"
                  rows={2}
                  maxLength={PROSE_MAX_CHARS}
                  disabled={save.isPending}
                  placeholder="Type your SEO goal or choose one below…"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
              </div>
              <div className="agent-controls">
                <Btn
                  variant="primary"
                  type="submit"
                  pending={save.isPending}
                  disabled={!draft.trim()}
                >
                  {original
                    ? draft.trim() === original
                      ? "Continue"
                      : "Update goal"
                    : "Save goal"}{" "}
                  <ArrowRightIcon aria-hidden />
                </Btn>
              </div>
            </form>
            {save.data != null && (
              <p role="alert" className="agent-error wrap-anywhere">
                {save.data ? (
                  <>
                    The project goal changed to “{save.data}”. Update again to
                    replace it.
                  </>
                ) : (
                  "The project goal was cleared. Save again to set a new goal."
                )}
              </p>
            )}
            {save.isError && (
              <p className="agent-error" role="alert">
                {getStandardErrorMessage(save.error)}
              </p>
            )}
            <div className="agent-goal-suggestions">
              <GoalSuggestions
                projectId={projectId}
                disabled={save.isPending}
                keyPages={context.data?.keyPages ?? []}
                onSelect={(goal) => {
                  setDraft(goal);
                  field.current?.focus();
                }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function GoalSuggestions({
  disabled,
  projectId,
  keyPages,
  onSelect,
}: {
  projectId: string;
  disabled?: boolean;
  keyPages: ProjectContextData["keyPages"];
  onSelect: (goal: string) => void;
}) {
  const query = useQuery({
    ...keywordSuggestionsQueryOptions(projectId),
    retry: false,
  });
  if (query.isPending)
    return <SkeletonRows label="Loading suggested goals" rows={3} />;

  const [first, second] = query.data?.suggestions ?? [];
  const topic =
    keyPages.find((page) => page.topic && page.topic !== first?.keyword)
      ?.topic ?? second?.keyword;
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
      text: topic
        ? `Grow organic traffic for “${topic}”`
        : "Grow traffic to my most important pages",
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
              <b>{goal}</b>
            </span>
            <ArrowUpRightIcon className="o-chev" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}
