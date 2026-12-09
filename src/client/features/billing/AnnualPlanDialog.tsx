import { Btn, btnClass, GlassDialog } from "@/client/components/optic";
import { SUPPORT_EMAIL } from "@/client/lib/support";

// Checkout sells the yearly plans to organizations without a plan. A monthly
// subscriber who picks one on /subscribe is sent to support, who credit what
// is left of the month they paid for. Render it only while open.
export function AnnualPlanDialog({
  onClose,
  planName,
  annualPriceUsd,
}: {
  onClose: () => void;
  planName: string;
  annualPriceUsd: number;
}) {
  return (
    <GlassDialog
      title="Switching to yearly is set up by email for now"
      description={
        <>
          Email {SUPPORT_EMAIL} and we&rsquo;ll move you to the {planName} at $
          {annualPriceUsd.toLocaleString()}/year. We&rsquo;ll credit the rest of
          your month toward it.
        </>
      }
      onClose={onClose}
      actions={
        <>
          <Btn variant="quiet" onClick={onClose}>
            Close
          </Btn>
          <a
            className={btnClass("primary")}
            href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
              `Yearly ${planName}`,
            )}`}
          >
            Email us
          </a>
        </>
      }
    />
  );
}
