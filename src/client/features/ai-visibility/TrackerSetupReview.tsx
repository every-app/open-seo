import { Btn } from "@/client/components/optic";
import { aiMarketLabel, type AiCostEstimate } from "@/shared/ai-visibility";
import { EngineLabel } from "./EngineLabel";
import type { AiTrackerPatch } from "@/types/schemas/ai-visibility";
import { AiQueryError, aiMoney } from "./shared";

export type TrackerSetupReviewData = {
  patch: AiTrackerPatch;
  estimate: AiCostEstimate;
};

export function TrackerSetupReview({
  review,
  enabled,
  creating,
  pending,
  error,
  canSchedule,
  scheduling,
  onBack,
  onSave,
  onSaveAndSchedule,
}: {
  review: TrackerSetupReviewData;
  enabled: boolean;
  /** No tracker yet; saving creates one on the weekly schedule. */
  creating: boolean;
  pending: boolean;
  error: unknown;
  canSchedule: boolean;
  scheduling: boolean;
  onBack: () => void;
  onSave: () => void;
  onSaveAndSchedule: () => void;
}) {
  const paused = !enabled && !creating;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-(--o-ink-2)">
        Review your changes before saving.{" "}
        {enabled
          ? "These settings apply to your enabled schedule."
          : creating
            ? "Tracking runs weekly. The first check is a week from now; use Run now for results sooner."
            : "Track weekly to collect fresh answers once a week. A tracker that has never run on a schedule also runs its first check now."}
      </p>
      <dl className="av-review-box grid grid-cols-2 gap-4">
        {review.patch.engines && (
          <div>
            <dt className="text-(--o-ink-2)">Engines</dt>
            <dd className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
              {review.patch.engines?.map((engine) => (
                <EngineLabel key={engine} engine={engine} />
              ))}
            </dd>
          </div>
        )}
        {review.patch.prompts !== undefined && (
          <div>
            <dt className="text-(--o-ink-2)">New prompts</dt>
            <dd className="mt-1">{review.patch.prompts?.length ?? 0}</dd>
          </div>
        )}
        {review.patch.prompts?.[0]?.topic && (
          <div>
            <dt className="text-(--o-ink-2)">Topic</dt>
            <dd className="mt-1">{review.patch.prompts[0].topic}</dd>
          </div>
        )}
        {review.patch.locationCode && review.patch.languageCode && (
          <div>
            <dt className="text-(--o-ink-2)">Market</dt>
            <dd className="mt-1">
              {aiMarketLabel({
                locationCode: review.patch.locationCode,
                languageCode: review.patch.languageCode,
              })}
            </dd>
          </div>
        )}
      </dl>
      {!!review.patch.prompts?.length && (
        <div
          className="av-review-box max-h-56 space-y-2 overflow-y-auto"
          data-ph-mask
        >
          <h3 className="font-semibold">Prompts to add</h3>
          {review.patch.prompts.map((prompt) => (
            <p key={prompt.text} className="whitespace-pre-wrap">
              {prompt.text}
            </p>
          ))}
        </div>
      )}
      <div className="av-review-box space-y-1">
        <p>
          Each run collects <strong>{review.estimate.observations}</strong>{" "}
          {review.estimate.observations === 1 ? "answer" : "answers"} for{" "}
          <strong>{aiMoney(review.estimate.costUsd)}</strong>
        </p>
        <p>
          <strong>{aiMoney(review.estimate.monthlyCostUsd)}</strong> estimated
          per month if it runs {review.estimate.scheduleInterval}.
        </p>
      </div>
      {!!error && <AiQueryError error={error} />}
      <div className="o-dialog-actions flex-wrap">
        <Btn variant="quiet" disabled={pending} onClick={onBack}>
          Back to editing
        </Btn>
        <Btn
          variant={paused ? "secondary" : "primary"}
          disabled={pending}
          pending={pending && !scheduling}
          onClick={onSave}
        >
          {enabled
            ? "Save reviewed changes"
            : creating
              ? "Save and track weekly"
              : "Save as paused"}
        </Btn>
        {paused && (
          <Btn
            variant="primary"
            disabled={
              pending || !canSchedule || review.estimate.observations === 0
            }
            pending={pending && scheduling}
            onClick={onSaveAndSchedule}
          >
            Save and track weekly
          </Btn>
        )}
      </div>
    </div>
  );
}
