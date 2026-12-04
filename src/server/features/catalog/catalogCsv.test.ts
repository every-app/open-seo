import { describe, expect, it } from "vitest";
import { parseCatalog } from "./catalogCsv";

const header =
  "product_id,url,title,category,price,currency,availability,updated_at";
const date = "2026-12-01T12:00:00Z";

describe("parseCatalog", () => {
  it("preserva linhas válidas e relata rejeições", () => {
    const result = parseCatalog(
      [
        header,
        `a,https://jaleca.com.br/a,Jaleco A,Jalecos,199.90,BRL,in_stock,${date}`,
        `b,https://outro.com.br/b,Jaleco B,Jalecos,100,BRL,in_stock,${date}`,
        `a,https://jaleca.com.br/a2,Jaleco A2,Jalecos,200,BRL,in_stock,${date}`,
      ].join("\n"),
      "jaleca.com.br",
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.priceCents).toBe(19990);
    expect(result.rejectedRows).toBe(2);
    expect(result.errors.map((error) => error.reason)).toEqual([
      "URL fora do domínio do projeto",
      "product_id duplicado",
    ]);
  });

  it("bloqueia CSV malformado", () => {
    expect(() =>
      parseCatalog(
        [
          header,
          `a,https://jaleca.com.br/a,"Jaleco A,Jalecos,199,BRL,in_stock,${date}`,
        ].join("\n"),
        "jaleca.com.br",
      ),
    ).toThrow();
  });
});
