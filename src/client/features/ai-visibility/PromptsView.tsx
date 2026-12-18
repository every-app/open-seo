import { useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import {
  CaretDownIcon,
  DownloadSimpleIcon,
  BracketsCurlyIcon,
  PlusIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { Panel } from "@/client/components/optic";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import { exportAiVisibilityData } from "@/serverFunctions/ai-visibility";
import { safeHttpUrl } from "@/shared/safe-url";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import type {
  AiObservationRow,
  AiPrompt,
  AiRun,
  AiTrackerState,
} from "@/shared/ai-visibility";
import type { AiTrackerPatch } from "@/types/schemas/ai-visibility";
import { ResultLegend } from "./marks";
import {
  BrandedFilter,
  PromptFilters,
  promptMatches,
  PromptTable,
} from "./PromptTable";
import { AiQueryError, aiDate } from "./shared";

/** The Prompts view of the tracking page's main panel. */
export function PromptsView({
  projectId,
  state,
  currentRun,
  results,
  collecting,
  views,
  onSetup,
  onEdit,
  onReduce,
  onReview,
  reducePending,
}: {
  projectId: string;
  state: AiTrackerState;
  currentRun: AiRun | null;
  results: {
    data: AiObservationRow[] | undefined;
    isLoading: boolean;
    isFetching: boolean;
    error: unknown;
    refetch: () => void;
  };
  collecting: boolean;
  /** The view switch, in the title's place. */
  views: ReactNode;
  onSetup: () => void;
  onEdit: (prompt: AiPrompt) => void;
  onReduce: (patch: AiTrackerPatch) => void;
  onReview: (patch: AiTrackerPatch) => void;
  reducePending: boolean;
}) {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [branded, setBranded] = useState<BrandedFilter>(BrandedFilter.All);
  // Archiving keeps a prompt's history for when it is added back; archived
  // prompts are not listed.
  const prompts = state.prompts.filter((prompt) => !prompt.archived);
  const shownCount = prompts.filter((prompt) =>
    promptMatches(prompt, search, branded),
  ).length;

  return (
    <Panel className="o-results av-view" labelledBy="av-view-title">
      <header className="o-res-head">
        <h2 className="o-sr" id="av-view-title">
          Tracked prompts
        </h2>
        {views}
        <span className="o-grow" />
        {currentRun ? (
          <ExportAnswersMenu projectId={projectId} runId={currentRun.id} />
        ) : null}
        <button
          type="button"
          className="o-btn o-btn-secondary o-sm"
          onClick={onSetup}
        >
          <PlusIcon aria-hidden />
          Add prompts
        </button>
      </header>
      <div className="av-toolbar">
        <PromptFilters
          search={search}
          onSearch={setSearch}
          branded={branded}
          onBranded={setBranded}
        />
      </div>
      {results.error ? (
        <div className="av-strip">
          <AiQueryError
            error={results.error}
            retry={results.refetch}
            retrying={results.isFetching}
          />
        </div>
      ) : null}
      <PromptTable
        edit={{
          projectId,
          scheduled: Boolean(state.tracker?.enabled),
          pending: reducePending,
          onEdit,
          onReduce,
          onReview,
          onOpen: (prompt) =>
            void navigate({
              to: "/p/$projectId/ai-visibility/prompts/$promptId",
              params: { projectId, promptId: prompt.id },
            }),
        }}
        prompts={prompts}
        topics={state.topics}
        search={search}
        branded={branded}
        engines={state.engines}
        rows={results.data}
        loading={results.isLoading}
        onClearFilters={() => {
          setSearch("");
          setBranded(BrandedFilter.All);
        }}
      />
      <footer className="o-res-foot">
        <span>
          {shownCount < prompts.length ? `${shownCount} of ` : ""}
          {prompts.length} {prompts.length === 1 ? "prompt" : "prompts"}
          {collecting
            ? " · collecting the latest answers"
            : currentRun
              ? ` · answers from ${aiDate(currentRun.completedAt ?? currentRun.createdAt)}`
              : null}
        </span>
        <ResultLegend />
      </footer>
    </Panel>
  );
}

/** CSV or JSON of every answer in the run, from a signed download link. */
function ExportAnswersMenu({
  projectId,
  runId,
}: {
  projectId: string;
  runId: string;
}) {
  const exportMutation = useMutation({
    mutationFn: (format: "json" | "csv") =>
      exportAiVisibilityData({
        data: { projectId, runId, branded: "all", format },
      }),
    onSuccess: (result) => {
      const url = safeHttpUrl(result.url);
      if (!url) {
        toast.error("The export link was invalid.");
        return;
      }
      const link = document.createElement("a");
      link.href = url;
      link.download = `ai-visibility.${result.format}`;
      link.rel = "noreferrer";
      link.click();
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={exportMutation.isPending}
        render={<button type="button" className="o-btn o-btn-secondary o-sm" />}
      >
        <DownloadSimpleIcon aria-hidden />
        <span className="o-export-label">Export</span>
        <CaretDownIcon aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-60 p-1.5">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Export the latest run's answers</DropdownMenuLabel>
          <DropdownMenuItem onClick={() => exportMutation.mutate("csv")}>
            <DownloadSimpleIcon aria-hidden />
            Download CSV
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => exportMutation.mutate("json")}>
            <BracketsCurlyIcon aria-hidden />
            Download JSON
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
