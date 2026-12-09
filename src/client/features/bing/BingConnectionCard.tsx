import { useId, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BinocularsIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Btn, ConfirmAction, Panel } from "@/client/components/optic";
import { QueryError } from "@/client/components/QueryState";
import { BingApiKeyForm } from "@/client/features/bing/BingApiKeyForm";
import { BingConnectedState } from "@/client/features/bing/BingConnectedState";
import {
  bingConnectionOptions,
  bingErrorMessage,
  bingKeyStatusOptions,
  bingProjectKey,
} from "@/client/features/bing/bingQueries";
import { BingSitePicker } from "@/client/features/bing/BingSitePicker";
import { formatRelativeTime } from "@/client/lib/relative-time";
import { deleteBingApiKey, setBingSite } from "@/serverFunctions/bing";

/**
 * Connects one project to Bing Webmaster Tools: save an API key, pick one of
 * the account's verified sites, then watch the daily sync. Members who can't
 * manage integrations see the connection read-only.
 */
export function BingConnectionCard({
  projectId,
  notice,
}: {
  projectId: string;
  /** Shown under the connected site, such as a sitemap coverage alert. */
  notice?: ReactNode;
}) {
  const queryClient = useQueryClient();
  const connectionQuery = useQuery(bingConnectionOptions(projectId));
  const connection = connectionQuery.data;
  const [changing, setChanging] = useState(false);
  const titleId = useId();

  const setSite = useMutation({
    meta: { errorToast: false },
    mutationFn: (siteUrl: string) =>
      setBingSite({ data: { projectId, siteUrl } }),
    onSuccess: () => {
      toast.success(
        "Bing Webmaster Tools connected. The first sync starts within a few minutes.",
      );
      setChanging(false);
      void queryClient.invalidateQueries({
        queryKey: bingProjectKey(projectId),
      });
    },
  });

  return (
    <Panel className="o-ws-gcard" labelledBy={titleId}>
      <header className="o-ws-gcard-head">
        <BinocularsIcon className="o-ws-gcard-logo fk-bing-logo" aria-hidden />
        <h2 className="o-panel-title" id={titleId}>
          Bing Webmaster Tools
        </h2>
        {connection ? (
          <span
            className="o-ws-status"
            data-tone={connection.connected ? "ok" : undefined}
          >
            {connection.connected ? "Connected" : "Not connected"}
          </span>
        ) : null}
      </header>
      <div className="o-ws-gcard-body">
        {connectionQuery.isPending ? (
          <div
            role="status"
            aria-label="Loading connection"
            className="o-ws-gcard-wait"
          >
            <span className="o-ghost" style={{ width: "62%" }} />
            <span className="o-ghost" style={{ width: 120, height: 28 }} />
          </div>
        ) : !connection ? (
          <QueryError
            error={connectionQuery.error}
            fallback="Couldn't check this project's Bing connection."
            onRetry={() => void connectionQuery.refetch()}
            isRetrying={connectionQuery.isFetching}
          />
        ) : connection.connected && !changing ? (
          <>
            <BingConnectedState
              projectId={projectId}
              connection={connection}
              onChangeSite={() => {
                setSite.reset();
                setChanging(true);
              }}
            />
            {notice}
          </>
        ) : !connection.canManage ? (
          <p className="o-ws-gcard-desc">
            Bing Webmaster Tools isn&rsquo;t connected to this project yet.
          </p>
        ) : (
          <>
            {connection.connected ? null : (
              <p className="o-ws-gcard-desc">
                See your Bing clicks, impressions, crawl problems and backlinks
                next to Google. Bing also powers Copilot, ChatGPT search and
                DuckDuckGo. OpenSEO syncs once a day and keeps the history, so
                it grows past the six months Bing shows.
              </p>
            )}
            <BingKeySection
              projectId={projectId}
              saving={setSite.isPending}
              onConnect={(siteUrl) => setSite.mutate(siteUrl)}
              onCancel={
                connection.connected ? () => setChanging(false) : undefined
              }
            />
            {setSite.isError ? (
              <QueryError
                fallback={bingErrorMessage(
                  setSite.error,
                  "Couldn't connect that site.",
                )}
              />
            ) : null}
          </>
        )}
        {connection && !connection.canManage ? (
          <p className="o-ws-gcard-hint">
            Ask an organization owner or admin to change this project&rsquo;s
            connection.
          </p>
        ) : null}
      </div>
    </Panel>
  );
}

/** The member's key (saved, replaced, removed) and, once saved, the sites it
 *  can read. */
function BingKeySection({
  projectId,
  saving,
  onConnect,
  onCancel,
}: {
  projectId: string;
  saving: boolean;
  onConnect: (siteUrl: string) => void;
  onCancel?: () => void;
}) {
  const queryClient = useQueryClient();
  const keyQuery = useQuery(bingKeyStatusOptions());
  const [replacing, setReplacing] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  const refreshSites = () =>
    queryClient.invalidateQueries({ queryKey: bingProjectKey(projectId) });

  const removeKey = useMutation({
    mutationFn: () => deleteBingApiKey(),
    onSuccess: () => {
      setConfirmingRemove(false);
      toast.success("Bing API key removed");
      void queryClient.invalidateQueries({
        queryKey: bingKeyStatusOptions().queryKey,
      });
      void refreshSites();
    },
  });

  if (keyQuery.isPending) {
    return <span className="o-ghost" style={{ width: "100%", height: 32 }} />;
  }
  if (keyQuery.isError) {
    return (
      <QueryError
        error={keyQuery.error}
        fallback="Couldn't check your Bing API key."
        onRetry={() => void keyQuery.refetch()}
        isRetrying={keyQuery.isFetching}
      />
    );
  }

  const { hasKey, keyHint, verifiedAt } = keyQuery.data;
  if (!hasKey || replacing) {
    return (
      <BingApiKeyForm
        replacing={hasKey}
        onSaved={() => {
          setReplacing(false);
          void refreshSites();
        }}
        onCancel={hasKey ? () => setReplacing(false) : onCancel}
      />
    );
  }

  return (
    <>
      <div className="fk-keyline">
        <div className="min-w-0">
          <p>
            Your API key <span className="fk-mono">••••{keyHint}</span>
          </p>
          {verifiedAt ? (
            <p className="text-xs text-(--o-ink-2)">
              Checked with Bing {formatRelativeTime(verifiedAt)}
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          <Btn variant="quiet" size="sm" onClick={() => setReplacing(true)}>
            Replace
          </Btn>
          <Btn
            variant="quiet"
            size="sm"
            className="o-ws-quiet-danger"
            aria-label="Remove your Bing API key"
            disabled={removeKey.isPending}
            onClick={() => setConfirmingRemove(true)}
          >
            Remove
          </Btn>
        </div>
      </div>
      <BingSitePicker
        projectId={projectId}
        saving={saving}
        onSave={onConnect}
        onCancel={onCancel}
      />
      {confirmingRemove ? (
        <ConfirmAction
          title="Remove your Bing API key?"
          confirmLabel="Remove"
          pending={removeKey.isPending}
          onClose={() => setConfirmingRemove(false)}
          onConfirm={() => removeKey.mutate()}
        >
          Projects connected with this key stop syncing until someone saves a
          key and chooses the site again.
        </ConfirmAction>
      ) : null}
    </>
  );
}
