import { RE2JS, RE2JSSyntaxException } from "re2js";
import { z } from "zod";

export const BRAND_PATTERN_LIMIT = 10;
export const BRAND_PATTERN_LENGTH = 200;
export const BRAND_PATTERN_EXAMPLE = String.raw`(?<!North\s+)\bAcme\b`;

export function compileBrandPattern(pattern: string) {
  return RE2JS.compile(pattern, RE2JS.CASE_INSENSITIVE | RE2JS.LOOKBEHINDS);
}

export const brandPatternSchema = z
  .string()
  .trim()
  .min(1, "Enter a pattern.")
  .max(BRAND_PATTERN_LENGTH)
  .refine(
    (pattern) => !/[\0\r\n]/.test(pattern),
    "Enter one pattern per field.",
  )
  .superRefine((pattern, ctx) => {
    if (!pattern || pattern.length > BRAND_PATTERN_LENGTH) return;
    try {
      const regex = compileBrandPattern(pattern);
      if (regex.programSize() > 512)
        ctx.addIssue({ code: "custom", message: "Simplify this pattern." });
      else if (regex.test(""))
        ctx.addIssue({
          code: "custom",
          message: "This pattern matches empty text.",
        });
    } catch (error) {
      ctx.addIssue({
        code: "custom",
        message:
          error instanceof RE2JSSyntaxException
            ? `Invalid pattern (${error.error}).`
            : "Enter a valid RE2 pattern.",
      });
    }
  });
