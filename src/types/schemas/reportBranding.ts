import { z } from "zod";

// The editor rasterizes to a small PNG. Reject URLs, SVG and unbounded images
// from direct callers too. These bytes are only ever used as an img source.
const logo = z
  .string()
  .max(200_000)
  .regex(/^data:image\/png;base64,[a-zA-Z0-9+/]+={0,2}$/)
  .refine((value) => {
    const encoded = value.slice("data:image/png;base64,".length);
    if (!encoded.startsWith("iVBORw0KGgoAAAANSUhEUg") || encoded.length % 4)
      return false;
    try {
      const bytes = Uint8Array.from(atob(encoded.slice(0, 32)), (c) =>
        c.charCodeAt(0),
      );
      const header = new DataView(bytes.buffer);
      const width = header.getUint32(16);
      const height = header.getUint32(20);
      return width > 0 && width <= 512 && height > 0 && height <= 256;
    } catch {
      return false;
    }
  });

export const reportBrandingSchema = z.object({
  name: z.string().trim().min(1).max(80),
  accent: z.string().regex(/^#[\da-fA-F]{6}$/),
  logo: logo.nullable(),
  whiteLabel: z.boolean(),
});
export type ReportBranding = z.infer<typeof reportBrandingSchema>;
