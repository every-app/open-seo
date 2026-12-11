import { describe, expect, it } from "vitest";
import { classifySource } from "./searchSources";

describe("classifySource", () => {
  it.each([
    ["www.google.com", "search"],
    ["google.co.uk", "search"],
    ["Google", "search"],
    ["Yahoo!", "search"],
    ["search.brave.com", "search"],
    ["duckduckgo.com", "search"],
    ["chatgpt.com", "ai"],
    ["Perplexity", "ai"],
    ["gemini.google.com", "ai"],
    ["copilot.microsoft.com", "ai"],
    ["mail.google.com", null],
    ["facebook.com", null],
    ["Direct / None", null],
  ])("%s -> %s", (name, kind) => {
    expect(classifySource(name)).toBe(kind);
  });
});
