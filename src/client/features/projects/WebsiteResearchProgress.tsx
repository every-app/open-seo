import { useEffect, useState } from "react";
import { CircleIcon, CheckCircleIcon } from "@phosphor-icons/react";
import { Spinner } from "@/client/components/optic";

// Website setup doesn't report progress. Only this flow estimates the step.
const STEP_MS = 15_000;

/** Research fills only missing context, so only those steps are listed. */
export function WebsiteResearchProgress({
  missingOverview,
  missingCompetitors,
  note,
}: {
  missingOverview: boolean;
  missingCompetitors: boolean;
  note?: string;
}) {
  const steps = [
    ...(missingOverview ? ["Researching your website"] : []),
    ...(missingCompetitors ? ["Finding competitors"] : []),
    "Preparing topics and prompts",
  ];
  const [current, setCurrent] = useState(0);
  useEffect(() => {
    const interval = window.setInterval(
      () => setCurrent((index) => Math.min(index + 1, steps.length - 1)),
      STEP_MS,
    );
    return () => window.clearInterval(interval);
  }, [steps.length]);
  return (
    <ResearchProgress
      current={current}
      steps={steps}
      note={`This can take a few minutes.${note ? ` ${note}` : ""}`}
    />
  );
}

export function ResearchProgress({
  current,
  steps,
  note,
}: {
  current: number;
  steps: string[];
  note: string;
}) {
  return (
    <div className="flex flex-col items-center gap-5 py-12 text-center">
      {steps.length > 1 && (
        <p
          role="status"
          aria-atomic="true"
          className="text-xs font-medium text-muted-foreground"
        >
          Step {current + 1} of {steps.length}
          <span className="sr-only">: {steps[current]}</span>
        </p>
      )}
      <ol className="space-y-3 text-left">
        {steps.map((step, index) => (
          <li
            key={step}
            aria-current={index === current ? "step" : undefined}
            className={`flex items-center gap-3 text-sm ${index > current ? "text-muted-foreground" : ""}`}
          >
            {index < current ? (
              <CheckCircleIcon className="size-4 text-success" aria-hidden />
            ) : index === current ? (
              <span className="grid size-4 place-items-center">
                <Spinner />
              </span>
            ) : (
              <CircleIcon className="size-4 opacity-40" aria-hidden />
            )}
            {step}
          </li>
        ))}
      </ol>
      <p className="max-w-sm text-xs text-muted-foreground">{note}</p>
    </div>
  );
}
