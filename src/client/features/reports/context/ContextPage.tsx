import { ProjectSettingsPage } from "@/client/features/projects/ProjectPage";
import { useEffect, useMemo, useRef, useState } from "react";
import { isDeepEqual } from "remeda";
import { brandPatternSchema } from "@/shared/brand-patterns";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { WarningIcon, ArrowClockwiseIcon } from "@phosphor-icons/react";
import {
  ConfirmAction,
  Panel,
  SectionMessage,
  Spinner,
} from "@/client/components/optic";
import { aiVisibilityKey } from "@/client/features/ai-visibility/shared";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import {
  projectContextQueryKey,
  useContextUpdate,
  type ProjectContextData,
} from "@/client/features/projects/project-context/shared";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { getProjectContext } from "@/serverFunctions/projectContext";
import {
  PROJECT_CONTEXT_SECTION_KEYS,
  PROJECT_CONTEXT_SECTION_LABELS,
  type ProjectContextUpdate,
} from "@/types/schemas/projectContext";
import {
  BusinessPanel,
  storedBusiness,
  type BusinessDrafts,
  type BusinessKey,
} from "./BusinessPanel";
import { CompetitorsPanel, KeyPagesPanel } from "./EntryPanels";
import { CustomSectionsPanel, ResearchLogPanel } from "./NotesPanels";
import { Outline, type OutlineItem } from "./Outline";
import { SaveDock } from "./SaveDock";

const BUSINESS_KEYS: BusinessKey[] = ["brand", ...PROJECT_CONTEXT_SECTION_KEYS];

/**
 * What agents know about the project, as one long form: the business in prose,
 * then the lists agents keep (competitors, key pages, custom sections, the
 * research log). Remount it on project changes so no draft carries over to
 * another project.
 */
export function ContextPage({ projectId }: { projectId: string }) {
  const contextQuery = useQuery({
    queryKey: projectContextQueryKey(projectId),
    queryFn: () => getProjectContext({ data: { projectId } }),
    // This page exists to inspect what agents just wrote; the app-wide
    // 5-minute staleTime could hide recent edits.
    staleTime: 0,
  });
  const context = contextQuery.data;

  let body;
  if (contextQuery.isPending) {
    body = <ContextLoading />;
  } else if (!context) {
    body = (
      <Panel>
        <SectionMessage
          icon={WarningIcon}
          tone="bad"
          title="Couldn't load the project context"
          actions={
            <button
              type="button"
              className="o-btn o-btn-secondary o-sm"
              disabled={contextQuery.isFetching}
              onClick={() => void contextQuery.refetch()}
            >
              {contextQuery.isFetching ? (
                <Spinner size="xs" />
              ) : (
                <ArrowClockwiseIcon aria-hidden />
              )}
              Try again
            </button>
          }
        >
          {getStandardErrorMessage(contextQuery.error, "Something went wrong.")}
        </SectionMessage>
      </Panel>
    );
  }

  return (
    <div className="o-area-reports">
      {context ? (
        <ContextForm projectId={projectId} context={context} />
      ) : (
        <ProjectSettingsPage projectId={projectId}>{body}</ProjectSettingsPage>
      )}
    </div>
  );
}

function ContextForm({
  projectId,
  context,
}: {
  projectId: string;
  context: ProjectContextData;
}) {
  const queryClient = useQueryClient();
  const update = useContextUpdate(projectId);
  // Only the fields the user touched are pinned; the rest render straight from
  // the query, so a write from an agent shows up on refetch.
  const [drafts, setDrafts] = useState<BusinessDrafts>({});
  const [patternDraft, setPatternDraft] = useState<string[] | null>(null);
  const patterns = patternDraft ?? context.brandPatterns;
  const patternErrors = useMemo(
    () =>
      patterns.map(
        (pattern) =>
          brandPatternSchema.safeParse(pattern).error?.issues[0]?.message,
      ),
    [patterns],
  );
  const invalid = patternErrors.some(Boolean);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const stored = storedBusiness(context);

  const valueOf = (key: BusinessKey) => drafts[key] ?? stored[key];
  // Content is trimmed server-side, so compare trimmed values; otherwise a
  // stray newline leaves the form permanently unsaved.
  const changed = BUSINESS_KEYS.filter(
    (key) => valueOf(key).trim() !== stored[key],
  );
  const changedLabels = changed.map((key) =>
    key === "brand" ? "Brand name" : PROJECT_CONTEXT_SECTION_LABELS[key],
  );
  if (patternDraft) changedLabels.push("Brand patterns");

  const setDraft = (key: BusinessKey, value: string) =>
    setDrafts((current) => {
      // A draft that matches the store is no draft at all: drop it, so an
      // edit typed and then undone doesn't pin the field against agent writes.
      if (value === stored[key]) {
        const { [key]: _dropped, ...rest } = current;
        return rest;
      }
      return { ...current, [key]: value };
    });

  const save = () => {
    if (update.isPending || !changedLabels.length || invalid) return;
    const brandChanged = changed.includes("brand");
    const ops: ProjectContextUpdate[] = changed.map((key) =>
      key === "brand"
        ? { brandName: valueOf("brand").trim() }
        : { section: key, content: valueOf(key).trim() },
    );
    if (patternDraft) ops.push({ brandPatterns: patternDraft });
    update.mutate(ops, {
      onSuccess: (next) => {
        setPatternDraft((current) =>
          current === patternDraft ? null : current,
        );
        // Unpin every draft the save made redundant, so those fields render
        // from the query again (a pinned draft would silently overwrite a
        // later agent write on the next save). Anything typed while the
        // request was in flight still differs and stays pinned.
        const saved = storedBusiness(next);
        setDrafts((current) => {
          const kept: BusinessDrafts = {};
          for (const key of BUSINESS_KEYS) {
            const value = current[key];
            if (value !== undefined && value.trim() !== saved[key]) {
              kept[key] = value;
            }
          }
          return kept;
        });
        if (brandChanged || patternDraft) {
          void queryClient.invalidateQueries({
            queryKey: aiVisibilityKey(projectId),
          });
          void queryClient.invalidateQueries({
            queryKey: projectsQueryOptions().queryKey,
          });
        }
      },
    });
  };

  // Cmd/Ctrl+S saves, from anywhere on the page.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "s" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      saveRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // A link to a field (#writing_preferences from the template builder) lands
  // once the fields exist, which is after the router's own hash scroll.
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (!hash) return;
    const el = document.getElementById(decodeURIComponent(hash));
    el?.scrollIntoView({ block: "start" });
    el?.querySelector<HTMLElement>("input, textarea")?.focus({
      preventScroll: true,
    });
  }, []);

  const filled = (key: BusinessKey) =>
    changed.includes(key) || (key === "brand" && patternDraft)
      ? "unsaved"
      : stored[key] || (key === "brand" && patterns.length)
        ? "filled"
        : "empty";
  const outline: OutlineItem[] = [
    {
      anchor: "cx-business",
      label: "The business",
      fields: BUSINESS_KEYS.map((key) => ({
        anchor: key,
        label:
          key === "brand" ? "Brand name" : PROJECT_CONTEXT_SECTION_LABELS[key],
        state: filled(key),
      })),
    },
    {
      anchor: "cx-competitors",
      label: "Competitors",
      count: context.competitors.length,
    },
    {
      anchor: "cx-key-pages",
      label: "Key pages",
      count: context.keyPages.length,
    },
    {
      anchor: "cx-custom",
      label: "Custom sections",
      count: context.customSections.length,
    },
    {
      anchor: "cx-log",
      label: "Research log",
      count: context.researchLog.length,
    },
  ];

  return (
    <>
      <ProjectSettingsPage
        projectId={projectId}
        dock={
          <SaveDock
            count={changedLabels.length}
            invalid={invalid}
            pending={update.isPending}
            onSave={save}
            onDiscard={() => setConfirmDiscard(true)}
          />
        }
      >
        <div className="o-cx">
          <div className="o-cx-main">
            <BusinessPanel
              projectId={projectId}
              context={context}
              drafts={drafts}
              onDraft={setDraft}
              patterns={patterns}
              patternErrors={patternErrors}
              patternsChanged={!!patternDraft}
              onPatternsChange={(next) =>
                setPatternDraft(
                  isDeepEqual(next, context.brandPatterns) ? null : next,
                )
              }
            />
            <CompetitorsPanel
              projectId={projectId}
              competitors={context.competitors}
            />
            <KeyPagesPanel projectId={projectId} keyPages={context.keyPages} />
            <CustomSectionsPanel
              projectId={projectId}
              customSections={context.customSections}
            />
            <ResearchLogPanel
              projectId={projectId}
              researchLog={context.researchLog}
            />
          </div>
          <Outline items={outline} />
        </div>
      </ProjectSettingsPage>
      {confirmDiscard ? (
        <ConfirmAction
          title={`Discard ${changedLabels.length === 1 ? "this change" : `${changedLabels.length} changes`}?`}
          confirmLabel="Discard"
          onClose={() => setConfirmDiscard(false)}
          onConfirm={() => {
            setDrafts({});
            setPatternDraft(null);
            setConfirmDiscard(false);
          }}
        >
          {changedLabels.length > 1
            ? `${new Intl.ListFormat("en", { type: "conjunction" }).format(
                changedLabels,
              )} go back to what is saved.`
            : null}
        </ConfirmAction>
      ) : null}
    </>
  );
}

/** The page's shape while the context loads. */
function ContextLoading() {
  return (
    <div className="o-cx" aria-busy>
      <div className="o-cx-main">
        <Panel className="o-cx-panel">
          <header className="o-res-head">
            <span className="o-ghost" style={{ width: 120, height: 12 }} />
          </header>
          <div className="o-cx-fields" aria-hidden>
            {[32, 88, 88, 88].map((height, index) => (
              <div key={index} className="o-fld">
                <span className="o-ghost" style={{ width: 110 }} />
                <span
                  className="o-ghost"
                  style={{ height, marginTop: 14, borderRadius: 9 }}
                />
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
