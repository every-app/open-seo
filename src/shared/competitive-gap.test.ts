import { describe, expect, it } from "vitest";
import { classifyGap } from "./competitive-gap";

describe("classifyGap", () => {
  it("distingue ausência na amostra, posição fraca e oportunidade exclusiva", () => {
    expect(classifyGap(null, [3, null])).toBe("missing");
    expect(classifyGap(12, [3, 8])).toBe("weak");
    expect(classifyGap(3, [12])).toBe("strong");
    expect(classifyGap(4, [5])).toBe("shared");
    expect(classifyGap(2, [null])).toBe("unique");
    expect(classifyGap(null, [null])).toBe("no_data");
  });
});
