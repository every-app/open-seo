import type { FormEvent, RefObject } from "react";
import { InfoIcon, ChatCenteredIcon } from "@phosphor-icons/react";
import { useIsMobile } from "@/client/hooks/use-mobile";
import type { PromptExplorerSearch } from "@/client/features/ai-search/promptExplorerQuery";
import {
  ignoresWebSearchCountry,
  supportsWebSearchCountry,
} from "@/shared/prompt-search-countries";
import {
  PROMPT_EXPLORER_MAX_PROMPT_LENGTH,
  PROMPT_EXPLORER_MODELS,
  type PromptExplorerModel,
  type WebSearchCountrySelection,
} from "@/types/schemas/ai-search";
import { AskOptions, BrandField, ModelsMenu } from "./PromptBarMenus";

type Form = PromptExplorerSearch;
type Update = <K extends keyof Form>(key: K, value: Form[K]) => void;

/**
 * Models the chosen country rules out. Every model, not only selected ones: a
 * model that becomes selectable only after a country change must not be
 * checkable while it would be skipped.
 */
function unsupportedModels(form: Form): PromptExplorerModel[] {
  if (!form.webSearch || form.webSearchCountryCode === "default") return [];
  const country = form.webSearchCountryCode;
  return PROMPT_EXPLORER_MODELS.filter(
    (model) =>
      !ignoresWebSearchCountry(model) &&
      !supportsWebSearchCountry(model, country),
  );
}

/**
 * The search bar: thick glass across the content, like Keyword Research's.
 * Prompt · models · brand · options · Ask.
 */
export function PromptSearchBar({
  form,
  update,
  onSubmit,
  validationError,
  inputRef,
  defaultCountry,
  brandSuggestions,
}: {
  form: Form;
  update: Update;
  onSubmit: (event: FormEvent) => void;
  validationError: string | null;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** The project's country hint for these models, the options' resting value. */
  defaultCountry: WebSearchCountrySelection;
  /** Brands worth one click in the brand field: yours first. */
  brandSuggestions: string[];
}) {
  const isMobile = useIsMobile();
  const length = form.prompt.length;
  const overLimit = length > PROMPT_EXPLORER_MAX_PROMPT_LENGTH;
  const nearLimit = length > PROMPT_EXPLORER_MAX_PROMPT_LENGTH - 60;
  const blocked = unsupportedModels(form);
  const runnable = form.models.filter((model) => !blocked.includes(model));
  const error =
    validationError ??
    (overLimit
      ? `Prompts can be up to ${PROMPT_EXPLORER_MAX_PROMPT_LENGTH} characters. This one is ${length}.`
      : null);

  return (
    <form
      noValidate
      role="search"
      aria-label="Prompt Explorer"
      onSubmit={onSubmit}
    >
      <div
        className="o-search o-lens o-thick o-cast"
        data-glass="search"
        data-invalid={error ? "" : undefined}
      >
        <label className="o-q">
          <ChatCenteredIcon aria-hidden />
          <textarea
            ref={inputRef}
            rows={1}
            value={form.prompt}
            maxLength={PROMPT_EXPLORER_MAX_PROMPT_LENGTH + 50}
            placeholder={
              isMobile
                ? "What would a customer ask AI?"
                : "Ask what your customers ask AI, like “which CRM suits a small agency?”"
            }
            aria-label="Prompt"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "prompt-error" : undefined}
            autoComplete="off"
            onChange={(event) => update("prompt", event.target.value)}
            onKeyDown={(event) => {
              // Enter asks. Shift+Enter adds a line to the prompt.
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
        </label>
        <div className="o-search-tools">
          <span className="o-vsep" aria-hidden />
          <ModelsMenu
            form={form}
            update={update}
            blocked={blocked}
            runnable={runnable}
          />
          <BrandField
            value={form.highlightBrand}
            onChange={(value) => update("highlightBrand", value)}
            suggestions={brandSuggestions}
          />
          <span className="o-vsep" aria-hidden />
          <AskOptions
            form={form}
            update={update}
            defaultCountry={defaultCountry}
          />
          <button
            type="submit"
            className="o-btn o-btn-primary"
            disabled={runnable.length === 0}
            title={
              runnable.length === 0
                ? "None of the chosen models can use this country"
                : undefined
            }
          >
            Ask
          </button>
        </div>
      </div>
      {error ? (
        <p id="prompt-error" role="alert" className="o-search-note o-bad">
          <InfoIcon aria-hidden />
          {error}
        </p>
      ) : nearLimit ? (
        <p className="o-search-note pe-count" aria-live="polite">
          {length} of {PROMPT_EXPLORER_MAX_PROMPT_LENGTH} characters
        </p>
      ) : null}
    </form>
  );
}
