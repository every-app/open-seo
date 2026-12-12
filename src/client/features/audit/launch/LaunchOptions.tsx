import { useId, useState, type ReactNode } from "react";
import { Select as SelectPrimitive } from "@base-ui/react/select";
import { Link } from "@tanstack/react-router";
import { useStore } from "@tanstack/react-form";
import {
  CaretDownIcon,
  FolderOpenIcon,
  GlobeIcon,
  SlidersHorizontalIcon,
} from "@phosphor-icons/react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/client/components/ui/popover";
import { SelectContent, SelectItem } from "@/client/components/ui/select";
import { fmtInt, Switch } from "@/client/components/optic";
import {
  clampMaxPagesInput,
  MIN_PAGES,
} from "@/client/features/audit/launch/types";
import type { useAuditFields } from "@/client/features/audit/launch/useLaunchController";
import { getFieldError } from "@/client/lib/forms";
import {
  isEveryAppClientAuthMode,
  isHostedClientAuthMode,
} from "@/lib/auth-mode";
import {
  FREE_MAX_AUDIT_PAGES,
  PAID_MAX_AUDIT_PAGES,
} from "@/shared/audit-limits";
import { renderingEstimateText } from "@/shared/audit-rendering";
import { splitExcludePathsInput } from "@/shared/audit-exclude-paths";
import { AUDIT_CRAWL_SCOPES, type AuditCrawlScope } from "@/shared/audit-scope";
import {
  RESEARCH_SCOPE_DESCRIPTIONS,
  RESEARCH_SCOPE_EXAMPLES,
  RESEARCH_SCOPE_LABELS,
} from "@/shared/researchScope";
import { SUBSCRIBE_ROUTE } from "@/shared/billing";

type Controller = ReturnType<typeof useAuditFields>;
type LaunchForm = Controller["launchForm"];

const SCOPE_ITEMS = AUDIT_CRAWL_SCOPES.map((scope) => ({
  value: scope,
  label: RESEARCH_SCOPE_LABELS[scope],
}));

const AUDIT_SCOPE_ICONS: Record<AuditCrawlScope, typeof GlobeIcon> = {
  domain: GlobeIcon,
  subfolder: FolderOpenIcon,
};

const PAGE_PRESETS = [10, 50, 100, 500, 1000, 5000];

/** What part of the site an audit crawls, matching Domain Overview's scope menu. */
export function AuditScopePicker({ controller }: { controller: Controller }) {
  const { launchForm, setScope } = controller;
  const value = useStore(launchForm.store, (state) => state.values.scope);
  const Icon = AUDIT_SCOPE_ICONS[value];

  return (
    <SelectPrimitive.Root
      items={SCOPE_ITEMS}
      value={value}
      onValueChange={(scope) => {
        if (scope != null) setScope(scope);
      }}
    >
      <SelectPrimitive.Trigger
        className="o-btn o-btn-quiet o-audit-scope"
        aria-label={`Crawl scope: ${RESEARCH_SCOPE_LABELS[value]}`}
        title={RESEARCH_SCOPE_DESCRIPTIONS[value]}
      >
        <Icon aria-hidden />
        {RESEARCH_SCOPE_LABELS[value]}
        <CaretDownIcon aria-hidden />
      </SelectPrimitive.Trigger>
      <SelectContent
        align="end"
        alignItemWithTrigger={false}
        sideOffset={10}
        className="o-area-audit-pop o-audit-scope-menu"
      >
        {AUDIT_CRAWL_SCOPES.map((scope) => {
          const ItemIcon = AUDIT_SCOPE_ICONS[scope];
          return (
            <SelectItem key={scope} value={scope}>
              <ItemIcon aria-hidden />
              <span className="o-audit-scope-text">
                <b>{RESEARCH_SCOPE_LABELS[scope]}</b>
                <small>{RESEARCH_SCOPE_DESCRIPTIONS[scope]}</small>
                <code>{RESEARCH_SCOPE_EXAMPLES[scope]}</code>
              </span>
            </SelectItem>
          );
        })}
      </SelectContent>
    </SelectPrimitive.Root>
  );
}

export function PagesPicker({ controller }: { controller: Controller }) {
  const { launchForm, maxPagesLimit, commitMaxPagesInput } = controller;
  const inputId = useId();
  const value = useStore(
    launchForm.store,
    (state) => state.values.maxPagesInput,
  );
  const pages = clampMaxPagesInput(value, maxPagesLimit);
  const presets = PAGE_PRESETS.filter((preset) => preset <= maxPagesLimit);
  if (maxPagesLimit === FREE_MAX_AUDIT_PAGES && !presets.includes(25)) {
    presets.splice(1, 0, 25);
  }

  return (
    <Popover
      onOpenChange={(open) => {
        if (!open) commitMaxPagesInput();
      }}
    >
      <PopoverTrigger
        render={
          <button
            type="button"
            className="o-btn o-btn-quiet"
            aria-label={`Pages to crawl: ${pages}`}
          />
        }
      >
        <span className="o-tnum">{fmtInt(pages)}</span>
        <span className="o-muted">pages</span>
        <CaretDownIcon aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={10}
        className="o-pop o-area-audit-pop gap-0"
      >
        <div className="o-pop-h">
          <b>Pages to crawl</b>
          <span>
            {fmtInt(MIN_PAGES)} to {fmtInt(maxPagesLimit)}
          </span>
        </div>
        <div className="o-pages-field">
          <label className="o-field" htmlFor={inputId}>
            <input
              id={inputId}
              type="text"
              inputMode="numeric"
              aria-label="Max pages"
              value={value}
              onChange={(event) => {
                const next = event.target.value;
                if (!/^\d*$/.test(next)) return;
                launchForm.setFieldValue("maxPagesInput", next);
                if (launchForm.state.errorMap.onSubmit) {
                  launchForm.setErrorMap({ onSubmit: undefined });
                }
              }}
              onBlur={commitMaxPagesInput}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitMaxPagesInput();
                }
              }}
            />
            <span className="o-unit">pages</span>
          </label>
          <div className="o-presets" role="group" aria-label="Common sizes">
            {presets.map((preset) => (
              <button
                key={preset}
                type="button"
                className="o-preset o-tnum"
                aria-pressed={pages === preset}
                onClick={() =>
                  launchForm.setFieldValue("maxPagesInput", String(preset))
                }
              >
                {fmtInt(preset)}
              </button>
            ))}
          </div>
          {maxPagesLimit < PAID_MAX_AUDIT_PAGES ? (
            <p className="o-pop-hint">
              <Link to={SUBSCRIBE_ROUTE} search={{ upgrade: true }}>
                Upgrade
              </Link>{" "}
              to crawl up to {fmtInt(PAID_MAX_AUDIT_PAGES)}.
            </p>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Lighthouse, rendering and skipped paths. Most audits use none of them. */
export function LaunchOptions({ controller }: { controller: Controller }) {
  const [open, setOpen] = useState(false);
  const values = useStore(controller.launchForm.store, (s) => s.values);
  const changedCount = [
    values.runLighthouse,
    values.renderJavaScript,
    splitExcludePathsInput(values.excludePathsInput).length > 0,
  ].filter(Boolean).length;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            className="o-btn o-btn-quiet"
            aria-label={
              changedCount > 0
                ? `Audit options, ${changedCount} on`
                : "Audit options"
            }
          />
        }
      >
        <SlidersHorizontalIcon aria-hidden />
        <span className="o-lbl">Options</span>
        {changedCount > 0 ? (
          <span className="o-badge">{changedCount}</span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={10}
        className="o-pop o-area-audit-pop o-options-pop gap-0"
      >
        <div className="o-pop-h">
          <b>Audit options</b>
        </div>
        <AuditOptionFields controller={controller} />
      </PopoverContent>
    </Popover>
  );
}

export function AuditOptionFields({
  controller,
  canRunLighthouse = true,
}: {
  controller: Controller;
  canRunLighthouse?: boolean;
}) {
  const { launchForm } = controller;
  const id = useId();
  return (
    <>
      <launchForm.Field name="runLighthouse">
        {(field) => (
          <ToggleRow
            id={`${id}-lighthouse`}
            label="Lighthouse checks"
            disabled={!canRunLighthouse && !field.state.value}
            help={
              canRunLighthouse
                ? "Speed, accessibility and SEO scores for up to 10 pages on mobile and desktop."
                : "Connect DataForSEO to run Lighthouse checks."
            }
            checked={field.state.value}
            onChange={field.handleChange}
          />
        )}
      </launchForm.Field>
      <launchForm.Field name="renderJavaScript">
        {(field) => (
          <ToggleRow
            id={`${id}-render`}
            label="Render JavaScript"
            help={
              <RenderHelp
                canRender={controller.canRenderJavaScript}
                form={launchForm}
                maxPagesLimit={controller.maxPagesLimit}
              />
            }
            checked={field.state.value}
            disabled={!controller.canRenderJavaScript && !field.state.value}
            onChange={field.handleChange}
          />
        )}
      </launchForm.Field>
      <div className="o-pop-sep" />
      <ExcludePaths form={launchForm} />
    </>
  );
}
function RenderHelp({
  canRender,
  form,
  maxPagesLimit,
}: {
  canRender: boolean | undefined;
  form: LaunchForm;
  maxPagesLimit: number;
}) {
  const { renderJavaScript, maxPagesInput } = useStore(
    form.store,
    (state) => state.values,
  );
  if (canRender === false && isEveryAppClientAuthMode()) {
    return (
      <>
        Not set up on your Every App gateway yet. An owner or admin sets it with{" "}
        <code>pnpm everyapp secret set CONTEXT_API_KEY</code>.
      </>
    );
  }
  if (canRender === false) {
    return (
      <>
        This deployment has no browser, so rendering needs a Context.dev API
        key. Set <code>CONTEXT_API_KEY</code>, restart OpenSEO, then reload.{" "}
        <a
          href="https://github.com/every-app/open-seo/blob/main/docs/SELF_HOSTING_CLOUDFLARE_OPERATIONS.md#render-javascript-in-site-audits"
          target="_blank"
          rel="noreferrer"
        >
          Setup guide
        </a>
      </>
    );
  }
  return (
    <>
      Loads each page in a browser before checking it, for sites that build
      their pages with JavaScript. Slower.
      {renderJavaScript && isHostedClientAuthMode()
        ? ` ${renderingEstimateText(clampMaxPagesInput(maxPagesInput, maxPagesLimit))}`
        : null}
    </>
  );
}

function ExcludePaths({ form }: { form: LaunchForm }) {
  const id = useId();
  return (
    <form.Field name="excludePathsInput">
      {(field) => {
        const error = getFieldError(field.state.meta.errors);
        return (
          <div className="o-exclude">
            <label className="o-pop-label" htmlFor={id}>
              Skip these paths
            </label>
            <textarea
              id={id}
              rows={3}
              className="o-textarea"
              placeholder={"/blog/\n/*/print"}
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              aria-describedby={`${id}-hint`}
              value={field.state.value}
              onBlur={field.handleBlur}
              onChange={(event) => field.handleChange(event.target.value)}
            />
            {error ? (
              <p className="o-pop-hint o-bad" role="alert">
                {error}
              </p>
            ) : null}
            <p className="o-pop-hint" id={`${id}-hint`}>
              One per line. <code>/blog/</code> skips everything under /blog/,
              and <code>*</code> matches anything. Skipped pages don't count
              toward the page limit.
            </p>
          </div>
        );
      }}
    </form.Field>
  );
}

function ToggleRow({
  id,
  label,
  help,
  checked,
  disabled = false,
  onChange,
}: {
  id: string;
  label: string;
  help: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="o-toggle-row" data-disabled={disabled ? "" : undefined}>
      <span>
        <b id={`${id}-label`}>{label}</b>
        <small id={`${id}-help`}>{help}</small>
      </span>
      <Switch
        id={id}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-help`}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </div>
  );
}
