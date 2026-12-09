import Papa from "papaparse";
import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import { safeHostname } from "@/shared/safe-url";
import type { CatalogItemInput } from "./repositories/CatalogRepository";

const MAX_CSV_BYTES = 2_000_000;
const MAX_ROWS = 1_000;

const rowSchema = z.object({
  product_id: z.string().trim().min(1),
  group_id: z.string().trim().optional(),
  url: z.url(),
  title: z.string().trim().min(1),
  category: z.string().trim().min(1),
  price: z
    .string()
    .trim()
    .regex(/^\d+(?:[.,]\d{1,2})?$/),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/),
  availability: z.enum(["in_stock", "out_of_stock", "preorder"]),
  size: z.string().trim().optional(),
  color: z.string().trim().optional(),
  updated_at: z.iso.datetime({ offset: true }),
});

export function parseCatalog(csv: string, domain: string) {
  if (new TextEncoder().encode(csv).length > MAX_CSV_BYTES)
    throw new AppError("VALIDATION_ERROR", "O CSV deve ter até 2 MB.");
  const parsed = Papa.parse<Record<string, string>>(csv, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (header) => header.trim().toLowerCase(),
  });
  if (parsed.data.length > MAX_ROWS)
    throw new AppError(
      "VALIDATION_ERROR",
      "O CSV deve ter até 1.000 produtos por importação.",
    );
  if (parsed.errors.length)
    throw new AppError("VALIDATION_ERROR", "Não foi possível ler o CSV.");

  const expectedHost = domain.replace(/^www\./, "").toLowerCase();
  const seen = new Set<string>();
  const items: CatalogItemInput[] = [];
  const errors: Array<{ line: number; reason: string }> = [];
  parsed.data.forEach((raw, index) => {
    const result = rowSchema.safeParse(raw);
    const line = index + 2;
    if (!result.success) {
      errors.push({ line, reason: "Campos obrigatórios inválidos" });
      return;
    }
    const row = result.data;
    if (safeHostname(row.url) !== expectedHost) {
      errors.push({ line, reason: "URL fora do domínio do projeto" });
      return;
    }
    if (seen.has(row.product_id)) {
      errors.push({ line, reason: "product_id duplicado" });
      return;
    }
    seen.add(row.product_id);
    items.push({
      productId: row.product_id,
      groupId: row.group_id || null,
      url: row.url,
      title: row.title,
      category: row.category,
      priceCents: Math.round(Number(row.price.replace(",", ".")) * 100),
      currency: row.currency,
      availability: row.availability,
      size: row.size || null,
      color: row.color || null,
      sourceUpdatedAt: row.updated_at,
    });
  });
  if (!items.length)
    throw new AppError(
      "VALIDATION_ERROR",
      "Nenhum produto válido foi encontrado no CSV.",
    );
  return { items, errors: errors.slice(0, 20), rejectedRows: errors.length };
}
