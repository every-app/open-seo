import { useCallback, useEffect, useRef, useState, type Ref } from "react";
import {
  CaretLeftIcon,
  CaretRightIcon,
  CopyIcon,
  DownloadSimpleIcon,
  ExportIcon,
  LinkedinLogoIcon,
  ShareNetworkIcon,
  XIcon,
  XLogoIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { cn } from "cn";
import { Btn, btnClass, Spinner } from "@/client/components/optic";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import { ShareSteps } from "@/client/features/wrapped/ShareSteps";
import { WrappedSlide } from "@/client/features/wrapped/WrappedSlide";
import {
  canShareFiles,
  copyForPost,
  renderSlidePng,
  shareSlide,
  ShareTarget,
  type SocialTarget,
} from "@/client/features/wrapped/shareSlide";
import {
  shareCaption,
  type WrappedDeckData,
  type WrappedSlideKind,
} from "@/client/features/wrapped/wrappedSlides";
import { captureClientEvent } from "@/client/lib/posthog";

// Draw the open slide's PNG once it has been on screen this long, so sharing
// it is instant.
const PREWARM_DELAY_MS = 400;

/**
 * The slides one at a time, like stories: the bars on top jump to a slide,
 * a click on the left or right half of a slide and the arrow keys step
 * through it. Every
 * slide can be shared as its own PNG.
 */
export function WrappedDeck({
  deck,
  slides,
  onFinish,
  onClose,
  deckRef,
}: {
  deck: WrappedDeckData;
  slides: WrappedSlideKind[];
  /** Shown as "Done" on the last slide (the popup closes); without it the
   *  last slide's next button is disabled. */
  onFinish?: () => void;
  /** Adds a close button beside the progress bars. */
  onClose?: () => void;
  /** Focused when the popup opens, so the arrow keys work at once. */
  deckRef?: Ref<HTMLDivElement>;
}) {
  const [index, setIndex] = useState(0);
  const slideRef = useRef<HTMLDivElement>(null);
  const images = useRef(new Map<number, Promise<Blob>>());
  const shareButtonRef = useRef<HTMLButtonElement>(null);
  const [post, setPost] = useState<{
    target: SocialTarget;
    caption: string;
    copied: boolean | null;
  } | null>(null);
  const last = slides.length - 1;
  const kind = slides[index];
  const site = (deck.project.domain ?? deck.project.name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
  const filename = `openseo-wrapped-${site}-${index + 1}-${kind}.png`;

  const go = useCallback(
    (step: -1 | 1) =>
      setIndex((current) => Math.min(Math.max(current + step, 0), last)),
    [last],
  );

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (
        event.target instanceof HTMLElement &&
        event.target.closest("input, textarea, select, [contenteditable]")
      )
        return;
      if (event.key === "ArrowLeft") go(-1);
      if (event.key === "ArrowRight") go(1);
    }
    // Capture: a dialog stops arrow keys from bubbling out of it.
    window.addEventListener("keydown", onKey, { capture: true });
    return () =>
      window.removeEventListener("keydown", onKey, { capture: true });
  }, [go]);

  // The slide's PNG, drawn once and kept for every share of it.
  const slideImage = useCallback((slideIndex: number) => {
    const cached = images.current.get(slideIndex);
    if (cached) return cached;
    if (!slideRef.current) throw new Error("The slide is not on screen");
    const image = renderSlidePng(slideRef.current);
    images.current.set(slideIndex, image);
    // A failed drawing is retried on the next share.
    image.catch(() => images.current.delete(slideIndex));
    return image;
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(
      () => void slideImage(index).catch(() => {}),
      PREWARM_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [index, slideImage]);

  return (
    <div ref={deckRef} className="wr-deck" tabIndex={-1}>
      <div className="wr-progress-row">
        <div className="wr-progress">
          {slides.map((slide, slideIndex) => (
            <button
              key={slide}
              type="button"
              aria-label={`Slide ${slideIndex + 1} of ${slides.length}`}
              aria-current={slideIndex === index ? "step" : undefined}
              data-done={slideIndex < index || undefined}
              onClick={() => setIndex(slideIndex)}
            />
          ))}
        </div>
        {onClose ? (
          <button
            type="button"
            className={cn(btnClass("quiet", "sm"), "o-icon-btn")}
            aria-label="Close"
            onClick={onClose}
          >
            <XIcon aria-hidden />
          </button>
        ) : null}
      </div>

      <div className="wr-stage">
        <WrappedSlide
          kind={kind}
          deck={deck}
          index={index}
          total={slides.length}
          slideRef={slideRef}
        />
        <button
          type="button"
          className="wr-hit wr-hit-prev"
          aria-label="Previous slide"
          disabled={index === 0}
          onClick={() => go(-1)}
        />
        <button
          type="button"
          className="wr-hit wr-hit-next"
          aria-label="Next slide"
          disabled={index === last}
          onClick={() => go(1)}
        />
      </div>

      <div className="wr-controls">
        <div className="wr-steps">
          <button
            type="button"
            className={cn(btnClass("quiet", "lg"), "o-icon-btn")}
            aria-label="Previous slide"
            disabled={index === 0}
            onClick={() => go(-1)}
          >
            <CaretLeftIcon aria-hidden />
          </button>
          <span className="wr-count" aria-live="polite">
            {index + 1} / {slides.length}
          </span>
          {index === last && onFinish ? (
            <Btn size="lg" variant="quiet" onClick={onFinish}>
              Done
            </Btn>
          ) : (
            <button
              type="button"
              className={cn(btnClass("quiet", "lg"), "o-icon-btn")}
              aria-label="Next slide"
              disabled={index === last}
              onClick={() => go(1)}
            >
              <CaretRightIcon aria-hidden />
            </button>
          )}
        </div>
        <ShareMenu
          buttonRef={shareButtonRef}
          onShare={(target) =>
            shareSlide(target, slideImage(index), {
              filename,
              caption: shareCaption(kind, deck),
            }).then((message) => {
              captureClientEvent("seo_wrapped:share", { slide: kind, target });
              return message;
            })
          }
          onPost={(target) => {
            // The copy starts inside the click, which the clipboard needs.
            const attempt = {
              target,
              caption: shareCaption(kind, deck),
              copied: null,
            };
            setPost(attempt);
            captureClientEvent("seo_wrapped:share", { slide: kind, target });
            // A copy that settles after its dialog closed leaves the next
            // share's dialog alone.
            copyForPost(slideImage(index), filename).then(
              (copied) =>
                setPost((open) =>
                  open === attempt ? { ...attempt, copied } : open,
                ),
              () => {
                setPost((open) => (open === attempt ? null : open));
                toast.error("The slide didn’t share. Try again.");
              },
            );
          }}
        />
      </div>
      {post ? (
        <ShareSteps
          anchor={shareButtonRef}
          target={post.target}
          caption={post.caption}
          copied={post.copied}
          onClose={() => setPost(null)}
        />
      ) : null}
    </div>
  );
}

const SOCIAL_ITEMS = [
  { target: ShareTarget.X, label: "Share on X", icon: XLogoIcon },
  {
    target: ShareTarget.LinkedIn,
    label: "Share on LinkedIn",
    icon: LinkedinLogoIcon,
  },
] as const;
const FILE_ITEMS = [
  { target: ShareTarget.Copy, label: "Copy image", icon: CopyIcon },
  {
    target: ShareTarget.Download,
    label: "Download PNG",
    icon: DownloadSimpleIcon,
  },
] as const;

function ShareMenu({
  buttonRef,
  onShare,
  onPost,
}: {
  buttonRef: Ref<HTMLButtonElement>;
  onShare: (
    target: Exclude<ShareTarget, SocialTarget>,
  ) => Promise<string | null>;
  onPost: (target: SocialTarget) => void;
}) {
  const [pending, setPending] = useState(false);
  const [systemShare] = useState(canShareFiles);

  function run(target: Exclude<ShareTarget, SocialTarget>) {
    setPending(true);
    onShare(target)
      .then((message) => {
        if (message) toast.success(message);
      })
      .catch(() => toast.error("The slide didn’t share. Try again."))
      .finally(() => setPending(false));
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={pending}
        render={
          <button
            ref={buttonRef}
            type="button"
            className={btnClass("secondary", "lg")}
          />
        }
      >
        {pending ? <Spinner size="xs" /> : <ShareNetworkIcon aria-hidden />}
        Share
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={8}
        className="wr-menu w-52 p-1.5"
      >
        <DropdownMenuGroup>
          {SOCIAL_ITEMS.map(({ target, label, icon: Icon }) => (
            <DropdownMenuItem key={target} onClick={() => onPost(target)}>
              <Icon aria-hidden />
              {label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {FILE_ITEMS.map(({ target, label, icon: Icon }) => (
            <DropdownMenuItem key={target} onClick={() => run(target)}>
              <Icon aria-hidden />
              {label}
            </DropdownMenuItem>
          ))}
          {systemShare ? (
            <DropdownMenuItem onClick={() => run(ShareTarget.System)}>
              <ExportIcon aria-hidden />
              More options…
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
