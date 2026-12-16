import { useLayoutEffect } from "react";

/**
 * Turns on the Optic finish while mounted: the ground behind the app and the
 * tokens (via `data-finish` on <html>, so portalled popups get them too).
 * Screens that can render inside the app shell or on their own (the 404 and
 * error pages) mount it too, so the finish stays on until the last one
 * unmounts.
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
  const ground = document.createElement("div");
  ground.className = "o-ground";
  ground.setAttribute("aria-hidden", "true");
  document.body.appendChild(ground);
  return () => {
    ground.remove();
    delete root.dataset.finish;
  };
}
