import { describe, expect, it } from "vitest";
import { mcpResponse, MCP_TEXT_CHAR_BUDGET } from "./formatters";
import { formatMcpTable } from "./table";

describe("mcpResponse", () => {
  it("caps a single oversized row including the notice and preserves its data", () => {
    const rows = [{ value: "x".repeat(MCP_TEXT_CHAR_BUDGET * 2) }];
    const result = mcpResponse({
      text: formatMcpTable(rows, [
        { header: "value", value: (row) => row.value },
      ]),
      structuredContent: { rows },
    });
    const text = result.content[0];
    expect(text.type).toBe("text");
    if (text.type !== "text") throw new Error("Expected text");
    expect(text.text).toHaveLength(MCP_TEXT_CHAR_BUDGET);
    expect(text.text).toContain("Text truncated");
    expect(text.text).toContain("structuredContent payload is unchanged");
    expect(result.structuredContent.rows).toBe(rows);
  });

  it("drops undefined meta keys and omits _meta when nothing is left", () => {
    const result = mcpResponse({
      text: "hi",
      structuredContent: {},
      meta: {
        url: "https://app.openseo.so",
        creditsCharged: 0,
        projectId: undefined,
      },
    });
    expect(result._meta).toEqual({
      url: "https://app.openseo.so",
      creditsCharged: 0,
    });

    const allUndefined = mcpResponse({
      text: "hi",
      structuredContent: {},
      meta: { projectId: undefined },
    });
    expect(allUndefined._meta).toBeUndefined();
    expect(allUndefined.structuredContent).toEqual({});
  });

  it("mirrors metadata into structuredContent for clients that hide _meta", () => {
    const meta = { url: "https://app.openseo.so/p/1", creditsRemaining: 100 };

    const withPayload = mcpResponse({
      text: "hi",
      meta,
      structuredContent: { foo: "bar" },
    });
    expect(withPayload.structuredContent).toEqual({ foo: "bar", meta });
    expect(withPayload._meta).toEqual(meta);
  });
});
