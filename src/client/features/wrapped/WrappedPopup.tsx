import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/client/components/ui/dialog";
import { WORDMARK_SRC } from "@/client/components/Wordmark";
import { WrappedDeck } from "@/client/features/wrapped/WrappedDeck";
import { WRAPPED_LINK } from "@/client/features/wrapped/wrappedLinks";
import { Contours, Ridge } from "@/client/features/wrapped/wrappedCharts";
import {
  buildSlides,
  headline,
  introSeries,
  type WrappedDeckData,
} from "@/client/features/wrapped/wrappedSlides";
import { captureClientEvent } from "@/client/lib/posthog";
import {
  getSeoWrappedPopup,
  markSeoWrappedSeen,
} from "@/serverFunctions/wrapped";

/**
 * SEO Wrapped, offered once when the app opens on a project that grew: an
 * invitation first, the slides only when the person asks for them. The
 * server returns a deck only for a user who has never opened Wrapped, and the
 * invitation records itself as seen the moment it opens, so a reload, another
 * tab or another device never shows it again. The page stays at /wrapped.
 */
export function WrappedPopup({
  projectId,
  suppressed,
  onOpenChange,
}: {
  projectId: string;
  /** Another popup is up: wait for it to close. */
  suppressed: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [closed, setClosed] = useState(false);
  const markedRef = useRef(false);
  const [viewing, setViewing] = useState(false);
  const deckRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLButtonElement>(null);
  const popupQuery = useQuery({
    queryKey: ["seoWrappedPopup", projectId],
    queryFn: () => getSeoWrappedPopup({ data: { projectId } }),
    // Wait out another popup (or the Wrapped page itself) before checking.
    enabled: !suppressed,
    // One check per app open; a failed check just skips the popup.
    staleTime: Infinity,
    retry: false,
  });
  const { mutate: markSeen } = useMutation({
    mutationFn: () => markSeoWrappedSeen({ data: { projectId } }),
  });

  const deck = popupQuery.data ?? null;
  const slides = deck ? buildSlides(deck) : [];
  const open = !suppressed && !closed && slides.length > 0;

  useEffect(() => {
    onOpenChange(open);
    if (!open || markedRef.current) return;
    markedRef.current = true;
    markSeen();
    captureClientEvent("seo_wrapped:popup_shown");
  }, [open, onOpenChange, markSeen]);
  useEffect(() => () => onOpenChange(false), [onOpenChange]);

  if (!open || !deck) return null;
  const close = () => setClosed(true);

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      {viewing ? (
        <DialogContent
          className="wr-dialog w-[min(480px,calc(100%-2rem))] p-4 sm:max-w-none"
          showCloseButton={false}
          initialFocus={deckRef}
        >
          <DialogTitle className="sr-only">SEO Wrapped</DialogTitle>
          <WrappedDeck
            deck={deck}
            slides={slides}
            onFinish={close}
            onClose={close}
            deckRef={deckRef}
          />
        </DialogContent>
      ) : (
        <DialogContent
          className="wr-dialog wr-invite w-[min(400px,calc(100%-2rem))] p-0 sm:max-w-none"
          initialFocus={viewRef}
        >
          <WrappedTeaser deck={deck} />
          <div className="wr-invite-body">
            <DialogTitle className="wr-dialog-title">
              Your SEO Wrapped is ready
            </DialogTitle>
            <DialogDescription className="wr-dialog-desc">
              See it later at {window.location.host}
              {WRAPPED_LINK}
            </DialogDescription>
            <div className="o-dialog-actions">
              <button
                type="button"
                className="o-btn o-btn-quiet"
                onClick={close}
              >
                Not now
              </button>
              <button
                ref={viewRef}
                type="button"
                className="o-btn o-btn-primary"
                onClick={() => {
                  captureClientEvent("seo_wrapped:popup_viewed");
                  setViewing(true);
                }}
              >
                View your SEO Wrapped
              </button>
            </div>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}

// The invitation's cover: the intro slide's terrain and headline, cropped
// wide.
function WrappedTeaser({ deck }: { deck: WrappedDeckData }) {
  return (
    <div className="wr-slide wr-teaser" data-tone="pine" aria-hidden>
      <Contours seed={11} cx={430} cy={150} />
      <Ridge {...introSeries(deck)} seed={11} />
      <div className="wr-slide-in">
        <header className="wr-top">
          <img className="wr-wordmark" src={WORDMARK_SRC.white} alt="" />
        </header>
        <div className="wr-main">
          <p className="wr-title">{headline(deck)}</p>
        </div>
      </div>
    </div>
  );
}
