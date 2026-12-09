import { useCallback, useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { identity, sortBy } from "remeda";
import {
  ColumnsIcon,
  ClockCounterClockwiseIcon,
  SealCheckIcon,
  SparkleIcon,
} from "@phosphor-icons/react";
import {
  PageFrame,
  PageHead,
  usePageShortcuts,
} from "@/client/components/optic";
import { SearchTabs } from "@/client/components/optic/SearchTabs";
import { useHostedPlanGate } from "@/client/features/billing/HostedPlanGate";
import { aiTrackerQueryOptions } from "@/client/features/ai-visibility/shared";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import {
  PROMPT_EXPLORER_STALE_TIME_MS,
  buildPromptExplorerQueryKey,
  promptExplorerQueryFn,
  type PromptExplorerSearch,
} from "@/client/features/ai-search/promptExplorerQuery";
import type {
  PromptSearchTabInput,
  SearchTabInput,
} from "@/client/features/search-tabs/types";
import { useSearchTabNavigation } from "@/client/features/search-tabs/useSearchTabNavigation";
import { usePromptExplorerSearchHistory } from "@/client/hooks/usePromptExplorerSearchHistory";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { isDefaultProjectName, ownBrandName } from "@/shared/ai-visibility";
import { projectWebSearchCountry } from "@/shared/prompt-search-countries";
import {
  BRAND_LOOKUP_MAX_INPUT_LENGTH,
  PROMPT_EXPLORER_MAX_PROMPT_LENGTH,
} from "@/types/schemas/ai-search";
import { PlanGate } from "@/client/features/billing/PlanGate";
import { PromptExplorerLoadingState } from "./components/PromptExplorerLoadingState";
import { PromptExplorerResults } from "./components/PromptExplorerResults";
import { PromptSearchBar } from "./components/PromptSearchBar";
import { PromptStartPanels } from "./components/PromptStartPanels";
import { SearchError } from "./components/SearchError";
import { useSearchLifecycle } from "./useSearchLifecycle";

type Props = {
  projectId: string;
  urlState: PromptExplorerSearch;
  /** The project's market, for the resting country hint. */
  projectLocationCode: number | undefined;
  onSubmit: (values: PromptExplorerSearch) => void;
  /** Clears the active search, back to recent searches. */
  onClear: () => void;
};

const GATE_FEATURES = [
  {
    icon: ColumnsIcon,
    title: "Four models side by side",
    body: "Run one prompt across ChatGPT, Claude, Gemini, and Perplexity and compare answers in a single view.",
  },
  {
    icon: SealCheckIcon,
    title: "See what the models cite",
    body: "Every answer lists the sources it drew from, so you can audit where each model gets its information.",
  },
  {
    icon: SparkleIcon,
    title: "Check brand mentions",
    body: "Highlight a brand to see whether it shows up in the answer text or the cited sources.",
  },
];

// The tab strip truncates labels to its width; the tooltip shows the full prompt.
function promptTabLabel(input: SearchTabInput) {
  if (input.type !== "prompt") return "";
  return input.models.length > 1
    ? `${input.prompt} · ${input.models.length} models`
    : input.prompt;
}

/**
 * Prompt Explorer in the Optic finish, a sibling of Keyword Research: the
 * title and open searches on one row, the search bar sticking under them, and
 * the answers below.
 */
export function PromptExplorerPage(props: Props) {
  return (
    <PlanGate
      projectId={props.projectId}
      feature="Prompt Explorer"
      description="Ask one prompt across ChatGPT, Claude, Gemini, and Perplexity at the same time and compare their answers, including which sources each model cites."
      features={GATE_FEATURES}
    >
      <PromptExplorer {...props} />
    </PlanGate>
  );
}

function PromptExplorer({
  projectId,
  urlState,
  projectLocationCode,
  onSubmit,
  onClear,
}: Props) {
  const planStatus = useHostedPlanGate();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [form, setForm] = useState<PromptExplorerSearch>(urlState);
  const [validationError, setValidationError] = useState<string | null>(null);
  const {
    history,
    isLoaded: historyLoaded,
    addSearch,
    removeHistoryItem,
  } = usePromptExplorerSearchHistory(projectId);

  const projectsQuery = useQuery(projectsQueryOptions());
  const trackerQuery = useQuery(aiTrackerQueryOptions(projectId));
  const project = projectsQuery.data?.find((row) => row.id === projectId);
  const trackedOwn = trackerQuery.data?.brands.find((brand) => brand.own)?.name;
  const ownBrand =
    trackedOwn ??
    (project && !isDefaultProjectName(ownBrandName(project))
      ? ownBrandName(project)
      : null);
  const brandSuggestions = [
    ...(ownBrand ? [ownBrand] : []),
    ...(trackerQuery.data?.brands ?? [])
      .filter((brand) => !brand.own)
      .map((brand) => brand.name),
  ].slice(0, 6);
  const defaultCountry =
    (projectLocationCode != null &&
      projectWebSearchCountry(projectLocationCode, form.models)) ||
    "default";

  const trimmedPrompt = urlState.prompt.trim();
  const hasActivePrompt = trimmedPrompt.length > 0;

  const urlInput = useMemo<PromptSearchTabInput | null>(() => {
    const prompt = urlState.prompt.trim();
    if (!prompt) return null;
    return {
      type: "prompt",
      ...urlState,
      prompt,
      highlightBrand: urlState.highlightBrand.trim(),
    };
  }, [urlState]);

  const searchTabs = useSearchTabNavigation({
    storageKey: `prompt-explorer:${projectId}`,
    urlInput,
    getLabel: promptTabLabel,
    navigateToInput: useCallback(
      (input: SearchTabInput | null) => {
        if (input?.type !== "prompt") {
          onClear();
          return;
        }
        const { type: _type, ...search } = input;
        onSubmit(search);
      },
      [onClear, onSubmit],
    ),
  });

  const exploreQuery = useQuery({
    queryKey: buildPromptExplorerQueryKey(projectId, urlState),
    queryFn: () => promptExplorerQueryFn(projectId, urlState),
    // Client-side gate is a UX optimization only; the paywall is enforced
    // in the shared service before any DataForSEO spend,
    // so a stale free-plan window here just yields a rejected request, not cost.
    enabled: hasActivePrompt && planStatus === "paid",
    staleTime: PROMPT_EXPLORER_STALE_TIME_MS,
    gcTime: PROMPT_EXPLORER_STALE_TIME_MS,
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });

  // The project is part of both keys, so switching projects resets the form
  // and records the search in the new project's history.
  const historyKey = [
    projectId,
    trimmedPrompt,
    urlState.highlightBrand.trim(),
    sortBy(urlState.models, identity()).join(","),
    urlState.webSearch,
    urlState.webSearchCountryCode,
  ].join("|");

  useSearchLifecycle({
    // Covers browser back/forward and history links. The route builds a
    // fresh `urlState` object per URL, so compare by value.
    urlKey: `${projectId}:${JSON.stringify(urlState)}`,
    onUrlChange: () => {
      setForm(urlState);
      setValidationError(null);
    },
    historyKey,
    succeeded: hasActivePrompt && exploreQuery.isSuccess,
    onSuccess: () =>
      addSearch({
        prompt: trimmedPrompt,
        highlightBrand: urlState.highlightBrand.trim(),
        models: urlState.models,
        webSearch: urlState.webSearch,
        webSearchCountryCode: urlState.webSearchCountryCode,
      }),
  });

  usePageShortcuts({
    "/": () => {
      const input = inputRef.current;
      input?.focus();
      input?.setSelectionRange(input.value.length, input.value.length);
    },
  });

  const update = <K extends keyof PromptExplorerSearch>(
    key: K,
    value: PromptExplorerSearch[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (validationError) setValidationError(null);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = form.prompt.trim();
    if (trimmed.length === 0) {
      setValidationError("Enter a prompt to ask.");
      inputRef.current?.focus();
      return;
    }
    if (trimmed.length > PROMPT_EXPLORER_MAX_PROMPT_LENGTH) return;
    if (form.highlightBrand.trim().length > BRAND_LOOKUP_MAX_INPUT_LENGTH) {
      setValidationError(
        `Keep the brand under ${BRAND_LOOKUP_MAX_INPUT_LENGTH} characters.`,
      );
      return;
    }
    if (form.models.length === 0) {
      setValidationError("Choose at least one model.");
      return;
    }
    setValidationError(null);
    onSubmit({
      ...form,
      prompt: trimmed,
      highlightBrand: form.highlightBrand.trim(),
    });
  };

  const errorMessage =
    hasActivePrompt && exploreQuery.isError
      ? getStandardErrorMessage(
          exploreQuery.error,
          "We couldn't get answers for this prompt.",
        )
      : null;
  const result = hasActivePrompt ? exploreQuery.data : undefined;
  const retry = () => void exploreQuery.refetch();

  return (
    <PageFrame
      head={
        hasActivePrompt ? (
          <PageHead
            title="Prompt Explorer"
            tabs={
              <SearchTabs
                projectId={projectId}
                tabs={searchTabs.tabs}
                activeTabId={searchTabs.activeTabId}
                onSelect={searchTabs.selectTab}
                onClose={searchTabs.closeTab}
                onViewed={searchTabs.markTabViewed}
              />
            }
            actions={
              <button
                type="button"
                className="o-btn o-btn-quiet o-sm"
                onClick={() => {
                  searchTabs.setActiveTab(null);
                  onClear();
                }}
              >
                <ClockCounterClockwiseIcon aria-hidden />
                Recent searches
              </button>
            }
          />
        ) : (
          <PageHead
            title="Prompt Explorer"
            description="Ask a prompt the way your customers would, and see what each AI model answers and cites."
          />
        )
      }
      band={
        <PromptSearchBar
          form={form}
          update={update}
          onSubmit={handleSubmit}
          validationError={validationError}
          inputRef={inputRef}
          defaultCountry={defaultCountry}
          brandSuggestions={brandSuggestions}
        />
      }
    >
      {!hasActivePrompt ? (
        <PromptStartPanels
          projectId={projectId}
          history={history}
          historyLoaded={historyLoaded}
          onRemove={removeHistoryItem}
          settings={{
            models: form.models,
            webSearch: form.webSearch,
            webSearchCountryCode: form.webSearchCountryCode,
          }}
          ownBrand={ownBrand}
        />
      ) : exploreQuery.isPending ? (
        <PromptExplorerLoadingState models={urlState.models} />
      ) : result ? (
        <>
          {errorMessage ? (
            <SearchError
              title="The models couldn't be asked"
              error={exploreQuery.error}
              message={`${errorMessage} Showing the earlier answers.`}
              onRetry={retry}
              retrying={exploreQuery.isFetching}
              inline
            />
          ) : null}
          <PromptExplorerResults
            key={`${result.fetchedAt}:${historyKey}`}
            result={result}
            projectId={projectId}
            onRetry={retry}
            retrying={exploreQuery.isFetching}
          />
        </>
      ) : errorMessage ? (
        <SearchError
          title="The models couldn't be asked"
          error={exploreQuery.error}
          message={errorMessage}
          onRetry={retry}
          retrying={exploreQuery.isFetching}
          inline={false}
        />
      ) : null}
    </PageFrame>
  );
}
