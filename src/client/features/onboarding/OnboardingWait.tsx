import { Spinner } from "@/client/components/optic";

/** "Checking…" while a step loads what it needs. */
export function OnboardingWait() {
  return (
    <p className="o-ob-wait">
      <Spinner size="xs" label="Checking…" />
      <span aria-hidden>Checking…</span>
    </p>
  );
}
