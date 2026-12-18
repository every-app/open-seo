import { useState, useId } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CopyButton, Switch } from "@/client/components/optic";
import { organizationContextQueryOptions } from "@/client/features/team/organizationQueries";
import {
  LoadError,
  Row,
  Section,
} from "@/client/features/settings/optic/layout";
import { usesBetterAuthClient } from "@/lib/auth-mode";
import { hasOrgPermission } from "@/lib/org-permissions";
import { getEmbedLink, setEmbedLink } from "@/serverFunctions/embeds";
import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import {
  EMBED_LABELS,
  enabledWidgets,
  EmbedWidget,
  embedPath,
} from "@/shared/embeds";

export function EmbedSettings({ projectId }: { projectId: string }) {
  const org = useQuery(organizationContextQueryOptions());
  if (
    !usesBetterAuthClient() ||
    !org.data ||
    !hasOrgPermission(org.data.role, { integration: ["manage"] })
  )
    return null;
  return <EmbedSettingsCard projectId={projectId} />;
}

function EmbedSettingsCard({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const switchId = useId();

  const queryKey = ["embed-link", projectId];
  const linkQuery = useQuery({
    queryKey,
    queryFn: () => getEmbedLink({ data: { projectId } }),
  });
  const mutation = useMutation({
    mutationFn: (enabled: boolean) =>
      setEmbedLink({ data: { projectId, enabled } }),
    onSuccess: (link) => queryClient.setQueryData(queryKey, link),
  });
  const token = linkQuery.data?.token;
  const widgets = token ? enabledWidgets(token) : [];
  return (
    <Section
      id="embed-links"
      title="Embed links"
      description="Share live, read-only reports in a client dashboard."
    >
      {linkQuery.isError ? (
        <LoadError
          error={linkQuery.error}
          fallback="Couldn't load embed links."
          onRetry={() => void linkQuery.refetch()}
          retrying={linkQuery.isFetching}
        />
      ) : (
        <>
          <Row
            label="Show this project in another dashboard"
            htmlFor={switchId}
            description="Turning this off revokes all links."
          >
            <Switch
              id={switchId}
              checked={mutation.isPending ? mutation.variables : Boolean(token)}
              disabled={linkQuery.isPending || mutation.isPending}
              onCheckedChange={(checked) => mutation.mutate(checked)}
            />
          </Row>
          {token && <EmbedLinkPicker token={token} widgets={widgets} />}
          {mutation.isError && (
            <LoadError
              error={mutation.error}
              fallback="Couldn’t update embed links."
              onRetry={() => mutation.mutate(mutation.variables)}
              retrying={mutation.isPending}
            />
          )}
        </>
      )}
    </Section>
  );
}

function EmbedLinkPicker({
  token,
  widgets,
}: {
  token: string;
  widgets: EmbedWidget[];
}) {
  const overview = { label: "Overview", value: embedPath(token) };
  const choices = [
    overview,
    ...widgets.flatMap((widget) => {
      const value = embedPath(token, widget);
      if (widget === EmbedWidget.SearchConsole)
        return [
          { label: "Search Console · All search", value },
          {
            label: "Search Console · AI search",
            value: value + "?scope=generativeAi",
          },
        ];
      return [{ label: EMBED_LABELS[widget], value }];
    }),
  ];
  const [selected, setSelected] = useState(overview.value);
  const view = choices.find((item) => item.value === selected) ?? overview;
  const url = window.location.origin + view.value;
  return (
    <Row field label="Embed link">
      <div className="o-ws-embed">
        <Select
          items={choices}
          value={view.value}
          onValueChange={(value) => value && setSelected(value)}
        >
          <SelectTrigger aria-label="Report" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent side="top" alignItemWithTrigger={false}>
            {choices.map(({ label, value }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="o-ws-copy-field">
          <input
            readOnly
            value={url}
            aria-label="Embed link"
            className="o-input o-ws-mono"
            onFocus={(event) => event.currentTarget.select()}
          />
          <CopyButton
            key={url}
            value={url}
            label="Copy link"
            variant="quiet"
            iconOnly
          />
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="o-btn o-btn-quiet o-sm o-icon-btn"
            aria-label={"Preview " + view.label}
            title={"Preview " + view.label}
          >
            <ArrowSquareOutIcon aria-hidden />
          </a>
        </div>
      </div>
    </Row>
  );
}
