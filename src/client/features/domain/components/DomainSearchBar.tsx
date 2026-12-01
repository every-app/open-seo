import type { FormEvent, RefObject } from "react";
import { useStore } from "@tanstack/react-form";
import { InfoIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { getFieldError } from "@/client/lib/forms";
import type { DomainOverviewControlsForm } from "@/client/features/domain/DomainOverviewPage";
import type { ResearchScope } from "@/shared/researchScope";
import { LabsCountryChip } from "./LabsCountryChip";
import { ScopePicker } from "./ScopePicker";

type Props = {
  controlsForm: DomainOverviewControlsForm;
  inputRef: RefObject<HTMLInputElement | null>;
  onSubmit: (event: FormEvent) => void;
  onDomainChange: (domain: string) => void;
  onScopeChange: (scope: ResearchScope) => void;
};

/**
 * The lookup bar: thick glass across the content, so its edges line up with
 * the panels below. Domain or URL · scope · country · Search. Scope and
 * country apply to the next lookup, like Keyword Research's market.
 */
export function DomainSearchBar({
  controlsForm,
  inputRef,
  onSubmit,
  onDomainChange,
  onScopeChange,
}: Props) {
  const domainError = useStore(controlsForm.store, (state) =>
    getFieldError(state.fieldMeta.domain?.errors ?? []),
  );

  return (
    <form
      noValidate
      role="search"
      aria-label="Domain lookup"
      onSubmit={onSubmit}
    >
      <div
        className="o-search o-lens o-thick o-cast"
        data-glass="search"
        data-invalid={domainError ? "" : undefined}
      >
        <label className="o-q">
          <MagnifyingGlassIcon aria-hidden />
          <controlsForm.Field name="domain">
            {(field) => (
              <input
                ref={inputRef}
                value={field.state.value}
                placeholder="Enter a domain or URL"
                aria-label="Domain or URL"
                aria-invalid={domainError ? true : undefined}
                aria-describedby={
                  domainError ? "domain-input-error" : undefined
                }
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                onChange={(event) => {
                  field.handleChange(event.target.value);
                  onDomainChange(event.target.value);
                }}
              />
            )}
          </controlsForm.Field>
        </label>
        <div className="o-search-tools">
          <span className="o-vsep" aria-hidden />
          <controlsForm.Field name="scope">
            {(field) => (
              <ScopePicker
                value={field.state.value}
                onChange={(scope) => {
                  field.handleChange(scope);
                  onScopeChange(scope);
                }}
              />
            )}
          </controlsForm.Field>
          <span className="o-vsep" aria-hidden />
          <div className="o-market">
            <controlsForm.Field name="locationCode">
              {(field) => (
                <LabsCountryChip
                  value={field.state.value}
                  onChange={(code) => field.handleChange(code)}
                />
              )}
            </controlsForm.Field>
          </div>
          <button type="submit" className="o-btn o-btn-primary">
            Search
          </button>
        </div>
      </div>
      {domainError ? (
        <p id="domain-input-error" role="alert" className="o-search-note o-bad">
          <InfoIcon aria-hidden />
          {domainError}
        </p>
      ) : null}
    </form>
  );
}
