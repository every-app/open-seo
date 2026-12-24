import { SlidersHorizontalIcon } from "@phosphor-icons/react";
import { Seg } from "@/client/components/optic";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/client/components/ui/popover";
import {
  BACKLINKS_PROVIDERS,
  BACKLINKS_PROVIDER_LABELS,
  backlinksProviderSchema,
  type BacklinksProvider,
} from "@/shared/dataProviders";
import type { BacklinksNavigate } from "./backlinksPageTypes";

function key(projectId: string) {
  return `backlinks-provider:${projectId}`;
}

export function preferredProvider(projectId: string) {
  try {
    return backlinksProviderSchema.safeParse(
      localStorage.getItem(key(projectId)),
    ).data;
  } catch {
    return undefined;
  }
}

export function BacklinksSettings({
  projectId,
  value,
  navigate,
}: {
  projectId: string;
  value: BacklinksProvider;
  navigate: BacklinksNavigate;
}) {
  function select(provider: BacklinksProvider) {
    if (provider === value) return;
    try {
      localStorage.setItem(key(projectId), provider);
    } catch {
      // The URL still carries the choice when browser storage is disabled.
    }
    navigate({
      search: (prev) => ({ target: prev.target, scope: prev.scope, provider }),
      replace: true,
    });
  }
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm"
            aria-label="Backlinks settings"
            title="Backlinks settings"
          />
        }
      >
        <SlidersHorizontalIcon aria-hidden />
        <span className="hidden sm:inline">Backlinks settings</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)] p-4">
        <PopoverTitle>Backlinks data source</PopoverTitle>
        <Seg
          label="Data source"
          value={value}
          onChange={select}
          options={BACKLINKS_PROVIDERS.map((provider) => ({
            value: provider,
            label: BACKLINKS_PROVIDER_LABELS[provider],
          }))}
        />
        <p className="text-sm text-muted-foreground">
          Moz reports a larger link index. Only DataForSEO supports subfolder
          searches.
        </p>
      </PopoverContent>
    </Popover>
  );
}
