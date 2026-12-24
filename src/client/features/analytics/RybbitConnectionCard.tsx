import { useState, type ReactNode } from "react";
import { queryOptions } from "@tanstack/react-query";
import {
  ApiKeyConnectionCard,
  type ApiKeySetupProps,
} from "@/client/features/analytics/ApiKeyConnectionCard";
import { RybbitLogo } from "@/client/features/analytics/RybbitLogo";
import {
  RybbitCredentialsForm,
  RybbitSitePicker,
  type RybbitLookup,
} from "@/client/features/analytics/RybbitSetupForms";
import { AnalyticsProvider } from "@/shared/analytics";
import {
  disconnectRybbit,
  getRybbitConnection,
} from "@/serverFunctions/rybbit";

export const rybbitConnectionOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["rybbitConnection", projectId],
    queryFn: () => getRybbitConnection({ data: { projectId } }),
  });

function RybbitSetup({
  projectId,
  secondaryAction,
  onConnected,
}: ApiKeySetupProps) {
  const [lookup, setLookup] = useState<RybbitLookup | null>(null);
  return lookup ? (
    <RybbitSitePicker
      projectId={projectId}
      lookup={lookup}
      onBack={() => setLookup(null)}
      onConnected={onConnected}
    />
  ) : (
    <RybbitCredentialsForm
      projectId={projectId}
      onFound={setLookup}
      secondaryAction={secondaryAction}
    />
  );
}

export function RybbitConnectionCard(props: {
  projectId: string;
  startEditing?: boolean;
  onDone?: () => void;
  bare?: boolean;
  secondaryAction?: ReactNode;
}) {
  return (
    <ApiKeyConnectionCard
      {...props}
      provider={AnalyticsProvider.Rybbit}
      Logo={RybbitLogo}
      connectionOptions={rybbitConnectionOptions}
      disconnect={(projectId) => disconnectRybbit({ data: { projectId } })}
      gatewaySettings={null}
      Setup={RybbitSetup}
    />
  );
}
