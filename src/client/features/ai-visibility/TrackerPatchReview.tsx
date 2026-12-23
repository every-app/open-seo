import { useId, useState, type ReactNode } from "react";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { Btn, GlassDialog } from "@/client/components/optic";
import { Field, FieldLabel } from "@/client/components/ui/field";
import { Textarea } from "@/client/components/ui/textarea";
import {
  estimateAiVisibilityCost,
  saveAiVisibilityTracker,
} from "@/serverFunctions/ai-visibility";
import type { AiTrackerPatch } from "@/types/schemas/ai-visibility";
import type { AiPrompt, AiTrackerState } from "@/shared/ai-visibility";
import { ExcludeFromMetrics } from "./TrackerPromptFields";
import { TopicField } from "./TopicField";
import {
  AiLoading,
  AiQueryError,
  aiVisibilityKey,
  ScheduledCheckCost,
} from "./shared";

export function TrackerPatchReview({
  projectId,
  state,
  patch,
  children,
  canSave = true,
  onClose,
  onSaved,
}: {
  projectId: string;
  state: AiTrackerState;
  patch: AiTrackerPatch;
  /** Fields that edit the patch, such as its topic. */
  children?: ReactNode;
  /** False while those fields are incomplete. */
  canSave?: boolean;
  onClose: () => void;
  onSaved: (state: AiTrackerState) => void;
}) {
  const estimate = useQuery({
    queryKey: [...aiVisibilityKey(projectId), "changeEstimate", patch],
    queryFn: () => estimateAiVisibilityCost({ data: { projectId, patch } }),
    enabled: Boolean(state.tracker?.enabled),
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
    // The estimate checks the change before Save, for example the topic
    // limit. Editing the patch in place keeps the last result instead of a
    // spinner, and Save waits for the new one.
    placeholderData: keepPreviousData,
  });
  const save = useMutation({
    mutationFn: () =>
      saveAiVisibilityTracker({ data: { projectId, ...patch } }),
    onSuccess: (result) => onSaved(result.state),
  });
  const needsEstimate = state.tracker?.enabled;
  return (
    <GlassDialog
      title="Review tracking change"
      busy={save.isPending}
      closeButton
      onClose={onClose}
    >
      {children}
      {patch.prompts?.map((prompt) => (
        <p
          key={prompt.id ?? prompt.text}
          className="av-review-box whitespace-pre-wrap"
          data-ph-mask
        >
          {prompt.text}
        </p>
      ))}
      {needsEstimate && estimate.isPending ? (
        <AiLoading />
      ) : estimate.isError ? (
        <AiQueryError
          error={estimate.error}
          retry={() => {
            void estimate.refetch();
          }}
        />
      ) : (
        <>
          {needsEstimate && estimate.data && (
            <ScheduledCheckCost estimate={estimate.data} />
          )}
          {save.error && <AiQueryError error={save.error} />}
          <div className="o-dialog-actions">
            <Btn variant="quiet" disabled={save.isPending} onClick={onClose}>
              Cancel
            </Btn>
            <Btn
              variant="primary"
              disabled={!canSave || estimate.isPlaceholderData}
              pending={save.isPending}
              onClick={() => save.mutate()}
            >
              Save change
            </Btn>
          </div>
        </>
      )}
    </GlassDialog>
  );
}

export function PromptEditor({
  prompt,
  state,
  pending,
  onClose,
  onReview,
  onMove,
}: {
  prompt: AiPrompt;
  state: AiTrackerState;
  /** A move is saving. */
  pending: boolean;
  onClose: () => void;
  /** New wording adds a prompt, so its cost needs a review. */
  onReview: (patch: AiTrackerPatch) => void;
  /** A topic change keeps the prompt and its answers, so it saves directly. */
  onMove: (patch: AiTrackerPatch) => void;
}) {
  const [text, setText] = useState(prompt.text);
  const [topic, setTopic] = useState(prompt.topic);
  const [excludeFromMetrics, setExcludeFromMetrics] = useState(
    prompt.excludeFromMetrics,
  );
  const textId = useId();
  // The server compares trimmed wording, so whitespace alone is no rewording.
  const reworded = text.trim() !== prompt.text;
  return (
    <GlassDialog title="Edit prompt" size="lg" closeButton onClose={onClose}>
      <Field>
        <FieldLabel htmlFor={textId}>Exact prompt</FieldLabel>
        <Textarea
          id={textId}
          className="min-h-28"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={2000}
          data-ph-mask
        />
      </Field>
      <TopicField topics={state.topics} value={topic} onChange={setTopic} />
      <ExcludeFromMetrics
        checked={excludeFromMetrics}
        onChange={setExcludeFromMetrics}
      />
      <div className="o-dialog-actions">
        {excludeFromMetrics !== prompt.excludeFromMetrics && (
          <span className="mr-auto self-center text-xs text-(--o-ink-2)">
            Applies from the next check.
          </span>
        )}
        <Btn variant="quiet" onClick={onClose}>
          Cancel
        </Btn>
        <Btn
          variant="primary"
          disabled={
            !text.trim() ||
            !topic.trim() ||
            (!reworded &&
              topic === prompt.topic &&
              excludeFromMetrics === prompt.excludeFromMetrics)
          }
          pending={pending}
          onClick={() => {
            const patch = {
              prompts: [{ id: prompt.id, text, topic, excludeFromMetrics }],
            };
            if (reworded) onReview(patch);
            else onMove(patch);
          }}
        >
          {reworded ? "Review change" : "Save"}
        </Btn>
      </div>
    </GlassDialog>
  );
}
