import { describe, expect, it, vi } from "vitest";
import {
  contextError,
  WEB_RESEARCH_ERROR,
} from "@/server/lib/context/metered-call";

vi.mock("cloudflare:workers", () => ({ env: {}, waitUntil: vi.fn() }));

describe("contextError", () => {
  it.each([
    [
      "a list of field issues",
      400,
      {
        error_code: "INPUT_VALIDATION_ERROR",
        message: [
          {
            code: "custom",
            message: "Invalid or unsupported urlRegex (must be RE2-safe)",
            path: ["urlRegex"],
          },
        ],
      },
      "The request was rejected: urlRegex: Invalid or unsupported urlRegex (must be RE2-safe)",
    ],
    [
      "a sentence",
      400,
      {
        error_code: "INPUT_VALIDATION_ERROR",
        message: "Blocked URL: the page requested a private host",
      },
      "The request was rejected: Blocked URL: the page requested a private host",
    ],
    [
      "an image-only PDF",
      200,
      { success: false, error_code: "PDF_IMAGES_ONLY" },
      WEB_RESEARCH_ERROR.pdfImagesOnly,
    ],
    [
      "an unreadable file type",
      200,
      { success: false, error_code: "UNSUPPORTED_CONTENT" },
      WEB_RESEARCH_ERROR.unsupportedContent,
    ],
  ])("tells the caller what to fix for %s", (_case, status, json, message) => {
    expect(
      contextError({ status, json }, "/web/scrape", "Not found."),
    ).toMatchObject({ code: "VALIDATION_ERROR", message });
  });
});
