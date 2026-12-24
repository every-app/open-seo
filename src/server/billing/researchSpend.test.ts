import { beforeEach, expect, it, vi } from "vitest";

// Autumn as it behaves in test mode: a hold lowers `remaining` until it is
// released, a refused hold takes nothing, and `remaining` stops at 0.
const { wallet, autumn } = vi.hoisted(() => {
  const state = {
    balance: {} as Record<string, number>,
    held: new Map<string, { featureId: string; credits: number }>(),
    remaining(featureId: string) {
      let held = 0;
      for (const hold of state.held.values())
        if (hold.featureId === featureId) held += hold.credits;
      return Math.max(0, (state.balance[featureId] ?? 0) - held);
    },
  };
  const fake = {
    async check(arg: {
      featureId: string;
      requiredBalance?: number;
      lock?: { lockId: string };
    }) {
      const allowed =
        state.remaining(arg.featureId) >= (arg.requiredBalance ?? 1);
      if (allowed && arg.lock)
        state.held.set(arg.lock.lockId, {
          featureId: arg.featureId,
          credits: arg.requiredBalance ?? 0,
        });
      return {
        allowed,
        balance: { remaining: state.remaining(arg.featureId) },
      };
    },
    async track(arg: { featureId: string; value: number }) {
      state.balance[arg.featureId] -= arg.value;
    },
    balances: {
      async finalize(arg: { lockId: string }) {
        state.held.delete(arg.lockId);
        return { success: true };
      },
    },
    customers: { getOrCreate: async () => ({ id: "org_123" }) },
  };
  return { wallet: state, autumn: fake };
});

vi.mock("cloudflare:workers", () => ({
  env: { KV: { get: async () => "1", put: async () => undefined } },
}));
vi.mock("@/server/billing/autumn", () => ({
  autumn,
  AUTUMN_TRACK_RETRY_OPTIONS: {},
}));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: async () => true,
}));
vi.mock("@/server/lib/posthog", () => ({ captureServerEvent: vi.fn() }));
vi.mock("@/server/email/onboarding-drip", () => ({
  sendCreditsExhaustedEvent: vi.fn(),
}));

import { TASK_HOLD_CREDITS } from "./subscription";
import { toolCreditBudget } from "./toolCreditBudget";
import { billResearchSpend, withResearchAdmission } from "./researchSpend";

const customer = {
  organizationId: "org_123",
  userId: "user_123",
  userEmail: "alice@example.com",
};

/** One research call whose provider work costs four credits. */
function research() {
  return withResearchAdmission(
    customer,
    "No credits left.",
    async (available) => {
      // Long enough for a call started alongside to ask for its own hold.
      await new Promise((resolve) => setTimeout(resolve, 5));
      await billResearchSpend(customer, [
        {
          provider: "openrouter",
          creditFeature: "agent",
          operation: "test",
          costUsd: 4 / 1280,
        },
      ]);
      return available;
    },
  );
}

beforeEach(() => {
  wallet.held.clear();
});

it("skips optional research below its minimum while allowing a requested turn", async () => {
  wallet.balance = { usage_credits: 10, topup_credits: 14 };
  const work = vi.fn(async () => "suggestion");
  await expect(
    withResearchAdmission(customer, "Low credits", work, 25),
  ).rejects.toMatchObject({
    code: "INSUFFICIENT_CREDITS",
  });
  expect(work).not.toHaveBeenCalled();
  await research();
  expect(wallet.balance.usage_credits).toBe(6);
});

it("reports the balance before each generation's own hold", async () => {
  wallet.balance = { usage_credits: 15, topup_credits: 10 };
  expect(await research()).toBe(25);
  expect(await research()).toBe(21);
});

it("runs two research calls at once when the balance covers both", async () => {
  wallet.balance = { usage_credits: 40, topup_credits: 60 };

  const calls = await Promise.allSettled([research(), research()]);

  expect(calls.map((call) => call.status)).toEqual(["fulfilled", "fulfilled"]);
  expect(wallet.balance).toEqual({ usage_credits: 32, topup_credits: 60 });
});

it("spends monthly credits before top-up credits", async () => {
  wallet.balance = { usage_credits: 26, topup_credits: 60 };

  await research();

  expect(wallet.balance).toEqual({ usage_credits: 22, topup_credits: 60 });
});

it("charges model-backed tools against the same turn budget as other lookups", async () => {
  wallet.balance = { usage_credits: 100, topup_credits: 0 };
  const budget = { remaining: TASK_HOLD_CREDITS };
  await toolCreditBudget.run(budget, async () => {
    await research();
    expect(budget.remaining).toBe(TASK_HOLD_CREDITS - 4);
    await expect(research()).rejects.toMatchObject({
      code: "SUBREQUEST_LIMIT",
    });
  });
  expect(wallet.balance.usage_credits).toBe(96);
});
