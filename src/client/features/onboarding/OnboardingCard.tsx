import type { ReactNode } from "react";
import { Panel } from "@/client/components/optic";
import { BrandLockup } from "@/client/features/auth/AuthPage";

export function OnboardingCard({
  step,
  steps,
  onStepChange,
  disabled,
  children,
}: {
  step: number;
  steps: string[];
  onStepChange: (index: number) => void;
  disabled: boolean;
  children: ReactNode;
}) {
  return (
    <div className="o-ob-stack">
      <BrandLockup />
      <Panel as="main" className="o-ob-card">
        {/* Each step is named under its bar, so how far there is to go is
            readable without hovering. Phones show the count instead. */}
        <nav className="o-ob-steps" aria-label="Onboarding steps">
          {steps.map((label, index) => (
            <button
              key={label}
              type="button"
              aria-current={index === step - 1 ? "step" : undefined}
              data-done={index < step - 1 ? "" : undefined}
              disabled={disabled || index === step - 1}
              onClick={() => onStepChange(index)}
            >
              <span className="o-ob-bar" />
              <span className="o-ob-step-label">{label}</span>
            </button>
          ))}
        </nav>
        <p className="o-ob-count" aria-hidden>
          Step {step} of {steps.length}
        </p>
        {children}
      </Panel>
    </div>
  );
}
