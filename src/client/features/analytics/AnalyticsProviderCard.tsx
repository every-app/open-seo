import type { ComponentType, ReactNode } from "react";
import { Btn } from "@/client/components/optic";
import { PosthogConnectionCard } from "@/client/features/analytics/PosthogConnectionCard";
import { PlausibleConnectionCard } from "@/client/features/analytics/PlausibleConnectionCard";
import { SimpleAnalyticsConnectionCard } from "@/client/features/analytics/SimpleAnalyticsConnectionCard";
import { UmamiConnectionCard } from "@/client/features/analytics/UmamiConnectionCard";
import { GoogleConnectionCard } from "@/client/features/integrations/GoogleConnectionCard";
import { AnalyticsProvider } from "@/shared/analytics";

type ProviderCardProps = {
  projectId: string;
  /** Adds a button that closes the card, such as going back to the provider choice. */
  onBack?: () => void;
  backLabel: string;
  /** Opens straight into changing the saved connection. */
  editing: boolean;
  /** Called once a connection is saved, or a change is cancelled. */
  onDone?: () => void;
  /** Only the body, for a dialog that gives its own title. */
  bare: boolean;
};

/** An API-key provider's card (see ApiKeyConnectionCard) in the shared props. */
function apiKeyCard(
  Card: ComponentType<{
    projectId: string;
    secondaryAction: ReactNode;
    startEditing: boolean;
    onDone?: () => void;
    bare: boolean;
  }>,
): ComponentType<ProviderCardProps> {
  return function ApiKeyProviderCard({
    projectId,
    onBack,
    backLabel,
    editing,
    onDone,
    bare,
  }) {
    return (
      <Card
        projectId={projectId}
        secondaryAction={
          onBack ? (
            <Btn variant="quiet" onClick={onBack}>
              {backLabel}
            </Btn>
          ) : null
        }
        startEditing={editing}
        onDone={onDone}
        bare={bare}
      />
    );
  };
}

/** Each provider's setup and connection card. */
const PROVIDER_CARDS: Record<
  AnalyticsProvider,
  ComponentType<ProviderCardProps>
> = {
  [AnalyticsProvider.GoogleAnalytics]: ({
    projectId,
    onBack,
    backLabel,
    editing,
    onDone,
    bare,
  }) => (
    <GoogleConnectionCard
      provider="ga4"
      projectId={projectId}
      prominent={Boolean(onBack)}
      onDismiss={onBack}
      dismissLabel={backLabel}
      startPicking={editing}
      onDone={onDone}
      bare={bare}
    />
  ),
  [AnalyticsProvider.PostHog]: apiKeyCard(PosthogConnectionCard),
  [AnalyticsProvider.Umami]: apiKeyCard(UmamiConnectionCard),
  [AnalyticsProvider.Plausible]: apiKeyCard(PlausibleConnectionCard),
  [AnalyticsProvider.SimpleAnalytics]: apiKeyCard(
    SimpleAnalyticsConnectionCard,
  ),
};

/** The connection card for one analytics provider. */
export function AnalyticsProviderCard({
  provider,
  backLabel = "Back",
  editing = false,
  bare = false,
  ...props
}: Omit<ProviderCardProps, "backLabel" | "editing" | "bare"> & {
  provider: AnalyticsProvider;
  backLabel?: string;
  editing?: boolean;
  bare?: boolean;
}) {
  const Card = PROVIDER_CARDS[provider];
  return (
    <Card {...props} backLabel={backLabel} editing={editing} bare={bare} />
  );
}
