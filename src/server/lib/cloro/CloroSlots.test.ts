import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, expect, it, vi } from "vitest";
import { CloroSlots } from "./CloroSlots";

vi.mock("cloudflare:workers", () => ({
  DurableObject: class {
    constructor(readonly ctx: DurableObjectState) {}
  },
}));

function createSlots() {
  const db = new DatabaseSync(":memory:");
  const sql = {
    exec(query: string, ...args: SQLInputValue[]) {
      const statement = db.prepare(query);
      if (statement.columns().length)
        return { one: () => statement.get(...args) };
      return { rowsWritten: statement.run(...args).changes };
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only SQLite is used by this object
  const ctx = { storage: { sql } } as unknown as DurableObjectState;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- no worker bindings
  return new CloroSlots(ctx, {} as Env);
}

afterEach(() => {
  vi.useRealTimers();
});

it("lets live calls use the remaining 15 slots during a burst of 32 topics", () => {
  const slots = createSlots();
  for (let i = 0; i < 32; i++)
    expect(slots.claim(`topic-${i}`, 20)).toBe(i < 3);
  for (let i = 0; i < 15; i++) expect(slots.claim(`live-${i}`)).toBe(true);
  expect(slots.claim("extra")).toBe(false);
  slots.release("topic-0");
  expect(slots.claim("topic-3", 20)).toBe(true);
  expect(slots.claim("extra")).toBe(false);
});

it("counts a repeated claim once and frees only its weight on repeated release", () => {
  const slots = createSlots();
  expect(slots.claim("topic", 20)).toBe(true);
  expect(slots.claim("others", 55)).toBe(true);
  expect(slots.claim("topic", 20)).toBe(true);
  expect(slots.claim("topic")).toBe(false);
  expect(slots.claim("extra")).toBe(false);
  slots.release("topic");
  expect(slots.claim("next", 20)).toBe(true);
  slots.release("topic");
  expect(slots.claim("extra")).toBe(false);
});

it("admits another topic as soon as enough individual checks finish", () => {
  const slots = createSlots();
  for (const id of ["a", "b", "c"]) expect(slots.claim(id, 20)).toBe(true);
  slots.release("a", 18);
  slots.finish("b", 0, false);
  slots.finish("b", 0, false);
  slots.finish("b", 4, false);
  expect(slots.claim("next", 20)).toBe(false);
  slots.finish("c", 19, false);
  expect(slots.claim("next", 20)).toBe(true);
  expect(slots.claim("extra")).toBe(false);
});

it("retains only disconnected calls for five minutes after a full pool releases a topic", () => {
  vi.useFakeTimers();
  const slots = createSlots();
  expect(slots.claim("others", 55)).toBe(true);
  expect(slots.claim("topic", 20)).toBe(true);
  slots.finish("topic", 1, true);
  slots.finish("topic", 1, true);
  slots.finish("topic", 6, true);
  slots.finish("topic", 1, false);
  slots.release("topic");
  expect(slots.claim("live", 18)).toBe(true);
  vi.advanceTimersByTime(5 * 60_000 - 1);
  expect(slots.claim("extra")).toBe(false);
  vi.advanceTimersByTime(1);
  expect(slots.claim("extra", 2)).toBe(true);
});

it("expires crashed leases while preserving renewed ones", () => {
  vi.useFakeTimers();
  const slots = createSlots();
  expect(slots.claim("crashed", 74)).toBe(true);
  expect(slots.claim("live")).toBe(true);
  vi.advanceTimersByTime(14 * 60_000);
  expect(slots.claim("live")).toBe(true);
  expect(slots.claim("extra")).toBe(false);
  vi.advanceTimersByTime(60_000);
  expect(slots.claim("new", 74)).toBe(true);
  expect(slots.claim("extra")).toBe(false);
});
