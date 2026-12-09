import { useState } from "react";
import { toast } from "sonner";
import { ChartLineIcon } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { GoogleConnectionCard } from "@/client/features/integrations/GoogleConnectionCard";
import { GoogleAnalyticsLogo } from "@/client/features/integrations/GoogleProductLogos";
import { googlePickerPending } from "@/client/features/integrations/useGooglePickerResume";
import { captureClientEvent } from "@/client/lib/posthog";
import { dismissDashboardGa4Card } from "@/serverFunctions/dashboard";
import { Spinner } from "@/client/components/optic";
import { DashPanel } from "./parts";

export function Ga4ConnectCard({
  projectId,
  connected,
}: {
  projectId: string;
  connected: boolean;
}) {
  const queryClient = useQueryClient();
  // Back from Google's consent screen, the person already said yes: open
  // the property picker instead of asking again.
  const [usesGa4, setUsesGa4] = useState(() =>
    googlePickerPending("ga4", projectId),
  );
  const dismissMutation = useMutation({
    mutationFn: () => dismissDashboardGa4Card({ data: { projectId } }),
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
  const dismiss = () => {
    captureClientEvent("dashboard:ga4_dismiss");
    dismissMutation.mutate();
  };

  if (!connected && !usesGa4)
    return (
      <DashPanel
        id="traffic"
        title="Organic traffic"
        icon={<GoogleAnalyticsLogo className="size-4" />}
      >
        <div className="o-msg o-dash-fill">
          <span className="o-ic">
            <ChartLineIcon aria-hidden />
          </span>
          <h3>Do you use Google Analytics 4?</h3>
          <p>Bring your organic traffic and conversions into your dashboard.</p>
          <div className="o-actions">
            <button
              type="button"
              className="o-btn o-btn-primary o-sm"
              onClick={() => setUsesGa4(true)}
            >
              Yes, connect GA4
            </button>
            <button
              type="button"
              className="o-btn o-btn-secondary o-sm"
              disabled={dismissMutation.isPending}
              onClick={dismiss}
            >
              {dismissMutation.isPending ? <Spinner size="xs" /> : null}
              No
            </button>
          </div>
        </div>
      </DashPanel>
    );
  return (
    <div className="o-dash-connect">
      <GoogleConnectionCard
        provider="ga4"
        projectId={projectId}
        prominent
        onDismiss={connected ? undefined : dismiss}
        dismissing={dismissMutation.isPending}
      />
    </div>
  );
}
