import { env } from "cloudflare:workers";
import { waitForProviderRetry } from "../provider-retry";
import type { CloroSlots } from "./CloroSlots";

// Only hosted production binds the shared account and its background queue.
export function cloroSlots() {
  if (env.SCHEDULED_CLORO && !env.CLORO_SLOTS)
    throw new Error("Missing production Cloro limiter");
  return env.CLORO_SLOTS?.getByName("production");
}

// A slow admission RPC must not extend the caller's search deadline.
export async function waitForCloroSlot(
  slots: DurableObjectStub<CloroSlots>,
  id: string,
  signal: AbortSignal,
) {
  let stop!: () => void;
  const cancelled = new Promise<void>((resolve) => {
    stop = resolve;
  });
  signal.addEventListener("abort", stop, { once: true });
  try {
    while (!signal.aborted) {
      if (await Promise.race([slots.claim(id), cancelled])) return;
      await waitForProviderRetry(1000, signal);
    }
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

export async function finishCloroSlot(
  slots: DurableObjectStub<CloroSlots>,
  id: string,
  index: number,
  disconnected: boolean,
) {
  try {
    await slots.finish(id, index, disconnected);
  } catch {
    console.warn(disconnected ? "cloro.retain-failed" : "cloro.release-failed");
  }
}

export async function releaseCloroSlots(
  slots: DurableObjectStub<CloroSlots>,
  id: string,
  from = 0,
) {
  // A lost release expires. Never lose a paid response or trigger a replay.
  try {
    await slots.release(id, from);
  } catch {
    console.warn("cloro.release-failed");
  }
}
