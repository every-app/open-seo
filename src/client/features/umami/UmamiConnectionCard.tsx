import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChartBarIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Btn, ConfirmAction, Panel } from "@/client/components/optic";
import { QueryError } from "@/client/components/QueryState";
import { Note } from "@/client/features/settings/optic/layout";
import { UmamiCredentialsForm } from "@/client/features/umami/UmamiCredentialsForm";
import {
  umamiConnectionOptions,
  umamiErrorMessage,
  umamiProjectKey,
} from "@/client/features/umami/umamiQueries";
import { UmamiWebsitePicker } from "@/client/features/umami/UmamiWebsitePicker";
import {
  disconnectUmami,
  selectUmamiWebsite,
  type getUmamiConnection,
} from "@/serverFunctions/umami";

type UmamiConnection = Awaited<ReturnType<typeof getUmamiConnection>>;

/**
 * Connects one project to an Umami website: save Umami Cloud or self-hosted
 * credentials, then pick a website (the user's own or a team's). Members who
 * can't manage integrations see the connection read-only.
 */
export function UmamiConnectionCard({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const connectionQuery = useQuery(umamiConnectionOptions(projectId));
  const connection = connectionQuery.data;
  const [changing, setChanging] = useState(false);
  const [editingCredentials, setEditingCredentials] = useState(false);
  const titleId = useId();
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: umamiProjectKey(projectId) });

  const select = useMutation({
    meta: { errorToast: false },
    mutationFn: (websiteId: string) =>
      selectUmamiWebsite({ data: { projectId, websiteId } }),
    onSuccess: ({ websiteName }) => {
      toast.success(`Umami connected to ${websiteName || "the website"}.`);
      setChanging(false);
      void refresh();
      void queryClient.invalidateQueries({
        queryKey: ["dashboardActivation", projectId],
      });
    },
  });

  return (
    <Panel className="o-ws-gcard" labelledBy={titleId}>
      <header className="o-ws-gcard-head">
        <ChartBarIcon className="o-ws-gcard-logo" aria-hidden />
        <h2 className="o-panel-title" id={titleId}>
          Umami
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
            fallback="Couldn't check this project's Umami connection."
            onRetry={() => void connectionQuery.refetch()}
            isRetrying={connectionQuery.isFetching}
          />
        ) : connection.connected && !changing ? (
          <UmamiConnectedState
            projectId={projectId}
            connection={connection}
            onChange={() => {
              select.reset();
              setChanging(true);
            }}
          />
        ) : !connection.canManage ? (
          <p className="o-ws-gcard-desc">
            Umami isn&rsquo;t connected to this project yet.
          </p>
        ) : (
          <>
            {connection.connected ? null : (
              <p className="o-ws-gcard-desc">
                Use your Umami analytics in OpenSEO: organic visitors on the
                dashboard, and for agents the landing pages, sources, events and
                search opportunities scored with real visits. Used wherever
                Google Analytics isn&rsquo;t connected.
              </p>
            )}
            {!connection.hasCredentials || editingCredentials ? (
              <UmamiCredentialsForm
                projectId={projectId}
                initialMode={connection.mode ?? "cloud"}
                replacing={connection.hasCredentials}
                onSaved={() => {
                  setEditingCredentials(false);
                  void refresh();
                }}
                onCancel={
                  connection.hasCredentials
                    ? () => setEditingCredentials(false)
                    : undefined
                }
              />
            ) : (
              <>
                <CredentialSummary
                  connection={connection}
                  onReplace={() => setEditingCredentials(true)}
                />
                <UmamiWebsitePicker
                  projectId={projectId}
                  saving={select.isPending}
                  onSave={(websiteId) => select.mutate(websiteId)}
                  onCancel={
                    connection.connected ? () => setChanging(false) : undefined
                  }
                />
              </>
            )}
            {select.isError ? (
              <QueryError
                fallback={umamiErrorMessage(
                  select.error,
                  "Couldn't use that website.",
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

function credentialLabel(connection: UmamiConnection): string {
  return connection.mode === "cloud"
    ? `Umami Cloud · API key ••••${connection.credentialHint ?? ""}`
    : `${connection.instanceUrl ?? "Self-hosted"} · user ${connection.credentialHint ?? ""}`;
}

function CredentialSummary({
  connection,
  onReplace,
}: {
  connection: UmamiConnection;
  onReplace: () => void;
}) {
  return (
    <div className="fk-keyline">
      <p className="min-w-0 break-all">{credentialLabel(connection)}</p>
      <Btn variant="quiet" size="sm" onClick={onReplace}>
        Change
      </Btn>
    </div>
  );
}

/** The connected website, where it's read from, and the actions on it. */
function UmamiConnectedState({
  projectId,
  connection,
  onChange,
}: {
  projectId: string;
  connection: UmamiConnection;
  onChange: () => void;
}) {
  const queryClient = useQueryClient();
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const disconnect = useMutation({
    mutationFn: () => disconnectUmami({ data: { projectId } }),
    onSuccess: () => {
      setConfirmingDisconnect(false);
      toast.success("Umami disconnected from this project");
      void queryClient.invalidateQueries({
        queryKey: umamiProjectKey(projectId),
      });
      void queryClient.invalidateQueries({
        queryKey: ["dashboardActivation", projectId],
      });
    },
  });
  const website = connection.website;

  return (
    <>
      <div className="o-ws-gcard-prop">
        <p className="o-ws-gcard-prop-name">
          {website?.name || website?.domain || website?.id}
          {website?.domain && website.name ? (
            <span className="font-normal text-(--o-ink-2)">
              {" "}
              · {website.domain}
            </span>
          ) : null}
        </p>
        <p className="o-ws-gcard-prop-meta">
          <span>
            {credentialLabel(connection)}
            {website?.teamId ? " · team website" : ""}
          </span>
          {connection.connectedBy ? (
            <span>Connected by {connection.connectedBy}</span>
          ) : null}
        </p>
      </div>

      {connection.lastError ? (
        <Note tone="warn">
          <p className="font-medium">Umami refused the last read</p>
          <p className="break-words">{connection.lastError}</p>
        </Note>
      ) : null}

      {connection.canManage ? (
        <div className="o-ws-gcard-actions">
          <Btn
            variant="quiet"
            size="sm"
            className="o-ws-quiet-danger"
            onClick={() => setConfirmingDisconnect(true)}
          >
            Disconnect project
          </Btn>
          <Btn size="sm" onClick={onChange}>
            Change website or credentials
          </Btn>
        </div>
      ) : null}

      {confirmingDisconnect ? (
        <ConfirmAction
          title="Disconnect Umami?"
          confirmLabel="Disconnect"
          pending={disconnect.isPending}
          onConfirm={() => disconnect.mutate()}
          onClose={() => setConfirmingDisconnect(false)}
        >
          OpenSEO deletes the saved Umami credentials for this project and stops
          reading {website?.name || "the website"}. Your data in Umami
          isn&rsquo;t touched.
        </ConfirmAction>
      ) : null}
    </>
  );
}
