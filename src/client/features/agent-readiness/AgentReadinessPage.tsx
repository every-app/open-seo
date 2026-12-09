import { useId } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RobotIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import {
  getAgentReadiness,
  runAgentReadinessScan,
  updateAgentReadinessConfig,
} from "@/serverFunctions/agent-readiness";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  Btn,
  DataGrid,
  Panel,
  SectionMessage,
  Switch,
  type GridColumn,
} from "@/client/components/optic";
import { QueryState } from "@/client/components/QueryState";
import { StatTile, StatTiles } from "@/client/components/StatTile";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import {
  GhostRows,
  Note,
  Row,
  Section,
  WorkspacePage,
} from "@/client/features/settings/optic/layout";
import { AgentReadinessChecks } from "./AgentReadinessChecks";

type HistoryEntry = Awaited<
  ReturnType<typeof getAgentReadiness>
>["history"][number];

type Profile = "content" | "apiApp";

const PROFILE_ITEMS: { value: Profile; label: string }[] = [
  { value: "content", label: "Content site" },
  { value: "apiApp", label: "Product with API / app" },
];

function formatDate(iso: string | null): string {
  if (!iso) return "–";
  return new Date(iso).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

const HISTORY_COLUMNS: GridColumn<HistoryEntry>[] = [
  {
    id: "date",
    header: "Date",
    width: "minmax(160px, 1fr)",
    cell: (entry) => formatDate(entry.startedAt),
  },
  {
    id: "trigger",
    header: "Trigger",
    width: "minmax(96px, 160px)",
    cell: (entry) => <span className="o-ws-muted">{entry.trigger}</span>,
  },
  {
    id: "openseo",
    header: "OpenSEO",
    width: "120px",
    align: "end",
    cell: (entry) =>
      entry.status === "completed"
        ? `${entry.passed}/${entry.applicable}`
        : entry.status,
  },
  {
    id: "cloudflare",
    header: "Cloudflare",
    width: "120px",
    align: "end",
    cell: (entry) =>
      entry.cloudflareLevel !== null ? (
        `${entry.cloudflareLevel}/5`
      ) : (
        <span className="o-nil">–</span>
      ),
  },
];

export function AgentReadinessPage({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const profileId = useId();
  const scheduleId = useId();
  const queryKey = ["agentReadiness", projectId];
  const query = useQuery({
    queryKey,
    queryFn: () => getAgentReadiness({ data: { projectId } }),
  });

  const scan = useMutation({
    mutationFn: () => runAgentReadinessScan({ data: { projectId } }),
    onSuccess: () => {
      toast.success("Scan complete");
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (error) =>
      toast.error(getStandardErrorMessage(error, "The scan failed")),
  });

  const config = useMutation({
    mutationFn: (next: { profile: Profile; scheduleEnabled: boolean }) =>
      updateAgentReadinessConfig({ data: { projectId, ...next } }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey }),
    onError: (error) =>
      toast.error(
        getStandardErrorMessage(error, "Could not save the settings"),
      ),
  });

  const domain = query.data?.domain ?? null;

  return (
    <WorkspacePage
      wide
      title="Agent readiness"
      description={
        <>
          How well {domain ?? "this site"} can be discovered, read and used by
          AI agents, checked by OpenSEO and by Cloudflare&apos;s scanner.
        </>
      }
      actions={
        <Btn
          variant="primary"
          pending={scan.isPending}
          disabled={!domain}
          onClick={() => scan.mutate()}
        >
          {scan.isPending ? "Scanning" : "Scan now"}
        </Btn>
      }
    >
      <QueryState
        query={query}
        errorFallback="Could not load agent readiness."
        loading={
          <Panel className="fk-pad">
            <GhostRows rows={4} label="Loading agent readiness" />
          </Panel>
        }
      >
        {({ latest, checks, history, config: settings }) => (
          <>
            {!latest ? (
              <Panel>
                <SectionMessage icon={RobotIcon} title="No scans yet">
                  {domain
                    ? "Run the first one."
                    : "Set the project's domain first."}
                </SectionMessage>
              </Panel>
            ) : (
              <>
                <Panel>
                  <StatTiles>
                    <StatTile
                      label="OpenSEO checks"
                      value={`${latest.passed}/${latest.applicable}`}
                      hint="passing, of those that apply"
                    />
                    <StatTile
                      label="Cloudflare level"
                      value={
                        latest.cloudflareStatus === "ok" &&
                        latest.cloudflareLevel !== null
                          ? `${latest.cloudflareLevel}/5`
                          : "–"
                      }
                      hint={
                        latest.cloudflareStatus === "ok"
                          ? "isitagentready.com"
                          : "scanner unavailable for this scan"
                      }
                    />
                    <StatTile
                      label="Last scan"
                      value={formatDate(latest.startedAt)}
                      hint={`${latest.trigger} · ${
                        latest.profile === "content"
                          ? "content site"
                          : "product"
                      }`}
                    />
                  </StatTiles>
                </Panel>

                {latest.errorMessage && (
                  <Note tone="warn">{latest.errorMessage}</Note>
                )}

                <AgentReadinessChecks checks={checks} />
              </>
            )}

            <Section title="Scan settings">
              <Row
                label="Site type"
                description="Which checks apply: a content site, or a product with an API or app."
                htmlFor={profileId}
              >
                <Select
                  items={PROFILE_ITEMS}
                  value={settings.profile}
                  disabled={config.isPending}
                  onValueChange={(profile) => {
                    if (profile === null) return;
                    config.mutate({
                      profile,
                      scheduleEnabled: settings.scheduleEnabled,
                    });
                  }}
                >
                  <SelectTrigger id={profileId} size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROFILE_ITEMS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Row>
              <Row
                label="Scan daily"
                description={
                  settings.scheduleEnabled
                    ? `Next scan: ${formatDate(settings.nextRunAt)}`
                    : "Scan this site once a day and keep the history."
                }
                htmlFor={scheduleId}
              >
                <Switch
                  id={scheduleId}
                  checked={settings.scheduleEnabled}
                  disabled={config.isPending || !domain}
                  onCheckedChange={(checked) =>
                    config.mutate({
                      profile: settings.profile,
                      scheduleEnabled: checked,
                    })
                  }
                />
              </Row>
            </Section>

            {history.length > 1 && (
              <Section title="History" count={history.length} flush>
                <DataGrid
                  label="Scan history"
                  columns={HISTORY_COLUMNS}
                  rows={history}
                  getRowId={(entry) => entry.id}
                />
              </Section>
            )}
          </>
        )}
      </QueryState>
    </WorkspacePage>
  );
}
