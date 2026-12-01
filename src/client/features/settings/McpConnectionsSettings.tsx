import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { TerminalWindowIcon, PlugsIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { toast } from "sonner";
import {
  ConfirmAction,
  DataGrid,
  type GridColumn,
  SectionMessage,
} from "@/client/components/optic";
import { useOrganizations } from "@/client/features/settings/useOrganizations";
import { captureClientEvent } from "@/client/lib/posthog";
import {
  listMcpConnections,
  revokeMcpConnection,
} from "@/serverFunctions/mcp-connections";
import { GhostRows, LoadError, Section } from "./optic/layout";

type McpConnection = Awaited<ReturnType<typeof listMcpConnections>>[number];

export function McpConnectionsSettings() {
  const queryClient = useQueryClient();
  const [disconnecting, setDisconnecting] = useState<McpConnection | null>(
    null,
  );
  const { hasMultiple: showOrganization, organizationName } =
    useOrganizations();

  const connectionsQuery = useQuery({
    queryKey: ["mcpConnections"],
    queryFn: () => listMcpConnections(),
  });

  const disconnectMutation = useMutation({
    mutationFn: (connection: McpConnection) =>
      revokeMcpConnection({
        data:
          connection.kind === "oauth"
            ? { kind: "oauth", grantId: connection.id }
            : {
                kind: "stripe",
                organizationId: connection.organizationId,
                stripeAccountId: connection.stripeAccountId,
              },
      }),
    onSuccess: (_, connection) => {
      captureClientEvent("mcp:connection_revoked", { kind: connection.kind });
      toast.success("Agent disconnected");
      setDisconnecting(null);
      void queryClient.invalidateQueries({ queryKey: ["mcpConnections"] });
    },
  });

  const columns: GridColumn<McpConnection>[] = [
    {
      id: "client",
      header: "Client",
      width: "minmax(180px, 1fr)",
      cell: (connection) => (
        <span className="o-ws-strong">{connection.clientName}</span>
      ),
    },
    ...(showOrganization
      ? [
          {
            id: "organization",
            header: "Organization",
            width: "minmax(140px, 0.8fr)",
            hideBelow: 560,
            cell: (connection: McpConnection) => (
              <span className="o-ws-muted">
                {organizationName(connection.organizationId) ?? "—"}
              </span>
            ),
          },
        ]
      : []),
    {
      id: "connected",
      header: "Connected",
      width: "120px",
      cell: (connection) => (
        <span className="o-ws-muted">
          {new Date(connection.createdAt).toLocaleDateString()}
        </span>
      ),
    },
  ];

  return (
    <Section
      title="Connected agents"
      count={connectionsQuery.data?.length || undefined}
      description="AI clients signed in to OpenSEO with OAuth or added through Stripe Projects."
      flush
    >
      {connectionsQuery.isPending ? (
        <GhostRows rows={2} label="Loading connected agents" />
      ) : connectionsQuery.data === undefined ? (
        <LoadError
          error={connectionsQuery.error}
          fallback="We couldn't load your connected agents."
          onRetry={() => void connectionsQuery.refetch()}
          retrying={connectionsQuery.isFetching}
        />
      ) : connectionsQuery.data.length === 0 ? (
        <SectionMessage
          compact
          icon={TerminalWindowIcon}
          title="No agents connected yet"
        >
          Agents you sign in from Agent setup show up here.
        </SectionMessage>
      ) : (
        <DataGrid
          label="Connected agents"
          columns={columns}
          rows={connectionsQuery.data}
          getRowId={(connection) => connection.id}
          actionsWidth="48px"
          rowActions={(connection) => (
            <button
              type="button"
              className="o-btn o-btn-quiet o-sm o-icon-btn o-ws-quiet-danger"
              aria-label={`Disconnect ${connection.clientName}`}
              title="Disconnect"
              onClick={() => setDisconnecting(connection)}
            >
              <PlugsIcon aria-hidden />
            </button>
          )}
        />
      )}

      {disconnecting ? (
        <ConfirmAction
          title={`Disconnect “${disconnecting.clientName}”?`}
          confirmLabel="Disconnect"
          pending={disconnectMutation.isPending}
          onClose={() => setDisconnecting(null)}
          onConfirm={() => disconnectMutation.mutate(disconnecting)}
        >
          {disconnecting.kind === "oauth"
            ? "It will have to sign in to OpenSEO again."
            : "Stripe can't create new keys, and the keys it created stop working. Run stripe projects add openseo/api to connect again."}
        </ConfirmAction>
      ) : null}
    </Section>
  );
}
