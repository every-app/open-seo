import { useState, type ReactNode } from "react";
import { queryOptions } from "@tanstack/react-query";
import {
  ApiKeyConnectionCard,
  type ApiKeySetupProps,
} from "@/client/features/analytics/ApiKeyConnectionCard";
import { PosthogLogo } from "@/client/features/analytics/PosthogLogo";
import {
  CredentialsForm,
  ProjectPicker,
  type Lookup,
} from "@/client/features/analytics/PosthogSetupForms";
import { AnalyticsProvider } from "@/shared/analytics";
import {
  disconnectPosthog,
  getPosthogConnection,
} from "@/serverFunctions/posthog";

export const posthogConnectionOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["posthogConnection", projectId],
    queryFn: () => getPosthogConnection({ data: { projectId } }),
  });

/** The region or address and key, then the project that key can read. */
function PosthogSetup({
  projectId,
  keyOnGateway,
  secondaryAction,
  onConnected,
}: ApiKeySetupProps) {
  const [lookup, setLookup] = useState<Lookup | null>(null);
  return lookup ? (
    <ProjectPicker
      projectId={projectId}
      lookup={lookup}
      onBack={() => setLookup(null)}
      onConnected={onConnected}
    />
  ) : (
    <CredentialsForm
      projectId={projectId}
      keyOnGateway={keyOnGateway}
      onFound={setLookup}
      secondaryAction={secondaryAction}
    />
  );
}

export function PosthogConnectionCard(props: {
  projectId: string;
  startEditing?: boolean;
  onDone?: () => void;
  bare?: boolean;
  secondaryAction?: ReactNode;
}) {
  return (
    <ApiKeyConnectionCard
      {...props}
      provider={AnalyticsProvider.PostHog}
      Logo={PosthogLogo}
      connectionOptions={posthogConnectionOptions}
      disconnect={(projectId) => disconnectPosthog({ data: { projectId } })}
      gatewaySettings={["POSTHOG_PERSONAL_API_KEY"]}
      Setup={PosthogSetup}
    />
  );
}
