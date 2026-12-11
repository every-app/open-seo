import type { ReactNode } from "react";
import { queryOptions } from "@tanstack/react-query";
import { ApiKeyConnectionCard } from "@/client/features/analytics/ApiKeyConnectionCard";
import { PlausibleLogo } from "@/client/features/analytics/PlausibleLogo";
import { PlausibleSetupForm } from "@/client/features/analytics/PlausibleSetupForm";
import { AnalyticsProvider } from "@/shared/analytics";
import {
  disconnectPlausible,
  getPlausibleConnection,
} from "@/serverFunctions/plausible";

export const plausibleConnectionOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["plausibleConnection", projectId],
    queryFn: () => getPlausibleConnection({ data: { projectId } }),
  });

export function PlausibleConnectionCard(props: {
  projectId: string;
  startEditing?: boolean;
  onDone?: () => void;
  bare?: boolean;
  secondaryAction?: ReactNode;
}) {
  return (
    <ApiKeyConnectionCard
      {...props}
      provider={AnalyticsProvider.Plausible}
      Logo={PlausibleLogo}
      connectionOptions={plausibleConnectionOptions}
      disconnect={(projectId) => disconnectPlausible({ data: { projectId } })}
      // The gateway needs PLAUSIBLE_HOST set even for Plausible Cloud.
      gatewaySettings={["PLAUSIBLE_API_KEY", "PLAUSIBLE_HOST"]}
      Setup={PlausibleSetupForm}
    />
  );
}
