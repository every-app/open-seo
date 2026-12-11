import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CopyButton, Seg, Switch } from "@/client/components/optic";
import { organizationContextQueryOptions } from "@/client/features/team/organizationQueries";
import {
  LoadError,
  Row,
  Section,
} from "@/client/features/settings/optic/layout";
import { usesBetterAuthClient } from "@/lib/auth-mode";
import { hasOrgPermission } from "@/lib/org-permissions";
import { getEmbedLink, setEmbedLink } from "@/serverFunctions/embeds";
import { EmbedWidget, embedPath } from "@/shared/embeds";

const OVERVIEW = "overview";

// The overview has every widget; the others are one widget each.
const VIEWS: { value: string; label: string; widget?: EmbedWidget }[] = [
  { value: OVERVIEW, label: "Overview" },
  {
    value: EmbedWidget.Rankings,
    label: "Rank Tracking",
    widget: EmbedWidget.Rankings,
  },
  {
    value: EmbedWidget.SearchConsole,
    label: "Search Console",
    widget: EmbedWidget.SearchConsole,
  },
];

/**
 * The project's embed link: live, read-only views another dashboard can
 * frame. One switch covers the project; the view picker builds each URL.
 * Owners and admins only, like the integrations it publishes.
 */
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
  const [view, setView] = useState(OVERVIEW);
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
  const widget = VIEWS.find((item) => item.value === view)?.widget;
  const url = token
    ? `${window.location.origin}${embedPath(token, widget)}`
    : null;

  return (
    <Section
      id="embed-links"
      title="Embed links"
      description="Live, read-only views of this project for any site that can embed a page."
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
            description={
              token
                ? "Turning this off stops every embed link in this project."
                : "Anyone with a link can view it."
            }
          >
            <Switch
              id={switchId}
              checked={mutation.isPending ? mutation.variables : Boolean(token)}
              disabled={!linkQuery.data || mutation.isPending}
              onCheckedChange={(checked) => mutation.mutate(checked)}
            />
          </Row>
          {url ? (
            <Row field label="Link">
              <div className="o-ws-embed">
                <Seg
                  label="View"
                  block
                  value={view}
                  onChange={setView}
                  options={VIEWS.map(({ value, label }) => ({ value, label }))}
                />
                <div className="o-ws-copy-field">
                  <input
                    readOnly
                    value={url}
                    aria-label="Embed link"
                    className="o-input o-ws-mono"
                    onFocus={(event) => event.currentTarget.select()}
                  />
                  <CopyButton
                    value={url}
                    successMessage="Link copied"
                    label="Copy link"
                    variant="quiet"
                    iconOnly
                  />
                </div>
              </div>
            </Row>
          ) : null}
        </>
      )}
    </Section>
  );
}
