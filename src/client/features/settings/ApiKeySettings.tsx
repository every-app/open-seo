import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRightIcon,
  KeyIcon,
  PlusIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import { revalidateLogic } from "@tanstack/react-form";
import { toast } from "sonner";
import { z } from "zod";
import {
  Btn,
  ConfirmAction,
  CopyButton,
  DataGrid,
  GlassDialog,
  type GridColumn,
  SectionMessage,
} from "@/client/components/optic";
import { useAppForm } from "@/client/components/form/useAppForm";
import { useOrganizations } from "@/client/features/settings/useOrganizations";
import { captureClientEvent } from "@/client/lib/posthog";
import { authClient } from "@/lib/auth-client";
import { GhostMessage, LoadError, Section } from "./optic/layout";

// Better Auth rejects longer names with INVALID_NAME_LENGTH.
const MAX_KEY_NAME_LENGTH = 32;

const createKeySchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
});

// Stamped server-side when the key is created (see the /api-key/create hook
// in lib/auth.ts). Older keys were backfilled; only keys whose user had no
// organization at the time have none.
const apiKeyMetadataSchema = z.looseObject({
  organizationId: z.string().optional(),
});

export function ApiKeySettings() {
  const queryClient = useQueryClient();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<{ id: string; name: string } | null>(
    null,
  );
  const {
    hasMultiple: showOrganization,
    activeOrganizationName,
    organizationName,
  } = useOrganizations();

  const mcpUrl =
    typeof window === "undefined"
      ? "https://app.openseo.so/mcp"
      : `${window.location.origin}/mcp`;

  const apiKeysQuery = useQuery({
    queryKey: ["apiKeys"],
    queryFn: async () => {
      const result = await authClient.apiKey.list();
      if (result.error) {
        throw new Error(result.error.message ?? "Failed to load API keys");
      }
      return result.data.apiKeys.map((key) => ({
        id: key.id,
        name: key.name,
        start: key.start,
        createdAt: new Date(key.createdAt),
        lastRequest: key.lastRequest ? new Date(key.lastRequest) : null,
        organizationId:
          apiKeyMetadataSchema.safeParse(key.metadata).data?.organizationId ??
          null,
      }));
    },
  });

  const createMutation = useMutation({
    mutationFn: async (keyName: string) => {
      const result = await authClient.apiKey.create({ name: keyName });
      if (result.error || !result.data?.key) {
        throw new Error(result.error?.message ?? "Failed to create the key");
      }
      return result.data.key;
    },
    onSuccess: (key) => {
      setCreatedKey(key);
      captureClientEvent("mcp:api_key_created");
      void queryClient.invalidateQueries({ queryKey: ["apiKeys"] });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: async (keyId: string) => {
      const result = await authClient.apiKey.delete({ keyId });
      if (result.error) {
        throw new Error(result.error.message ?? "Failed to revoke the key");
      }
    },
    onSuccess: () => {
      captureClientEvent("mcp:api_key_revoked");
      toast.success("API key revoked");
      setRevoking(null);
      void queryClient.invalidateQueries({ queryKey: ["apiKeys"] });
    },
  });

  const form = useAppForm({
    defaultValues: { name: "" },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: createKeySchema },
    onSubmit: async ({ value }) => {
      await createMutation.mutateAsync(value.name.trim());
    },
  });

  const closeCreateModal = () => {
    setIsCreateOpen(false);
    setCreatedKey(null);
    form.reset();
  };

  type ApiKey = NonNullable<typeof apiKeysQuery.data>[number];
  const columns: GridColumn<ApiKey>[] = [
    {
      id: "name",
      header: "Name",
      width: "minmax(160px, 1fr)",
      cell: (key) => (
        <span className="o-ws-strong">{key.name || "Unnamed key"}</span>
      ),
    },
    {
      id: "key",
      header: "Key",
      width: "120px",
      cell: (key) => (
        <span className="o-ws-mono o-ws-muted" data-ph-mask>
          {key.start || "oseo_"}…
        </span>
      ),
    },
    ...(showOrganization
      ? [
          {
            id: "organization",
            header: "Organization",
            width: "minmax(120px, 0.8fr)",
            hideBelow: 640,
            cell: (key: ApiKey) => (
              <span className="o-ws-muted">
                {organizationName(key.organizationId) ?? "—"}
              </span>
            ),
          },
        ]
      : []),
    {
      id: "created",
      header: "Created",
      width: "110px",
      hideBelow: 560,
      cell: (key) => (
        <span className="o-ws-muted">{key.createdAt.toLocaleDateString()}</span>
      ),
    },
    {
      id: "lastUsed",
      header: "Last used",
      width: "110px",
      cell: (key) => (
        <span className="o-ws-muted">
          {key.lastRequest ? key.lastRequest.toLocaleDateString() : "Never"}
        </span>
      ),
    },
  ];

  return (
    <Section
      title="API keys"
      count={apiKeysQuery.data?.length || undefined}
      description={
        <>
          For MCP clients where signing in with OAuth doesn&rsquo;t work, like
          remote agents such as Hermes.{" "}
          <a
            className="o-ws-link"
            href="https://openseo.so/docs/mcp"
            target="_blank"
            rel="noreferrer"
          >
            Setup guide
            <ArrowUpRightIcon aria-hidden />
          </a>
        </>
      }
      actions={
        <Btn
          size="sm"
          icon={<PlusIcon aria-hidden />}
          onClick={() => setIsCreateOpen(true)}
        >
          Create API key
        </Btn>
      }
      flush
    >
      {apiKeysQuery.isPending ? (
        <GhostMessage lines={1} label="Loading API keys" />
      ) : apiKeysQuery.data === undefined ? (
        <LoadError
          error={apiKeysQuery.error}
          fallback="We couldn't load your API keys."
          onRetry={() => void apiKeysQuery.refetch()}
          retrying={apiKeysQuery.isFetching}
        />
      ) : apiKeysQuery.data.length === 0 ? (
        <SectionMessage compact icon={KeyIcon} title="No API keys yet" />
      ) : (
        <DataGrid
          label="API keys"
          columns={columns}
          rows={apiKeysQuery.data}
          getRowId={(key) => key.id}
          actionsWidth="48px"
          rowActions={(key) => (
            <button
              type="button"
              className="o-btn o-btn-quiet o-sm o-icon-btn o-ws-quiet-danger"
              aria-label={`Revoke ${key.name || "API key"}`}
              title="Revoke"
              onClick={() =>
                setRevoking({ id: key.id, name: key.name || "Unnamed key" })
              }
            >
              <TrashIcon aria-hidden />
            </button>
          )}
        />
      )}

      {revoking ? (
        <ConfirmAction
          title={`Revoke “${revoking.name}”?`}
          confirmLabel="Revoke key"
          pending={revokeMutation.isPending}
          onClose={() => setRevoking(null)}
          onConfirm={() => revokeMutation.mutate(revoking.id)}
        >
          Clients using it will stop working.
        </ConfirmAction>
      ) : null}

      {isCreateOpen ? (
        createdKey ? (
          <GlassDialog
            title="Copy your new API key"
            // The key is shown once, so only Done closes the reveal step.
            busy
            onClose={closeCreateModal}
            description={
              <>
                It won&rsquo;t be shown again. Send it as{" "}
                <code>Authorization: Bearer</code> to{" "}
                <code className="o-ws-break">{mcpUrl}</code>.
              </>
            }
          >
            <div className="o-ws-cmd">
              <pre data-ph-mask>
                <code>{createdKey}</code>
              </pre>
              <CopyButton
                value={createdKey}
                successMessage="API key copied"
                label="Copy API key"
                variant="quiet"
                iconOnly
              />
            </div>
            <div className="o-dialog-actions">
              <Btn variant="primary" onClick={closeCreateModal}>
                Done
              </Btn>
            </div>
          </GlassDialog>
        ) : (
          <GlassDialog
            title="Create API key"
            description={
              showOrganization
                ? `This key works in ${activeOrganizationName}.`
                : undefined
            }
            onClose={closeCreateModal}
            busy={createMutation.isPending}
            size="sm"
          >
            <form.AppForm>
              <form.Form>
                <form.AppField name="name">
                  {(field) => (
                    <field.TextField
                      label="Name"
                      placeholder="Claude Code on laptop"
                      maxLength={MAX_KEY_NAME_LENGTH}
                      required
                      autoFocus
                    />
                  )}
                </form.AppField>
                <div className="o-dialog-actions">
                  <Btn variant="quiet" onClick={closeCreateModal}>
                    Cancel
                  </Btn>
                  <form.Subscribe selector={(state) => state.isSubmitting}>
                    {(isSubmitting) => (
                      <Btn
                        type="submit"
                        variant="primary"
                        pending={isSubmitting}
                      >
                        Create
                      </Btn>
                    )}
                  </form.Subscribe>
                </div>
              </form.Form>
            </form.AppForm>
          </GlassDialog>
        )
      ) : null}
    </Section>
  );
}
