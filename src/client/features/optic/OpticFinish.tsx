import { useLayoutEffect } from "react";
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
 * refraction maps for every glass element. Screens that can render inside
 * the app shell or on their own (the 404 and error pages) mount it too, so
 * the finish stays on until the last one unmounts.
 */
export function OpticFinish() {
  useLayoutEffect(() => {
    mounts += 1;
    if (mounts === 1) stopFinish = startFinish();
    return () => {
      mounts -= 1;
      if (mounts === 0) stopFinish?.();
    };
  }, []);
  return null;
}

let mounts = 0;
let stopFinish: (() => void) | null = null;

function startFinish() {
  const root = document.documentElement;
  root.dataset.finish = "optic";
  const refract = canRefract();
  if (refract) root.dataset.refract = "";

  const ground = document.createElement("div");
  ground.className = "o-ground";
  ground.setAttribute("aria-hidden", "true");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.style.position = "absolute";
  const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
  defs.id = OPTIC_DEFS_ID;
  svg.appendChild(defs);
  document.body.appendChild(ground);
  document.body.appendChild(svg);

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
    ground.remove();
    svg.remove();
    delete root.dataset.finish;
    delete root.dataset.refract;
    for (const el of document.querySelectorAll<HTMLElement>("[data-glass]")) {
      el.style.removeProperty("--refract");
    }
  };
}
