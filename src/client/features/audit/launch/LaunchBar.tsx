import type { RefObject } from "react";
import { useStore } from "@tanstack/react-form";
import { GlobeIcon, InfoIcon } from "@phosphor-icons/react";
import { Spinner } from "@/client/components/optic";
import {
  AuditScopePicker,
  LaunchOptions,
  PagesPicker,
} from "@/client/features/audit/launch/LaunchOptions";
import { GetCreditsButton } from "@/client/features/billing/InsufficientCreditsError";
import type {
  useLaunchController,
  useAuditFields,
} from "@/client/features/audit/launch/useLaunchController";
import { getFieldError, getFormError } from "@/client/lib/forms";

type Controller = ReturnType<typeof useLaunchController>;

/**
 * The launch bar: the same thick glass as the keyword search bar, so the page
 * reads as one composition. Site · scope · pages · options · Start audit.
 */
export function LaunchBar({
  controller,
  inputRef,
}: {
  controller: Controller;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const { launchForm } = controller;
  return (
    <form
      noValidate
      aria-label="Start an audit"
      onSubmit={(event) => {
        event.preventDefault();
        void launchForm.handleSubmit();
      }}
    >
      <launchForm.Subscribe
        selector={(state) => getFieldError(state.fieldMeta.url?.errors ?? [])}
      >
        {(urlError) => (
          <div
            className="o-search o-lens o-launch"
            data-invalid={urlError ? "" : undefined}
          >
            <label className="o-q">
              <GlobeIcon aria-hidden />
              <AuditUrl
                controller={controller}
                inputRef={inputRef}
                describedBy="launch-note"
              />
            </label>
            <div className="o-search-tools">
              <span className="o-vsep" aria-hidden />
              <AuditScopePicker controller={controller} />
              <span className="o-vsep" aria-hidden />
              <PagesPicker controller={controller} />
              <span className="o-vsep" aria-hidden />
              <LaunchOptions controller={controller} />
              <launchForm.Subscribe selector={(state) => state.isSubmitting}>
                {(isSubmitting) => (
                  <button
                    type="submit"
                    className="o-btn o-btn-primary"
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? <Spinner size="xs" /> : null}
                    {isSubmitting ? "Starting" : "Start audit"}
                  </button>
                )}
              </launchForm.Subscribe>
            </div>
          </div>
        )}
      </launchForm.Subscribe>
      <LaunchNote controller={controller} />
    </form>
  );
}

export function AuditUrl({
  controller,
  inputRef,
  describedBy,
}: {
  controller: ReturnType<typeof useAuditFields>;
  inputRef?: RefObject<HTMLInputElement | null>;
  describedBy?: string;
}) {
  const { launchForm } = controller;
  return (
    <launchForm.Field name="url">
      {(field) => {
        const urlError = getFieldError(field.state.meta.errors);
        return (
          <input
            ref={inputRef}
            type="text"
            inputMode="url"
            autoComplete="url"
            spellCheck={false}
            aria-label="Site URL"
            aria-invalid={urlError ? true : undefined}
            aria-describedby={describedBy}
            placeholder="Website to audit, like example.com"
            value={field.state.value}
            onBlur={field.handleBlur}
            onChange={(event) => {
              const nextUrl = event.target.value;
              field.handleChange(nextUrl);
              controller.syncScopeForUrl(nextUrl);
              if (launchForm.state.errorMap.onSubmit) {
                launchForm.setErrorMap({ onSubmit: undefined });
              }
            }}
          />
        );
      }}
    </launchForm.Field>
  );
}

function LaunchNote({ controller }: { controller: Controller }) {
  const { launchForm, outOfCredits } = controller;
  const urlError = useStore(launchForm.store, (state) =>
    getFieldError(state.fieldMeta.url?.errors ?? []),
  );
  const excludeError = useStore(launchForm.store, (state) =>
    getFieldError(state.fieldMeta.excludePathsInput?.errors ?? []),
  );
  const submitError = useStore(launchForm.store, (state) =>
    getFormError(state.errorMap.onSubmit),
  );

  if (!urlError && !excludeError && !submitError) return null;
  return (
    <p id="launch-note" role="alert" className="o-search-note o-bad">
      <InfoIcon aria-hidden />
      <span>
        {urlError ??
          (excludeError ? `Exclude paths: ${excludeError}` : submitError)}
      </span>
      {submitError && outOfCredits && !urlError && !excludeError ? (
        <span className="o-note-action">
          <GetCreditsButton />
        </span>
      ) : null}
    </p>
  );
}
