import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowsClockwiseIcon,
  PlusIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import { toast } from "sonner";
import { Btn, ConfirmAction, GlassDialog } from "@/client/components/optic";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/client/components/ui/dropdown-menu";
import {
  CrawlerAccessForm,
  crawlerCredentialsQueryKey,
} from "@/client/features/crawler-access/CrawlerAccessForm";
import {
  IntegrationMenu,
  IntegrationRow,
} from "@/client/features/integrations/IntegrationRow";
import { ShopifyLogo } from "@/client/features/integrations/ShopifyLogo";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  deleteCrawlerCredential,
  listCrawlerCredentials,
} from "@/serverFunctions/crawlerAccess";
import { isCrawlerAccessExpired } from "@/shared/crawler-access";

type Credential = Awaited<ReturnType<typeof listCrawlerCredentials>>[number];

const formatDate = (value: string) => new Date(value).toLocaleDateString();

/**
 * Shopify crawler-access signatures saved on this project, one row per store.
 * The audit crawler replays them per host, and other projects in the
 * organization that audit the same host pick them up too.
 */
export function CrawlerAccessSettings({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  /** The store being connected: "" for a new one. */
  const [addingHost, setAddingHost] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Credential | null>(null);

  const credentialsQuery = useQuery({
    queryKey: crawlerCredentialsQueryKey,
    queryFn: () => listCrawlerCredentials(),
    select: (rows) => rows.filter((row) => row.projectId === projectId),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCrawlerCredential({ data: { id } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: crawlerCredentialsQueryKey,
      });
      setRemoving(null);
      toast.success("Crawler access removed");
    },
  });

  const credentials = credentialsQuery.data;

  return (
    <>
      {credentials && credentials.length > 0 ? (
        credentials.map((credential) => (
          <StoreRow
            key={credential.id}
            credential={credential}
            onReplace={() => setAddingHost(credential.host)}
            onAdd={() => setAddingHost("")}
            onRemove={() => setRemoving(credential)}
          />
        ))
      ) : (
        <IntegrationRow
          logo={<ShopifyLogo aria-hidden />}
          name="Shopify"
          loading={credentialsQuery.isPending}
          problem={credentialsQuery.isError}
          detail={
            credentialsQuery.isError
              ? getStandardErrorMessage(
                  credentialsQuery.error,
                  "We couldn't load your crawler access.",
                )
              : "Let site audits through Shopify's bot protection."
          }
        >
          {credentialsQuery.isError ? (
            <Btn
              size="sm"
              pending={credentialsQuery.isFetching}
              onClick={() => void credentialsQuery.refetch()}
            >
              Retry
            </Btn>
          ) : (
            <Btn
              size="sm"
              aria-label="Connect Shopify"
              onClick={() => setAddingHost("")}
            >
              Connect
            </Btn>
          )}
        </IntegrationRow>
      )}
      {addingHost !== null ? (
        <GlassDialog
          title={
            addingHost
              ? `Replace signature for ${addingHost}`
              : "Connect Shopify"
          }
          description="Paste the signature you created in Shopify admin under Online Store → Preferences → Crawler access. Every audit of that domain in your organization sends it with each request."
          closeButton
          onClose={() => setAddingHost(null)}
        >
          <CrawlerAccessForm
            projectId={projectId}
            initialHost={addingHost}
            lockHost={addingHost !== ""}
            onSaved={() => setAddingHost(null)}
          />
        </GlassDialog>
      ) : null}
      {removing ? (
        <ConfirmAction
          title={`Remove crawler access for ${removing.host}?`}
          confirmLabel="Remove"
          pending={deleteMutation.isPending}
          onClose={() => setRemoving(null)}
          onConfirm={() => deleteMutation.mutate(removing.id)}
        >
          Audits of {removing.host} stop sending this signature, so Shopify may
          block the crawler again.
        </ConfirmAction>
      ) : null}
    </>
  );
}

function StoreRow({
  credential: { host, expiresAt },
  onReplace,
  onAdd,
  onRemove,
}: {
  credential: Credential;
  onReplace: () => void;
  onAdd: () => void;
  onRemove: () => void;
}) {
  const expired = isCrawlerAccessExpired(expiresAt);
  return (
    <IntegrationRow
      logo={<ShopifyLogo aria-hidden />}
      name="Shopify"
      detail={
        <>
          <span>{host}</span>
          {expiresAt ? (
            <span data-bad={expired ? "" : undefined}>
              Signature {expired ? "expired" : "expires"}{" "}
              {formatDate(expiresAt)}
            </span>
          ) : null}
        </>
      }
    >
      {expired ? (
        <Btn
          size="sm"
          aria-label={`Replace signature for ${host}`}
          onClick={onReplace}
        >
          Replace
        </Btn>
      ) : (
        <span className="o-ws-status" data-tone="ok">
          Connected
        </span>
      )}
      <IntegrationMenu name={`Shopify on ${host}`}>
        {expired ? null : (
          <DropdownMenuItem onClick={onReplace}>
            <ArrowsClockwiseIcon />
            Replace signature
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={onAdd}>
          <PlusIcon />
          Connect another store
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onRemove}>
          <TrashIcon />
          Remove
        </DropdownMenuItem>
      </IntegrationMenu>
    </IntegrationRow>
  );
}
