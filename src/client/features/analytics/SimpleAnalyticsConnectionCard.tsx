import type { ReactNode } from "react";
import { queryOptions } from "@tanstack/react-query";
import { ApiKeyConnectionCard } from "@/client/features/analytics/ApiKeyConnectionCard";
import { SimpleAnalyticsLogo } from "@/client/features/analytics/SimpleAnalyticsLogo";
import { SimpleAnalyticsSetupForm } from "@/client/features/analytics/SimpleAnalyticsSetupForm";
import { AnalyticsProvider } from "@/shared/analytics";
import {
  disconnectSimpleAnalytics,
  getSimpleAnalyticsConnection,
} from "@/serverFunctions/simpleAnalytics";

export const simpleAnalyticsConnectionOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["simpleAnalyticsConnection", projectId],
    queryFn: () => getSimpleAnalyticsConnection({ data: { projectId } }),
  });

export function SimpleAnalyticsConnectionCard(props: {
  projectId: string;
  startEditing?: boolean;
  onDone?: () => void;
  bare?: boolean;
  secondaryAction?: ReactNode;
}) {
  return (
    <ApiKeyConnectionCard
      {...props}
      provider={AnalyticsProvider.SimpleAnalytics}
      Logo={SimpleAnalyticsLogo}
      connectionOptions={simpleAnalyticsConnectionOptions}
      disconnect={(projectId) =>
        disconnectSimpleAnalytics({ data: { projectId } })
      }
      gatewaySettings={[]}
      Setup={SimpleAnalyticsSetupForm}
    />
  );
}
