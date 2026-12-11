import type { RefObject } from "react";
import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import { Btn } from "@/client/components/optic";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
} from "@/client/components/ui/popover";
import { Step } from "@/client/features/every-app/Step";
import {
  composerUrl,
  ShareTarget,
  type SocialTarget,
} from "@/client/features/wrapped/shareSlide";

const NETWORKS = {
  [ShareTarget.X]: "X",
  [ShareTarget.LinkedIn]: "LinkedIn",
} as const;

/**
 * Sharing a slide to X or LinkedIn, under the Share button. Neither takes an
 * image through a share link, so the slide is copied (or downloaded) as this
 * opens, and the person opens the composer, the caption already in it, and
 * pastes. A popover, not a dialog, so it never stacks on the Wrapped popup.
 */
export function ShareSteps({
  anchor,
  target,
  caption,
  copied,
  onClose,
}: {
  anchor: RefObject<HTMLButtonElement | null>;
  target: SocialTarget;
  caption: string;
  /** Null while the copy is still running. */
  copied: boolean | null;
  onClose: () => void;
}) {
  const network = NETWORKS[target];
  return (
    <Popover
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <PopoverContent
        anchor={anchor}
        side="top"
        align="end"
        sideOffset={8}
        className="wr-menu wr-share-steps w-72 gap-4 p-4"
      >
        <PopoverTitle className="text-base font-semibold">
          Share on {network}
        </PopoverTitle>
        <ol className="o-ws-steps">
          <Step
            done={copied !== null}
            title={
              copied === null
                ? "Copying the slide…"
                : copied
                  ? "Slide copied"
                  : "Slide downloaded"
            }
          />
          <Step title={`Open ${network}`}>
            <p>Your post is already written.</p>
          </Step>
          <Step
            title={
              copied === false
                ? "Attach the downloaded slide"
                : "Paste the slide into your post"
            }
          />
        </ol>
        <Btn
          variant="primary"
          // The clipboard drops a write that hasn't finished once the new
          // tab takes focus.
          disabled={copied === null}
          onClick={() => {
            window.open(
              composerUrl(target, caption),
              "_blank",
              "noopener,noreferrer",
            );
            onClose();
          }}
        >
          Open {network}
          <ArrowSquareOutIcon aria-hidden />
        </Btn>
      </PopoverContent>
    </Popover>
  );
}
