import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  applyGlass,
  canRefract,
  clearGlassFilters,
  OPTIC_DEFS_ID,
} from "@/client/features/optic/glass";

/** Shared popups that Optic turns into floating glass, and the current nav item. */
const AUTO_GLASS: [selector: string, preset: string][] = [
  [
    '[data-slot="popover-content"], [data-slot="dropdown-menu-content"], [data-slot="combobox-content"], [data-slot="select-content"], [data-slot="dropdown-menu-sub-content"]',
    "menu",
  ],
  ['[data-slot="sidebar-menu-button"][data-active]', "lozenge"],
];

/**
 * Turns on the Optic finish while mounted: the ground behind the app, the
 * tokens (via `data-finish` on <html>, so portalled popups get them too) and
 * refraction maps for every glass element.
 */
export function OpticFinish() {
  const [mounted, setMounted] = useState(false);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.finish = "optic";
    const refract = canRefract();
    if (refract) root.dataset.refract = "";
    setMounted(true);

    const observed = new WeakSet<Element>();
    const resize = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target instanceof HTMLElement) applyGlass(entry.target);
      }
    });

    let scanFrame = 0;
    const scan = () => {
      scanFrame = 0;
      for (const [selector, preset] of AUTO_GLASS) {
        for (const el of document.querySelectorAll<HTMLElement>(selector)) {
          if (!el.dataset.glass) el.dataset.glass = preset;
        }
      }
      // A nav item that stops being current loses its glass.
      for (const el of document.querySelectorAll<HTMLElement>(
        '[data-slot="sidebar-menu-button"][data-glass]:not([data-active])',
      )) {
        delete el.dataset.glass;
        el.style.removeProperty("--refract");
      }
      if (!refract) return;
      for (const el of document.querySelectorAll<HTMLElement>("[data-glass]")) {
        if (observed.has(el)) continue;
        observed.add(el);
        resize.observe(el);
      }
    };
    const scheduleScan = () => {
      if (!scanFrame) scanFrame = requestAnimationFrame(scan);
    };
    const mutations = new MutationObserver(scheduleScan);
    mutations.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-active", "data-glass"],
    });
    scheduleScan();

    return () => {
      cancelAnimationFrame(scanFrame);
      mutations.disconnect();
      resize.disconnect();
      clearGlassFilters();
      delete root.dataset.finish;
      delete root.dataset.refract;
      for (const el of document.querySelectorAll<HTMLElement>("[data-glass]")) {
        el.style.removeProperty("--refract");
      }
    };
  }, []);

  if (!mounted) return null;
  return createPortal(
    <>
      <div className="o-ground" aria-hidden />
      <svg
        width="0"
        height="0"
        style={{ position: "absolute" }}
        aria-hidden
        focusable="false"
      >
        <defs id={OPTIC_DEFS_ID} />
      </svg>
    </>,
    document.body,
  );
}
