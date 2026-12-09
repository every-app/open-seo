import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { KeyIcon } from "@phosphor-icons/react";
import {
  Btn,
  ConfirmAction,
  CopyButton,
  Switch,
} from "@/client/components/optic";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import { Note, Row, Section } from "@/client/features/settings/optic/layout";
import {
  rotateDeployHookSecret,
  updateIndexingSettings,
  type getIndexingSetup,
} from "@/serverFunctions/indexing";
import { formatDateTime, indexingQueryKeys } from "./indexingShared";

type Setup = Awaited<ReturnType<typeof getIndexingSetup>>;

const DEDUPE_ITEMS = [1, 6, 12, 24, 48, 72, 168].map((hours) => ({
  value: hours,
  label: hours === 168 ? "1 week" : `${hours} h`,
}));

function curlExample(url: string, secret: string) {
  return `curl -X POST ${url} \\\n  -H "Authorization: Bearer ${secret}" \\\n  -H "Content-Type: application/json" \\\n  -d '{}'`;
}

/**
 * What runs without anyone clicking: the daily sitemap check, the deploy
 * hook, and announcing pages whose content an audit found changed.
 */
export function IndexingAutomationCard({
  projectId,
  setup,
}: {
  projectId: string;
  setup: Setup;
}) {
  const queryClient = useQueryClient();
  const autoSwitchId = useId();
  const [secret, setSecret] = useState<string | null>(null);
  const [confirmingRotate, setConfirmingRotate] = useState(false);
  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: indexingQueryKeys.setup(projectId),
    });

  const settings = useMutation({
    mutationFn: (next: { autoSubmitEnabled: boolean; dedupeHours: number }) =>
      updateIndexingSettings({ data: { projectId, ...next } }),
    onSuccess: () => void refresh(),
  });
  const rotate = useMutation({
    mutationFn: () => rotateDeployHookSecret({ data: { projectId } }),
    onSuccess: (result) => {
      setSecret(result.secret);
      setConfirmingRotate(false);
      void refresh();
    },
  });

  const { canManage, deployHook, sitemap, bing } = setup;
  const channelText =
    setup.autoChannel === "indexnow"
      ? "IndexNow"
      : setup.autoChannel === "bing_api"
        ? "Bing's URL submission API"
        : null;

  return (
    <Section
      className="fk-ix-auto"
      title="Automatic submission"
      description={
        channelText
          ? `New and changed URLs go out through ${channelText}.`
          : "Verify an IndexNow key or connect Bing Webmaster Tools to send anything."
      }
    >
      <Row label="Check sitemaps daily and after audits" htmlFor={autoSwitchId}>
        <Switch
          id={autoSwitchId}
          checked={setup.autoSubmitEnabled}
          disabled={!canManage || settings.isPending}
          onCheckedChange={(checked) =>
            settings.mutate({
              autoSubmitEnabled: checked,
              dedupeHours: setup.dedupeHours,
            })
          }
        />
      </Row>
      <Row label="Skip URLs sent in the last">
        <Select
          items={DEDUPE_ITEMS}
          value={setup.dedupeHours}
          disabled={!canManage || settings.isPending}
          onValueChange={(hours) => {
            if (hours === null) return;
            settings.mutate({
              autoSubmitEnabled: setup.autoSubmitEnabled,
              dedupeHours: hours,
            });
          }}
        >
          <SelectTrigger size="sm" aria-label="Dedupe window">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DEDUPE_ITEMS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>

      <div className="fk-ix-body">
        <dl className="fk-ix-facts">
          <div>
            <dt>Last sitemap check</dt>
            <dd>
              {formatDateTime(sitemap.lastCheckAt)}
              {sitemap.lastError && (
                <span className="block text-(--o-bad)">
                  {sitemap.lastError}
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt>Bing URL submission quota</dt>
            <dd>
              {bing
                ? `${bing.dailyQuotaRemaining ?? "?"} today · ${bing.monthlyQuotaRemaining ?? "?"} this month`
                : "Bing not connected"}
            </dd>
          </div>
        </dl>

        <div className="fk-ix-stack">
          <p className="fk-ix-sub">Deploy hook</p>
          <p className="text-(--o-ink-2)">
            Call it from your deploy pipeline. With no body it checks the
            sitemaps and sends what is new or changed; with{" "}
            <code className="fk-mono">{'{"urls": [...]}'}</code> it sends those
            URLs. Repeated deploys are skipped by the window above.
          </p>
          <div className="fk-ix-line">
            <code className="fk-ix-code">POST {deployHook.url}</code>
            <CopyButton
              value={deployHook.url}
              successMessage="Hook URL copied"
              label="Copy URL"
            />
          </div>
          {canManage ? (
            <div className="fk-ix-line">
              {deployHook.configured ? (
                <Btn
                  size="sm"
                  variant="danger"
                  onClick={() => setConfirmingRotate(true)}
                >
                  Rotate secret
                </Btn>
              ) : (
                <Btn
                  size="sm"
                  pending={rotate.isPending}
                  icon={<KeyIcon aria-hidden />}
                  onClick={() => rotate.mutate()}
                >
                  Create secret
                </Btn>
              )}
            </div>
          ) : null}
          {secret && (
            <Note tone="info">
              <p className="font-medium">
                Copy this secret now. It is shown only once.
              </p>
              <div className="fk-ix-line">
                <code className="fk-ix-code">{secret}</code>
                <CopyButton value={secret} successMessage="Secret copied" />
              </div>
              <pre className="fk-ix-code">
                {curlExample(deployHook.url, secret)}
              </pre>
              <CopyButton
                value={curlExample(deployHook.url, secret)}
                successMessage="curl command copied"
                label="Copy curl"
              />
            </Note>
          )}
        </div>
      </div>
      {confirmingRotate ? (
        <ConfirmAction
          title="Rotate the deploy hook secret?"
          confirmLabel="Rotate secret"
          pending={rotate.isPending}
          onClose={() => setConfirmingRotate(false)}
          onConfirm={() => rotate.mutate()}
        >
          The old secret stops working as soon as the new one is created, so
          deploy pipelines that still send it are refused.
        </ConfirmAction>
      ) : null}
    </Section>
  );
}
