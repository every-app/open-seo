import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { WarningIcon, SparkleIcon } from "@phosphor-icons/react";
import { Panel, Spinner } from "@/client/components/optic";
import { Field, FieldLabel } from "@/client/components/ui/field";
import { Textarea } from "@/client/components/ui/textarea";
import { InsufficientCreditsError } from "@/client/features/billing/InsufficientCreditsError";
import { getErrorCode } from "@/client/lib/error-messages";
import { isEveryAppClientAuthMode } from "@/lib/auth-mode";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { WebsiteResearchProgress } from "@/client/features/projects/WebsiteResearchProgress";
import { OpenRouterKeyGate } from "./OpenRouterKeyGate";
import { WebsiteSetupReview } from "@/client/features/projects/WebsiteSetupReview";
import { startAiResearchSetup } from "@/serverFunctions/ai-visibility";
import { updateProjectContext } from "@/serverFunctions/projectContext";
import { saveProjectWebsiteSetup } from "@/serverFunctions/projectWebsite";
import { PROSE_MAX_CHARS } from "@/types/schemas/projectContext";
import type { SaveProjectWebsiteSetup } from "@/types/schemas/projectWebsite";
import {
  AiQueryError,
  aiResearchKeywordsQueryOptions,
  aiResearchSetupQueryOptions,
  aiRunResultsQueryOptions,
  aiTrackerQueryOptions,
  aiVisibilityKey,
} from "./shared";
import { GateFrame } from "@/client/features/projects/GateFrame";

/** What the page offers once set up, said before setup starts. */
export type AiSetupIntro = { title: string; body: string };

const TRACKING_INTRO: AiSetupIntro = {
  title: "See when AI recommends you",
  body: "We’ll research your brand, suggest the questions your customers ask AI, and track which answers mention or cite you.",
};

/**
 * AI visibility needs a tracker. A project with a website but none confirms
 * the spend here, then the server runs setup once: website research and the
 * onboarding competitor review when the overview or competitors are missing,
 * otherwise one keyword and prompt generation, reusing keywords already saved.
 * The run lives on the server, so leaving or reloading the page finds it
 * again. Both paths end on the page that started setup.
 */
export function AiResearchSetupGate({
  projectId,
  intro = TRACKING_INTRO,
  children,
}: {
  projectId: string;
  intro?: AiSetupIntro;
  children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const setupOptions = aiResearchSetupQueryOptions(projectId);
  const setup = useQuery(setupOptions);
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: aiVisibilityKey(projectId) }),
      queryClient.invalidateQueries({
        queryKey: ["projectContext", projectId],
      }),
      queryClient.invalidateQueries({
        queryKey: projectsQueryOptions().queryKey,
      }),
    ]);
  const start = useMutation({
    mutationFn: () => startAiResearchSetup({ data: { projectId } }),
    onSuccess: (data) => queryClient.setQueryData(setupOptions.queryKey, data),
  });
  // A site we can't read, usually because of bot protection, leaves the
  // overview to the user. With one saved, setup no longer reads the site.
  const [overview, setOverview] = useState("");
  const saveOverview = useMutation({
    mutationFn: () =>
      updateProjectContext({
        data: {
          projectId,
          updates: [{ section: "business_overview", content: overview.trim() }],
        },
      }),
    onSuccess: () => {
      // Setup can still fail, so the saved overview mustn't wait for it.
      void queryClient.invalidateQueries({
        queryKey: ["projectContext", projectId],
      });
      start.mutate();
    },
  });
  // Setup writes the tracker, research keywords and a first run. Load what the
  // AI visibility pages read before setup reads ready, so the page that
  // started it doesn't flash what it cached before. A failed load drops that
  // cache instead, so the page loads it again with its own retry and error.
  const loadSetupResults = async () => {
    const tracker = aiTrackerQueryOptions(projectId);
    const keywords = aiResearchKeywordsQueryOptions(projectId);
    await Promise.all([
      queryClient.fetchQuery({ ...tracker, staleTime: 0 }).then(
        ({ recentRuns }) => {
          const runId = recentRuns[0]?.id;
          if (runId)
            return queryClient.prefetchQuery(
              aiRunResultsQueryOptions(projectId, runId),
            );
        },
        () => queryClient.removeQueries({ queryKey: tracker.queryKey }),
      ),
      queryClient
        .fetchQuery({ ...keywords, staleTime: 0 })
        .catch(() =>
          queryClient.removeQueries({ queryKey: keywords.queryKey }),
        ),
    ]);
    await refresh();
  };
  const save = useMutation({
    mutationFn: (accepted: Omit<SaveProjectWebsiteSetup, "projectId">) =>
      saveProjectWebsiteSetup({ data: { ...accepted, projectId } }),
    onSuccess: loadSetupResults,
  });
  const status = setup.data?.status;
  // Setup that finishes anywhere but this gate's save (a background run,
  // another tab) holds the progress screen until the results load, as a saved
  // review keeps its saving state.
  const [lastStatus, setLastStatus] = useState(status);
  const [finishing, setFinishing] = useState(false);
  if (status !== lastStatus) {
    setLastStatus(status);
    const done = lastStatus && lastStatus !== "ready" && status === "ready";
    if (done && !save.isPending) setFinishing(true);
  }
  useEffect(() => {
    if (finishing) void loadSetupResults().finally(() => setFinishing(false));
    // loadSetupResults only reads projectId, which keys this gate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finishing]);
  if (setup.isPending) return null;
  if (setup.isError)
    return (
      <AiQueryError
        error={setup.error}
        retry={() => {
          void setup.refetch();
        }}
      />
    );
  if (status === "ready" && !finishing) return children;
  const data = setup.data;
  // Saved results open without an OpenRouter key; only setup needs one.
  return (
    <OpenRouterKeyGate projectId={projectId}>{renderSetup()}</OpenRouterKeyGate>
  );

  function renderSetup() {
    if (data.review)
      return (
        <GateFrame>
          <WebsiteSetupReview
            projectId={projectId}
            research={data.review}
            saving={save.isPending}
            error={save.isError}
            onSave={(accepted) => save.mutate(accepted)}
          />
        </GateFrame>
      );
    if (status === "running" || start.isPending || finishing)
      return (
        <GateFrame>
          <WebsiteResearchProgress
            missingOverview={data.missingOverview}
            missingCompetitors={data.missingCompetitors}
            note="You can leave the page."
          />
        </GateFrame>
      );
    const failed = status === "failed" || start.isError;
    const unreadable = !start.isError && data.failure === "website_unreadable";
    return (
      <GateFrame>
        <Panel labelledBy="ai-setup-title">
          <div className="o-msg o-msg-page">
            <span className="o-ic">
              <SparkleIcon aria-hidden />
            </span>
            <h3 id="ai-setup-title">{intro.title}</h3>
            <p>{intro.body}</p>
            {getErrorCode(start.error) === "INSUFFICIENT_CREDITS" ? (
              <div className="mt-4">
                <InsufficientCreditsError title="We couldn’t set up AI visibility" />
              </div>
            ) : failed ? (
              <div className="o-error-strip av-error mt-4" role="alert">
                <WarningIcon aria-hidden />
                <span>
                  {unreadable
                    ? "We couldn’t read this website. Its bot protection may be blocking us. Describe your business below and try again, or check the URL in project settings."
                    : !start.isError && data.failure === "subrequest_limit"
                      ? "Setup needs more outgoing requests than Cloudflare Workers Free allows (50). Upgrade to Workers Paid or run the Docker edition, then try again."
                      : isEveryAppClientAuthMode()
                        ? "We couldn’t finish setting up AI visibility. It needs DataForSEO and OpenRouter on your Every App gateway: if they aren’t set up yet, an owner or admin runs pnpm everyapp secret set DATAFORSEO_API_KEY OPENROUTER_API_KEY (or TREG_API_TOKEN in place of DATAFORSEO_API_KEY). Then try again."
                        : "We couldn’t finish setting up AI visibility. Try again."}
                </span>
              </div>
            ) : null}
            {unreadable && (
              <Field className="mt-4 max-w-[520px]">
                <FieldLabel htmlFor="business-overview">
                  What you sell, who buys it, and where
                </FieldLabel>
                <Textarea
                  id="business-overview"
                  value={overview}
                  onChange={(event) => setOverview(event.target.value)}
                  maxLength={PROSE_MAX_CHARS}
                  rows={4}
                />
                {saveOverview.isError && (
                  <p className="text-sm text-(--o-bad)">
                    We couldn’t save your description. Try again.
                  </p>
                )}
              </Field>
            )}
            <div className="o-actions">
              <button
                type="button"
                className="o-btn o-btn-primary"
                disabled={saveOverview.isPending || start.isPending}
                onClick={() =>
                  overview.trim() ? saveOverview.mutate() : start.mutate()
                }
              >
                {saveOverview.isPending ? <Spinner size="xs" /> : null}
                {failed ? "Try again" : "Start research"}
              </button>
              <span className="o-setup-note">
                {isEveryAppClientAuthMode()
                  ? "Uses the DataForSEO and OpenRouter keys on your Every App gateway."
                  : "Research and a first run of your prompts use usage credits."}
              </span>
            </div>
          </div>
        </Panel>
      </GateFrame>
    );
  }
}
