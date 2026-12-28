import { useState, type ReactNode } from "react";
import { queryOptions } from "@tanstack/react-query";
import {
  ApiKeyConnectionCard,
  type ApiKeySetupProps,
} from "@/client/features/analytics/ApiKeyConnectionCard";
import { MatomoLogo } from "@/client/features/analytics/MatomoLogo";
import {
  MatomoCredentialsForm,
  MatomoSitePicker,
  type MatomoLookup,
} from "@/client/features/analytics/MatomoSetupForms";
import { AnalyticsProvider } from "@/shared/analytics";
import {
  disconnectMatomo,
  getMatomoConnection,
} from "@/serverFunctions/matomo";

export const matomoConnectionOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["matomoConnection", projectId],
    queryFn: () => getMatomoConnection({ data: { projectId } }),
  });

function MatomoSetup({
  projectId,
  secondaryAction,
  onConnected,
}: ApiKeySetupProps) {
  const [lookup, setLookup] = useState<MatomoLookup | null>(null);
  return lookup ? (
    <MatomoSitePicker
      projectId={projectId}
      lookup={lookup}
      onBack={() => setLookup(null)}
      onConnected={onConnected}
    />
  ) : (
    <MatomoCredentialsForm
      projectId={projectId}
      onFound={setLookup}
      secondaryAction={secondaryAction}
    />
  );
}

export function MatomoConnectionCard(props: {
  projectId: string;
  startEditing?: boolean;
  onDone?: () => void;
  bare?: boolean;
  secondaryAction?: ReactNode;
}) {
  return (
    <ApiKeyConnectionCard
      {...props}
      provider={AnalyticsProvider.Matomo}
      Logo={MatomoLogo}
      connectionOptions={matomoConnectionOptions}
      disconnect={(projectId) => disconnectMatomo({ data: { projectId } })}
      gatewaySettings={[]}
      Setup={MatomoSetup}
    />
  );
}
