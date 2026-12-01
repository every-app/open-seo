import { Select as SelectPrimitive } from "@base-ui/react/select";
import {
  CaretDownIcon,
  FileIcon,
  FolderOpenIcon,
  GlobeIcon,
  StackIcon,
} from "@phosphor-icons/react";
import { SelectContent, SelectItem } from "@/client/components/ui/select";
import {
  RESEARCH_SCOPES,
  RESEARCH_SCOPE_DESCRIPTIONS,
  RESEARCH_SCOPE_EXAMPLES,
  RESEARCH_SCOPE_LABELS,
  type ResearchScope,
} from "@/shared/researchScope";

const ITEMS = RESEARCH_SCOPES.map((scope) => ({
  value: scope,
  label: RESEARCH_SCOPE_LABELS[scope],
}));

/** One icon per scope, from the widest (every subdomain) to one page. */
export const SCOPE_ICONS: Record<ResearchScope, typeof GlobeIcon> = {
  subdomains: StackIcon,
  domain: GlobeIcon,
  subfolder: FolderOpenIcon,
  exact_url: FileIcon,
};

/**
 * What part of the site a lookup covers, as a quiet button in the search bar.
 * Each option says what it covers and shows the pattern it matches.
 */
export function ScopePicker({
  value,
  onChange,
}: {
  value: ResearchScope;
  onChange: (scope: ResearchScope) => void;
}) {
  const Icon = SCOPE_ICONS[value];
  return (
    <SelectPrimitive.Root
      items={ITEMS}
      value={value}
      onValueChange={(scope) => {
        if (scope != null) onChange(scope);
      }}
    >
      <SelectPrimitive.Trigger
        className="o-btn o-btn-quiet o-dom-scope"
        aria-label={`Scope: ${RESEARCH_SCOPE_LABELS[value]}`}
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
        className="o-area-domain o-dom-scope-menu"
      >
        {RESEARCH_SCOPES.map((scope) => {
          const ItemIcon = SCOPE_ICONS[scope];
          return (
            <SelectItem key={scope} value={scope}>
              <ItemIcon aria-hidden />
              <span className="o-dom-scope-text">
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
