import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Btn, ConfirmAction } from "@/client/components/optic";
import { QueryState } from "@/client/components/QueryState";
import { TrashIcon } from "@phosphor-icons/react";
import { bingProjectKey } from "@/client/features/bing/bingQueries";
import { indexingQueryKeys } from "@/client/features/indexing/indexingShared";
import {
  GhostRows,
  Note,
  Section,
} from "@/client/features/settings/optic/layout";
import { submitSitemaps, updateSitemaps } from "@/serverFunctions/sitemaps";
import type { SitemapEngine } from "@/shared/sitemaps";
import { AddSitemapForm } from "./AddSitemapForm";
import { SitemapRow, SitemapSection, TrackedBadges } from "./SitemapRows";
import {
  sitemapsKey,
  sitemapsOptions,
  type SitemapsData,
} from "./sitemapQueries";

type SitemapChanges = Omit<
  Parameters<typeof updateSitemaps>[0]["data"],
  "projectId"
>;

const ENGINE_NAMES = { google: "Google", bing: "Bing" } as const;

/**
 * The project's sitemaps: the tracked list with each one's Google and Bing
 * coverage, detected suggestions to confirm, sitemaps only an engine knows,
 * and submitting the missing ones.
 */
export function SitemapsCard({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const query = useQuery(sitemapsOptions(projectId));

  const update = useMutation({
    mutationFn: (changes: SitemapChanges) =>
      updateSitemaps({ data: { projectId, ...changes } }),
    onSuccess: (result) => {
      if (result.detected?.problem) toast.error(result.detected.problem);
      for (const change of result.changes) {
        if (change.problem) toast.error(change.problem);
      }
      void queryClient.invalidateQueries({ queryKey: sitemapsKey(projectId) });
      // The sitemap watch reads the tracked sitemaps.
      void queryClient.invalidateQueries({
        queryKey: indexingQueryKeys.candidates(projectId),
      });
    },
  });
  const { mutate: applyChanges } = update;

  const submit = useMutation({
    mutationFn: (engine: SitemapEngine) =>
      submitSitemaps({
        data: { projectId, engines: [engine], onlyMissing: true },
      }),
    onSuccess: (result, engine) => {
      const outcome = result[engine];
      const name = ENGINE_NAMES[engine];
      if (outcome?.problem) {
        toast.error(outcome.problem);
      } else if (outcome) {
        const sent = outcome.results.filter((r) => r.status === "submitted");
        const failed = outcome.results.find((r) => r.status === "failed");
        if (failed)
          toast.error(failed.detail ?? `${name} refused ${failed.url}`);
        toast.success(
          `Submitted ${sent.length} sitemap${sent.length === 1 ? "" : "s"} to ${name}.`,
        );
      }
      void queryClient.invalidateQueries({ queryKey: sitemapsKey(projectId) });
      if (engine === "bing") {
        void queryClient.invalidateQueries({
          queryKey: bingProjectKey(projectId),
        });
      }
    },
  });

  // A project without any sitemap rows gets a first detection on its own, so
  // the card opens with suggestions instead of an empty list.
  const autoDetected = useRef(false);
  const data = query.data;
  useEffect(() => {
    if (!data?.canManage || autoDetected.current) return;
    if (data.tracked.length + data.suggested.length + data.ignored.length > 0)
      return;
    autoDetected.current = true;
    applyChanges({ detect: true });
  }, [data, applyChanges]);

  return (
    <Section
      id="sitemaps"
      title="Sitemaps"
      description="The sitemaps OpenSEO tracks for this site, and whether Google Search Console and Bing Webmaster Tools have each one. Detected sitemaps are suggestions until you track them."
      actions={
        data?.canManage ? (
          <Btn
            size="sm"
            pending={update.isPending && update.variables?.detect === true}
            onClick={() => update.mutate({ detect: true })}
          >
            Detect again
          </Btn>
        ) : null
      }
      flush
    >
      <QueryState
        query={query}
        errorFallback="Could not load sitemaps."
        loading={<GhostRows rows={3} label="Loading sitemaps" />}
      >
        {(sitemaps) => (
          <SitemapsBody
            projectId={projectId}
            data={sitemaps}
            busy={update.isPending}
            onChange={(changes) => update.mutate(changes)}
            submitting={submit.isPending ? submit.variables : null}
            onSubmit={(engine) => submit.mutate(engine)}
          />
        )}
      </QueryState>
    </Section>
  );
}

function SitemapsBody({
  projectId,
  data,
  busy,
  onChange,
  submitting,
  onSubmit,
}: {
  projectId: string;
  data: SitemapsData;
  busy: boolean;
  onChange: (changes: SitemapChanges) => void;
  submitting: SitemapEngine | null | undefined;
  onSubmit: (engine: SitemapEngine) => void;
}) {
  const { canManage } = data;
  const [removing, setRemoving] = useState<string | null>(null);
  const readOnlyGoogle = data.google.connected && !data.google.canSubmit;
  const rowActions = (url: string) =>
    canManage ? (
      <>
        <Btn
          size="sm"
          disabled={busy}
          onClick={() => onChange({ track: [url] })}
        >
          Track
        </Btn>
        <Btn
          size="sm"
          variant="quiet"
          disabled={busy}
          onClick={() => onChange({ ignore: [url] })}
        >
          Ignore
        </Btn>
      </>
    ) : null;
  const noTracked = data.tracked.length === 0;
  const hasNotes =
    readOnlyGoogle ||
    Boolean(data.google.problem) ||
    noTracked ||
    data.bing.stale;

  return (
    <>
      {hasNotes ? (
        <div className="fk-ix-body">
          {readOnlyGoogle ? (
            <Note tone="warn">
              <p>
                Search Console is connected with read-only access. Reconnect
                Search Console to let OpenSEO submit sitemaps.
              </p>
              <p>
                <Link
                  to="/p/$projectId/settings/integrations"
                  params={{ projectId }}
                  hash="search-console"
                >
                  Open Search Console settings
                </Link>
              </p>
            </Note>
          ) : null}
          {data.google.problem ? (
            <Note tone="warn">{data.google.problem}</Note>
          ) : null}
          {noTracked ? (
            <p className="text-(--o-ink-2)">
              No tracked sitemaps yet.{" "}
              {data.suggested.length > 0
                ? "Track the suggested ones below to compare them with Google and Bing."
                : "Add your sitemap below."}
            </p>
          ) : null}
          {data.bing.stale ? (
            <p className="text-(--o-ink-2)">
              Bing data may be out of date
              {data.bing.lastSyncError
                ? ` (last sync failed: ${data.bing.lastSyncError})`
                : ""}
              .{" "}
              <Link
                className="o-dash-inline-link"
                to="/p/$projectId/bing"
                params={{ projectId }}
              >
                Sync Bing now
              </Link>{" "}
              before submitting what looks missing.
            </p>
          ) : null}
        </div>
      ) : null}
      <SitemapSection
        title="Tracked"
        total={data.tracked.length}
        action={
          canManage
            ? (["google", "bing"] as const).map((engine) => (
                <Btn
                  key={engine}
                  size="sm"
                  pending={submitting === engine}
                  disabled={
                    data.missing[engine] === 0 ||
                    !data[engine].connected ||
                    (engine === "google" && readOnlyGoogle)
                  }
                  title={
                    engine === "google" && readOnlyGoogle
                      ? "Reconnect Search Console to let OpenSEO submit sitemaps."
                      : undefined
                  }
                  onClick={() => onSubmit(engine)}
                >
                  Submit missing to {ENGINE_NAMES[engine]} (
                  {data.missing[engine]})
                </Btn>
              ))
            : null
        }
      >
        {data.tracked.map((row) => (
          <SitemapRow
            key={row.url}
            url={row.url}
            badges={<TrackedBadges row={row} bingStale={data.bing.stale} />}
            actions={
              canManage ? (
                <button
                  type="button"
                  className="o-btn o-btn-quiet o-sm o-icon-btn"
                  aria-label={`Stop tracking ${row.url}`}
                  title="Stop tracking"
                  disabled={busy}
                  onClick={() => setRemoving(row.url)}
                >
                  <TrashIcon aria-hidden />
                </button>
              ) : null
            }
          />
        ))}
      </SitemapSection>

      <SitemapSection
        title="Suggested"
        total={data.suggested.length}
        description="Found in robots.txt or at /sitemap.xml. Track the ones that are yours; ignored ones aren't suggested again."
        action={
          canManage && data.suggested.length > 1 ? (
            <Btn
              size="sm"
              disabled={busy}
              onClick={() =>
                onChange({ track: data.suggested.map((row) => row.url) })
              }
            >
              Track all
            </Btn>
          ) : null
        }
      >
        {data.suggested.map((row) => (
          <SitemapRow
            key={row.url}
            url={row.url}
            actions={rowActions(row.url)}
          />
        ))}
      </SitemapSection>

      <SitemapSection
        title="Unknown to OpenSEO"
        total={data.engineOnly.length}
        description="Registered in Google or Bing but not tracked here, often an old sitemap. Track it if it's current, or ignore it."
      >
        {data.engineOnly.map((row) => (
          <SitemapRow
            key={row.url}
            url={row.url}
            badges={
              <span>
                In{" "}
                {[row.google ? "Google" : null, row.bing ? "Bing" : null]
                  .filter(Boolean)
                  .join(" and ")}
              </span>
            }
            actions={rowActions(row.url)}
          />
        ))}
      </SitemapSection>

      {data.ignored.length > 0 ? (
        <details className="fk-ix-ignored">
          <summary>Ignored ({data.ignored.length})</summary>
          <ul className="fk-ix-rows">
            {data.ignored.map((row) => (
              <SitemapRow
                key={row.url}
                url={row.url}
                actions={
                  canManage ? (
                    <Btn
                      size="sm"
                      disabled={busy}
                      onClick={() => onChange({ track: [row.url] })}
                    >
                      Track
                    </Btn>
                  ) : null
                }
              />
            ))}
          </ul>
        </details>
      ) : null}

      <div className="fk-ix-foot">
        {canManage ? (
          <AddSitemapForm onAdd={(url) => onChange({ add: [url] })} />
        ) : (
          <p className="text-(--o-ink-2)">
            Ask an organization owner or admin to change this project&rsquo;s
            sitemaps.
          </p>
        )}
      </div>
      {removing ? (
        <ConfirmAction
          title="Stop tracking this sitemap?"
          confirmLabel="Stop tracking"
          onClose={() => setRemoving(null)}
          onConfirm={() => {
            onChange({ remove: [removing] });
            setRemoving(null);
          }}
        >
          OpenSEO stops comparing {removing} with Google and Bing and stops
          watching it for new URLs. Nothing changes in Search Console or Bing.
        </ConfirmAction>
      ) : null}
    </>
  );
}
