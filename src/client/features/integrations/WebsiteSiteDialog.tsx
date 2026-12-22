import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Btn, GlassDialog, Spinner } from "@/client/components/optic";
import { QueryError } from "@/client/components/QueryState";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/client/components/ui/combobox";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  chooseWebsiteSite,
  listWebsiteSites,
} from "@/serverFunctions/websites";
import {
  WEBSITE_PROVIDER_NAMES,
  type WebsiteProvider,
} from "@/shared/websites";

type Site = Awaited<ReturnType<typeof listWebsiteSites>>[number];

const hostOf = (url: string) =>
  URL.parse(url)?.hostname.replace(/^www\./, "") ?? null;

/**
 * Picks the one site the agent may use. A sign-in can reach every site on
 * the account, so nothing is read before this.
 */
export function WebsiteSiteDialog({
  projectId,
  provider,
  currentSiteId,
  onSignIn,
  signingIn,
  onClose,
}: {
  projectId: string;
  provider: WebsiteProvider;
  currentSiteId: string | null;
  /** Starts over with another account, or with more sites approved. */
  onSignIn: () => void;
  signingIn: boolean;
  onClose: () => void;
}) {
  const name = WEBSITE_PROVIDER_NAMES[provider];
  const domain = useQuery(projectsQueryOptions()).data?.find(
    (project) => project.id === projectId,
  )?.domain;
  const query = useQuery({
    queryKey: ["websiteSites", projectId, provider],
    queryFn: () => listWebsiteSites({ data: { projectId, provider } }),
    // Sites come and go on the provider's side.
    gcTime: 0,
    retry: false,
  });
  const [picked, setPicked] = useState<Site | null>(null);
  const save = useMutation({
    // Shown in the dialog.
    meta: { errorToast: false },
    mutationFn: (site: Site) =>
      chooseWebsiteSite({ data: { projectId, provider, siteId: site.id } }),
    onSuccess: () => {
      toast.success(`${name} connected`);
      onClose();
    },
  });

  const sites = query.data ?? [];
  const usable = sites.filter((site) => !site.problem);
  const site =
    picked ??
    usable.find((s) => s.id === currentSiteId) ??
    (usable.length === 1
      ? usable[0]
      : usable.find((s) => domain && s.url && hostOf(s.url) === domain)) ??
    null;
  const loading = query.isFetching && !query.data;
  const failed = query.isError && !query.isFetching;

  return (
    <GlassDialog
      title={`Choose a ${name} site`}
      onClose={onClose}
      busy={save.isPending}
      // Not while loading: the dialog would open with this focused.
      note={
        loading ? null : (
          <Btn variant="quiet" size="sm" pending={signingIn} onClick={onSignIn}>
            Use another account
          </Btn>
        )
      }
      actions={
        <>
          <Btn variant="quiet" disabled={save.isPending} onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            variant="primary"
            disabled={!site}
            pending={save.isPending}
            onClick={() => site && save.mutate(site)}
          >
            Save
          </Btn>
        </>
      }
    >
      {loading ? (
        <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner label="Loading sites…" />
          <span aria-hidden>Loading sites…</span>
        </span>
      ) : failed ? (
        <QueryError
          fallback={`Couldn't load your ${name} sites.`}
          onRetry={() => void query.refetch()}
        />
      ) : sites.length === 0 ? (
        <p className="o-ws-gcard-desc">This {name} account has no sites.</p>
      ) : (
        <>
          <Combobox
            items={sites}
            value={site}
            itemToStringLabel={(option) => option.name}
            isItemEqualToValue={(option, value) => option.id === value.id}
            filter={(option, text) =>
              `${option.name} ${option.url ?? ""}`
                .toLowerCase()
                .includes(text.trim().toLowerCase())
            }
            autoHighlight
            onValueChange={setPicked}
          >
            <ComboboxInput
              className="w-full"
              placeholder="Select a site…"
              aria-label={`${name} site`}
              disabled={save.isPending}
            />
            <ComboboxContent>
              <ComboboxEmpty>No matching sites.</ComboboxEmpty>
              <ComboboxList>
                {(option: Site) => (
                  <ComboboxItem
                    key={option.id}
                    value={option}
                    disabled={Boolean(option.problem)}
                  >
                    <span className="min-w-0">
                      <span className="block break-words">{option.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {option.problem ??
                          option.url?.replace(/^https?:\/\//, "")}
                      </span>
                    </span>
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
          {save.error ? (
            <p role="alert" className="o-ws-hint o-ws-error">
              {getStandardErrorMessage(save.error)}
            </p>
          ) : null}
        </>
      )}
    </GlassDialog>
  );
}
