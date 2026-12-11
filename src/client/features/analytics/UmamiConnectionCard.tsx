import { useState, type ReactNode } from "react";
import { queryOptions } from "@tanstack/react-query";
import {
  ApiKeyConnectionCard,
  type ApiKeySetupProps,
} from "@/client/features/analytics/ApiKeyConnectionCard";
import { UmamiLogo } from "@/client/features/analytics/UmamiLogo";
import {
  UmamiCredentialsForm,
  UmamiWebsitePicker,
  type UmamiLookup,
} from "@/client/features/analytics/UmamiSetupForms";
import { AnalyticsProvider } from "@/shared/analytics";
import { disconnectUmami, getUmamiConnection } from "@/serverFunctions/umami";

export const umamiConnectionOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["umamiConnection", projectId],
    queryFn: () => getUmamiConnection({ data: { projectId } }),
  });

function UmamiSetup({
  projectId,
  keyOnGateway,
  secondaryAction,
  onConnected,
}: ApiKeySetupProps) {
  const [lookup, setLookup] = useState<UmamiLookup | null>(null);
  return lookup ? (
    <UmamiWebsitePicker
      projectId={projectId}
      lookup={lookup}
      onBack={() => setLookup(null)}
      onConnected={onConnected}
    />
  ) : (
    <UmamiCredentialsForm
      projectId={projectId}
      keyOnGateway={keyOnGateway}
      onFound={setLookup}
      secondaryAction={secondaryAction}
    />
  );
}

export function UmamiConnectionCard(props: {
  projectId: string;
  startEditing?: boolean;
  onDone?: () => void;
  bare?: boolean;
  secondaryAction?: ReactNode;
}) {
  return (
    <ApiKeyConnectionCard
      {...props}
      provider={AnalyticsProvider.Umami}
      Logo={UmamiLogo}
      connectionOptions={umamiConnectionOptions}
      disconnect={(projectId) => disconnectUmami({ data: { projectId } })}
      // The gateway needs UMAMI_HOST set even for Umami Cloud (api.umami.is).
      gatewaySettings={["UMAMI_API_KEY", "UMAMI_HOST"]}
      Setup={UmamiSetup}
    />
  );
}
