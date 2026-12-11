import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Btn, ConfirmAction } from "@/client/components/optic";
import {
  LoadError,
  Note,
  Row,
  Section,
} from "@/client/features/settings/optic/layout";
import {
  connectAnalytics,
  disconnectAnalytics,
  getAnalyticsConnection,
} from "@/serverFunctions/privacyAnalytics";

type Provider = "umami" | "plausible";

const PROVIDER_KEYS: Provider[] = ["umami", "plausible"];
const PROVIDERS: Record<
  Provider,
  {
    name: string;
    urlPlaceholder: string;
    siteLabel: string;
    secretLabel: string;
  }
> = {
  umami: {
    name: "Umami",
    urlPlaceholder: "https://umami.example.com",
    siteLabel: "Website ID",
    secretLabel: "Password",
  },
  plausible: {
    name: "Plausible",
    urlPlaceholder: "https://plausible.io",
    siteLabel: "Site domain",
    secretLabel: "API key",
  },
};

const connectionKey = (projectId: string) => [
  "analytics-connection",
  projectId,
];

/**
 * Connects the project to an Umami or Plausible site, the way Google Analytics
 * is connected, for sites that don't use GA4. The credentials are checked
 * against the server before they are saved and are never shown again.
 */
export function PrivacyAnalyticsCard({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const formId = useId();
  const ids = { url: useId(), user: useId(), secret: useId(), site: useId() };
  const [isAdding, setIsAdding] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [provider, setProvider] = useState<Provider>("umami");
  const [problem, setProblem] = useState<string | null>(null);
  const [values, setValues] = useState({
    baseUrl: "",
    username: "",
    secret: "",
    siteId: "",
  });
  const labels = PROVIDERS[provider];

  const query = useQuery({
    queryKey: connectionKey(projectId),
    queryFn: () => getAnalyticsConnection({ data: { projectId } }),
  });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: connectionKey(projectId) });

  const connectMutation = useMutation({
    mutationFn: () =>
      connectAnalytics({
        data: {
          projectId,
          provider,
          ...values,
          username: provider === "umami" ? values.username : undefined,
        },
      }),
    onSuccess: async (result) => {
      if ("problem" in result) {
        setProblem(result.problem);
        return;
      }
      setValues({ baseUrl: "", username: "", secret: "", siteId: "" });
      setProblem(null);
      setIsAdding(false);
      await refresh();
      toast.success(`${labels.name} connected`);
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: () => disconnectAnalytics({ data: { projectId } }),
    onSuccess: async () => {
      setRemoving(false);
      await refresh();
      toast.success("Analytics disconnected");
    },
  });

  const connection = query.data?.connection ?? null;
  const canManage = query.data?.canManage ?? false;
  const set = (field: keyof typeof values) => (value: string) =>
    setValues((current) => ({ ...current, [field]: value }));

  return (
    <Section
      id="privacy-analytics"
      footer={
        isAdding && !connection ? (
          <Btn
            type="submit"
            form={formId}
            variant="primary"
            size="sm"
            pending={connectMutation.isPending}
          >
            Test and connect
          </Btn>
        ) : undefined
      }
      title="Umami or Plausible"
      description="Read search traffic from your own Umami or Plausible instead of Google Analytics. AI agents get it through the get_privacy_analytics_* tools."
      actions={
        canManage && !connection ? (
          <Btn size="sm" onClick={() => setIsAdding((value) => !value)}>
            {isAdding ? "Cancel" : "Connect"}
          </Btn>
        ) : undefined
      }
    >
      {query.isError ? (
        <LoadError
          error={query.error}
          fallback="Couldn't load the analytics connection."
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : null}
      {connection ? (
        <Row
          label={`${PROVIDERS[connection.provider].name}: ${connection.siteId}`}
          description={connection.baseUrl}
        >
          {canManage ? (
            <Btn variant="danger" size="sm" onClick={() => setRemoving(true)}>
              Disconnect
            </Btn>
          ) : null}
        </Row>
      ) : null}
      {isAdding && !connection ? (
        <form
          id={formId}
          onSubmit={(event) => {
            event.preventDefault();
            setProblem(null);
            connectMutation.mutate();
          }}
        >
          <Row label="Tool" labeled>
            <div
              role="group"
              aria-label="Analytics tool"
              className="flex gap-2"
            >
              {PROVIDER_KEYS.map((key) => (
                <Btn
                  key={key}
                  size="sm"
                  variant={provider === key ? "primary" : "secondary"}
                  aria-pressed={provider === key}
                  onClick={() => {
                    setProvider(key);
                    // The hosted service is the common case.
                    if (key === "plausible" && !values.baseUrl) {
                      set("baseUrl")("https://plausible.io");
                    }
                  }}
                >
                  {PROVIDERS[key].name}
                </Btn>
              ))}
            </div>
          </Row>
          <Row
            label="Server address"
            htmlFor={ids.url}
            field
            hint="The address you open in your browser. A copied API address works too."
          >
            <TextField
              id={ids.url}
              value={values.baseUrl}
              placeholder={labels.urlPlaceholder}
              onChange={set("baseUrl")}
            />
          </Row>
          {provider === "umami" ? (
            <Row label="Username" htmlFor={ids.user} field>
              <TextField
                id={ids.user}
                value={values.username}
                onChange={set("username")}
              />
            </Row>
          ) : null}
          <Row
            label={labels.secretLabel}
            htmlFor={ids.secret}
            field
            hint={
              provider === "plausible"
                ? "A Stats API key from Settings → API keys."
                : "Stored encrypted. Use an account that can only view the site."
            }
          >
            <TextField
              id={ids.secret}
              secret
              value={values.secret}
              onChange={set("secret")}
            />
          </Row>
          <Row
            label={labels.siteLabel}
            htmlFor={ids.site}
            field
            hint={
              provider === "umami"
                ? "In Umami: Websites → your site → Settings."
                : "The domain exactly as it appears in Plausible."
            }
          >
            <TextField
              id={ids.site}
              value={values.siteId}
              onChange={set("siteId")}
            />
          </Row>
          {problem ? <Note tone="bad">{problem}</Note> : null}
        </form>
      ) : null}
      {removing ? (
        <ConfirmAction
          title="Disconnect analytics?"
          confirmLabel="Disconnect"
          pending={disconnectMutation.isPending}
          onClose={() => setRemoving(false)}
          onConfirm={() => disconnectMutation.mutate()}
        >
          The saved login is deleted. The get_privacy_analytics_* tools stop
          working for this project until you connect again.
        </ConfirmAction>
      ) : null}
    </Section>
  );
}

function TextField({
  id,
  value,
  onChange,
  placeholder,
  secret = false,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  secret?: boolean;
}) {
  return (
    <span className="o-field">
      <input
        id={id}
        type={secret ? "password" : "text"}
        autoComplete="off"
        spellCheck={false}
        data-ph-mask={secret ? true : undefined}
        required
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </span>
  );
}
