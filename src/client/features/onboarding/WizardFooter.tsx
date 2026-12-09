import type { ReactNode, Ref } from "react";
import { ArrowLeftIcon, ArrowRightIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { Btn, btnClass } from "@/client/components/optic";

export function WizardFooter({
  onBack,
  onSkip,
  skipLabel = "Skip",
  onContinue,
  continueLabel = "Continue",
  continueDisabled = false,
  continueAction,
  continueRef,
  className,
}: {
  onBack?: () => void;
  onSkip?: () => void;
  skipLabel?: string;
  onContinue?: () => void;
  continueLabel?: string;
  continueDisabled?: boolean;
  /** Replaces the continue button; null leaves it out. */
  continueAction?: ReactNode | null;
  continueRef?: Ref<HTMLButtonElement>;
  className?: string;
}) {
  return (
    <div className={cn("o-ob-foot", className)}>
      {onBack ? (
        <Btn
          variant="quiet"
          size="sm"
          className="o-ob-back"
          icon={<ArrowLeftIcon aria-hidden />}
          onClick={onBack}
        >
          Back
        </Btn>
      ) : (
        <span />
      )}
      <div className="o-ob-foot-actions">
        {onSkip ? (
          <Btn variant="quiet" onClick={onSkip}>
            {skipLabel}
          </Btn>
        ) : null}
        {continueAction !== undefined ? (
          continueAction
        ) : (
          <button
            ref={continueRef}
            type="button"
            className={btnClass("primary")}
            onClick={onContinue}
            disabled={continueDisabled || !onContinue}
          >
            {continueLabel}
            <ArrowRightIcon aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
