import { useState } from "react";
import { toast } from "sonner";
import { ChartLineIcon } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Btn } from "@/client/components/optic";
import { AnalyticsProviderCard } from "@/client/features/analytics/AnalyticsProviderCard";
import { ANALYTICS_PROVIDERS } from "@/client/features/analytics/analyticsProviders";
import { googlePickerPending } from "@/client/features/integrations/useGooglePickerResume";
import { captureClientEvent } from "@/client/lib/posthog";
import {
  ANALYTICS_PROVIDER_ORDER,
  AnalyticsProvider,
} from "@/shared/analytics";
import { dismissDashboardAnalyticsCard } from "@/serverFunctions/dashboard";
import { DashPanel } from "./parts";

/** Asks which analytics the site uses, then runs that provider's setup. */
export function AnalyticsConnectCard({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  // Back from Google's consent screen, the person already chose GA4: open
  // its property picker instead of asking again.
  const [chosen, setChosen] = useState<AnalyticsProvider | null>(() =>
    googlePickerPending("ga4", projectId)
      ? AnalyticsProvider.GoogleAnalytics
      : null,
  );
  const dismissMutation = useMutation({
    mutationFn: () => dismissDashboardAnalyticsCard({ data: { projectId } }),
    onSuccess: () => {
      toast.success("Use another analytics provider?", {
        description:
          "Connect its MCP server to your AI agent to work with your analytics data.",
        duration: 10000,
      });
      void queryClient.invalidateQueries({
        queryKey: ["dashboardActivation", projectId],
      });
    },
  });

  if (chosen) {
    return (
      <div className="o-dash-connect">
        <AnalyticsProviderCard
          provider={chosen}
          projectId={projectId}
          onBack={() => setChosen(null)}
        />
      </div>
    );
  }
  return (
    <DashPanel
      id="traffic"
      title="Organic traffic"
      icon={<ChartLineIcon className="size-4" aria-hidden />}
    >
      <div className="o-msg o-dash-fill">
        <span className="o-ic">
          <ChartLineIcon aria-hidden />
        </span>
        <h3>Which analytics do you use?</h3>
        <p>Bring your organic traffic and conversions into your dashboard.</p>
        <div className="o-actions">
          {ANALYTICS_PROVIDER_ORDER.map((provider) => {
            const { name, Logo } = ANALYTICS_PROVIDERS[provider];
            return (
              <Btn
                key={provider}
                size="sm"
                icon={<Logo aria-hidden />}
                onClick={() => {
                  captureClientEvent("dashboard:analytics_provider_choose", {
                    provider,
                  });
                  setChosen(provider);
                }}
              >
                {name}
              </Btn>
            );
          })}
          <Btn
            variant="quiet"
            size="sm"
            pending={dismissMutation.isPending}
            onClick={() => {
              captureClientEvent("dashboard:analytics_dismiss");
              dismissMutation.mutate();
            }}
          >
            Dismiss
          </Btn>
        </div>
      </div>
    </DashPanel>
  );
}
