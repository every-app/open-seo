import { expect, it } from "vitest";
import { getReportFormatTool } from "./get-report-format";
import { textContent } from "./tool-test-support";

it("shows how to serialize rank grid labels in both report format responses", () => {
  const result = getReportFormatTool.handler();
  for (const format of [textContent(result), result.structuredContent.format]) {
    expect(format).toContain("A \\u003c B");
  }
});
