import type { BacklinksProvider } from "@/shared/dataProviders";
import { useLayoutEffect, useRef } from "react";
import { XIcon } from "@phosphor-icons/react";
import { SearchTabStatus } from "@/client/features/search-tabs/SearchTabStrip";
import type { SearchTab } from "@/client/features/search-tabs/types";
import { useLozenge } from "./controls";

/**
 * Open searches, like tabs above an address bar. The current one sits on a
 * glass lozenge that slides as you switch.
 */
export function SearchTabs({
  projectId,
  backlinksProvider,
  tabs,
  activeTabId,
  onSelect,
  onClose,
  onViewed,
}: {
  projectId: string;
  backlinksProvider?: BacklinksProvider;
  tabs: SearchTab[];
  activeTabId: string | null;
  onSelect: (tab: SearchTab) => void;
  onClose: (tabId: string) => void;
  onViewed: (tabId: string, when?: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const lz = useRef<HTMLSpanElement>(null);
  useLozenge(box, lz, `${activeTabId}|${tabs.length}`);
  useLayoutEffect(() => {
    // Scroll only the strip. Key its router restoration by the active tab
    // so the previous search's offset can't hide the new one after layout.
    const strip = box.current;
    const active = strip?.querySelector<HTMLElement>("[data-active]");
    if (!strip || !active) return;
    const left = active.offsetLeft;
    const right = left + active.offsetWidth;
    if (left < strip.scrollLeft) strip.scrollLeft = left;
    else if (right > strip.scrollLeft + strip.clientWidth)
      strip.scrollLeft = right - strip.clientWidth;
  }, [activeTabId, tabs.length]);

  if (tabs.length === 0) return <div className="o-tabs" />;

  return (
    <div
      ref={box}
      className="o-tabs"
      data-scroll-restoration-id={activeTabId ?? undefined}
      role="tablist"
      aria-label="Search tabs"
      onKeyDown={(event) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!step) return;
        const index = tabs.findIndex((tab) => tab.id === activeTabId);
        const next = tabs[(index + step + tabs.length) % tabs.length];
        if (!next) return;
        event.preventDefault();
        onSelect(next);
        box.current
          ?.querySelector<HTMLButtonElement>(`[data-tab-id="${next.id}"]`)
          ?.focus();
      }}
    >
      <span ref={lz} className="o-lz o-thick o-cast" aria-hidden />
      {tabs.map((tab) => {
        const active = tab.id === activeTabId;
        return (
          <div
            key={tab.id}
            className="o-tab"
            data-active={active ? "" : undefined}
            data-lz-on={active ? "" : undefined}
            data-search-tab-id={tab.id}
          >
            <button
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active || (!activeTabId && tab === tabs[0]) ? 0 : -1}
              data-tab-id={tab.id}
              data-search-tab-id={tab.id}
              onClick={() => onSelect(tab)}
              title={tab.label}
            >
              <span className="o-tab-status">
                <SearchTabStatus
                  backlinksProvider={backlinksProvider}
                  tab={tab}
                  projectId={projectId}
                  active={active}
                  onViewed={onViewed}
                />
              </span>
              <span className="o-tab-label">{tab.label}</span>
            </button>
            <button
              type="button"
              className="o-x"
              data-search-tab-id={tab.id}
              aria-label={`Close ${tab.label} tab`}
              onClick={() => onClose(tab.id)}
            >
              <XIcon aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}
