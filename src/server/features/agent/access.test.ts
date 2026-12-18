import { beforeEach, expect, it, vi } from "vitest";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import { agentEnabled, requireAgent } from "./access";

const flag = vi.hoisted(() =>
  vi.fn<(name: string, fallback: number) => Promise<number>>(),
);
vi.mock("cloudflare:workers", () => ({
  env: { FLAGS: { getNumberValue: flag } },
}));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(isHostedServerAuthMode).mockResolvedValue(true);
  flag.mockImplementation(async (_name, fallback) => fallback);
});

it("keeps hosted access off until configured and rechecks it on the next operation", async () => {
  await expect(requireAgent("org")).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  flag.mockResolvedValueOnce(100);
  expect(await agentEnabled("org")).toBe(true);
  flag.mockResolvedValueOnce(0);
  await expect(requireAgent("org")).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
});

// These workspace IDs land at 17%, 37% and 82% respectively.
async function sampleAccess() {
  return [
    await agentEnabled("8"),
    await agentEnabled("0"),
    await agentEnabled("2"),
  ];
}

it("keeps a stable cohort as the rollout expands", async () => {
  flag.mockResolvedValue(25);
  expect(await sampleAccess()).toEqual([true, false, false]);
  flag.mockResolvedValue(50);
  expect(await sampleAccess()).toEqual([true, true, false]);
});

it("leaves self-hosted access independent of Flagship", async () => {
  vi.mocked(isHostedServerAuthMode).mockResolvedValue(false);
  expect(await agentEnabled("org")).toBe(true);
  expect(flag).not.toHaveBeenCalled();
});
