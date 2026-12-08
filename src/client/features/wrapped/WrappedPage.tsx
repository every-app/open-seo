import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { GiftIcon, InfoIcon, WarningIcon } from "@phosphor-icons/react";
import {
  Btn,
  PageFrame,
  PageHead,
  Panel,
  SectionMessage,
} from "@/client/components/optic";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/client/components/ui/popover";
import { GoogleConnectionCard } from "@/client/features/integrations/GoogleConnectionCard";
import { WrappedDeck } from "@/client/features/wrapped/WrappedDeck";
import {
  baselineLabel,
  buildSlides,
  periodLabel,
  type WrappedDeckData,
} from "@/client/features/wrapped/wrappedSlides";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";
import { NotFound } from "@/client/components/NotFound";
import { getSeoWrapped } from "@/serverFunctions/wrapped";

function seoWrappedQueryOptions(projectId: string) {
  return {
    queryKey: ["seoWrapped", projectId],
    queryFn: () => getSeoWrapped({ data: { projectId } }),
    // Search Console numbers move daily at most.
    staleTime: 10 * 60 * 1000,
    // Not found while SEO Wrapped is switched off: no point asking again.
    retry: (failures: number, error: Error) =>
      getErrorCode(error) !== "NOT_FOUND" && failures < 3,
  };
}

export function WrappedPage({ projectId }: { projectId: string }) {
  const deckQuery = useQuery(seoWrappedQueryOptions(projectId));
  const deck = deckQuery.data;
  if (getErrorCode(deckQuery.error) === "NOT_FOUND") return <NotFound />;

  return (
    <div className="o-area-wrapped">
      <PageFrame
        head={
          <PageHead
            title="SEO Wrapped"
            actions={
              deck && buildSlides(deck).length > 0 ? (
                <HowItsCounted deck={deck} />
              ) : null
            }
          />
        }
      >
        {deckQuery.isPending ? (
          <div className="wr-page">
            <div className="wr-deck" aria-busy>
              <div className="wr-slide wr-slide-loading" />
            </div>
          </div>
        ) : deckQuery.isError ? (
          <Panel>
            <SectionMessage
              icon={WarningIcon}
              tone="bad"
              title="SEO Wrapped didn’t load"
              actions={
                <Btn
                  size="sm"
                  pending={deckQuery.isFetching}
                  onClick={() => void deckQuery.refetch()}
                >
                  Try again
                </Btn>
              }
            >
              {getStandardErrorMessage(
                deckQuery.error,
                "Something went wrong.",
              )}
            </SectionMessage>
          </Panel>
        ) : (
          <WrappedContent projectId={projectId} deck={deckQuery.data} />
        )}
      </PageFrame>
    </div>
  );
}

function WrappedContent({
  projectId,
  deck,
}: {
  projectId: string;
  deck: WrappedDeckData | null;
}) {
  // No deck until the project has a Search Console property. Connecting here
  // keeps a visitor from a shared slide on this page: the months of history
  // Search Console holds make a whole deck at once.
  if (!deck) {
    return <GoogleConnectionCard provider="gsc" projectId={projectId} start />;
  }
  const slides = buildSlides(deck);
  if (slides.length === 0) {
    return (
      <Panel>
        <SectionMessage
          icon={GiftIcon}
          title="Nothing to wrap yet"
          actions={
            <Link
              className="o-btn o-btn-secondary o-sm"
              to="/p/$projectId/rank-tracking"
              params={{ projectId }}
            >
              Track rankings
            </Link>
          }
        >
          Search Console has no clicks for this site yet.
        </SectionMessage>
      </Panel>
    );
  }
  return (
    <div className="wr-page">
      <WrappedDeck deck={deck} slides={slides} />
    </div>
  );
}

// The dates the deck compares, out of the way of the slides.
function HowItsCounted({ deck }: { deck: WrappedDeckData }) {
  return (
    <Popover>
      <PopoverTrigger
        render={<button type="button" className="o-btn o-btn-quiet o-sm" />}
      >
        <InfoIcon aria-hidden />
        How it’s counted
      </PopoverTrigger>
      <PopoverContent align="end" className="wr-rule w-80">
        <p>
          {periodLabel(deck.period)}, compared with {baselineLabel(deck.period)}
          .
        </p>
      </PopoverContent>
    </Popover>
  );
}
