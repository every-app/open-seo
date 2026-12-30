import type { ReportBranding } from "@/types/schemas/reportBranding";

// Same light paper in the editor, in the sandbox and on a printout.
export function ReportMasthead({ brand }: { brand: ReportBranding }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        color: "#202020",
        borderTop: `4px solid ${brand.accent}`,
        paddingTop: 16,
        font: "600 16px/1.3 system-ui, sans-serif",
        overflowWrap: "anywhere",
        breakInside: "avoid",
        breakAfter: "avoid",
        printColorAdjust: "exact",
      }}
    >
      {brand.logo && (
        <img
          src={brand.logo}
          alt=""
          style={{ maxWidth: "38%", maxHeight: 48 }}
        />
      )}
      {brand.name}
    </div>
  );
}
