import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CaretRightIcon, SparkleIcon, TargetIcon } from "@phosphor-icons/react";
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
import { getProjectContext } from "@/serverFunctions/projectContext";
import { PROSE_MAX_CHARS } from "@/types/schemas/projectContext";

type GoalProps = { projectId: string; site: string };

export function ProjectGoal({ projectId, site }: GoalProps) {
  const [open, setOpen] = useState(false);
  const context = useQuery({
    queryKey: projectContextQueryKey(projectId),
    queryFn: () => getProjectContext({ data: { projectId } }),
    staleTime: 0,
  });
  const goal =
    context.data?.sections
      .find((section) => section.key === "current_goal")
      ?.content.trim() ?? "";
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
        placeholder="Get 20 demo requests a month from organic search."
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

function GoalSuggestions({
  projectId,
  keyPages,
  onSelect,
}: {
  projectId: string;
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
    first?.reason === KeywordSuggestionReason.CloseToTopThree
      ? `Rank in the top 3 for “${first.keyword}”`
      : first
        ? `Reach page one for “${first.keyword}”`
        : "Get my priority keywords onto page one",
    topic
      ? `Grow organic traffic for “${topic}”`
      : "Grow organic traffic to my most important pages",
    "Turn more search visitors into customers",
  ];

  return (
    <ul className="o-tiles" aria-label="Suggested SEO goals">
      {goals.map((goal) => (
        <li key={goal}>
          <button
            type="button"
            className="o-tile"
            onClick={() => onSelect(goal)}
          >
            <SparkleIcon aria-hidden />
            <span className="o-tile-main">
              <b>{goal}</b>
            </span>
            <CaretRightIcon className="o-chev" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}
