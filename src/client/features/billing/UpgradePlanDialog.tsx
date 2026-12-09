import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Btn, GlassDialog } from "@/client/components/optic";
import { UpdateCardButton } from "@/client/features/billing/AutoReloadNotice";
import type { PlanOffer } from "@/client/features/billing/plan-offers";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";
import { queryClient } from "@/client/tanstack-db";
import { previewPlanUpgrade, upgradePlan } from "@/serverFunctions/billing";
import { BILLING_ROUTE } from "@/shared/billing";

const usd = (amount: number) => `$${amount.toFixed(2)}`;

function upgradeErrorMessage(error: unknown, fallback: string) {
  // A charge that got no answer may still land, so ask for a look before
  // another try. The standard message for the code is about auto-reload.
  if (getErrorCode(error) === "PAYMENT_ACTION_REQUIRED") {
    return "Your bank needs more time or a confirmation for this charge. Check your plan on the Billing page in a minute before trying again.";
  }
  return getStandardErrorMessage(error, fallback);
}

/**
 * Confirms an upgrade with what it charges today, the credits the
 * organization will have and when the plan renews. The plan starts over
 * today, and credits left from the current plan carry over until then.
 * Render it only while open.
 */
export function UpgradePlanDialog({
  onClose,
  offer,
}: {
  onClose: () => void;
  offer: PlanOffer;
}) {
  const navigate = useNavigate();
  const previewQuery = useQuery({
    queryKey: ["billing", "upgrade-preview", offer.planId],
    queryFn: () => previewPlanUpgrade({ data: { planId: offer.planId } }),
    // The charge depends on today's balance and plan.
    staleTime: 0,
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: () => upgradePlan({ data: { planId: offer.planId } }),
    // Errors show in the dialog, with the portal when the card is the problem.
    meta: { errorToast: false },
    onSuccess: async ({ paymentUrl }) => {
      if (paymentUrl) {
        window.location.assign(paymentUrl);
        return;
      }
      // Billing opens on the new plan, so its reads finish first. The
      // preview was for the plan just bought and would now be refused.
      await queryClient.invalidateQueries({
        queryKey: ["billing"],
        predicate: (query) => query.queryKey[1] !== "upgrade-preview",
      });
      toast.success(`You're on the ${offer.name}`);
      void navigate({ to: BILLING_ROUTE });
    },
  });
  // Stays pending through the redirect after a success.
  const upgrading = mutation.isPending || mutation.isSuccess;
  const preview = previewQuery.data;
  const error = mutation.error ?? previewQuery.error;

  return (
    <GlassDialog
      title={`Upgrade to the ${offer.name}`}
      description="Your plan starts over today. Credits you haven’t used carry over until it renews."
      busy={upgrading}
      onClose={onClose}
      actions={
        <>
          <Btn variant="quiet" disabled={upgrading} onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            variant="primary"
            pending={upgrading}
            disabled={!preview}
            onClick={() => mutation.mutate()}
          >
            {preview ? `Pay ${usd(preview.chargeUsd)} and upgrade` : "Upgrade"}
          </Btn>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {preview ? (
          // What they pay, then, set apart below, the credits they get: both
          // are dollar amounts, so they must not read as one list.
          <dl className="o-plan-charge">
            <div>
              <dt>Due today</dt>
              <dd>
                <b>{usd(preview.chargeUsd)}</b>
              </dd>
            </div>
            <div>
              <dt>Then</dt>
              <dd>{usd(preview.renewalUsd)}/month</dd>
            </div>
            <div className="o-plan-charge-credits">
              <dt>
                Usage credits until {renewalDate(preview.renewsAt)}
                {preview.carriedUsd > 0 ? (
                  <small>
                    {usd(offer.monthlyCreditsUsd)} plan +{" "}
                    {usd(preview.carriedUsd)} unused
                  </small>
                ) : null}
              </dt>
              <dd>
                <b>{usd(offer.monthlyCreditsUsd + preview.carriedUsd)}</b>
              </dd>
            </div>
          </dl>
        ) : previewQuery.isPending ? (
          <div aria-busy className="flex flex-col gap-3">
            <span className="o-ghost" style={{ width: "100%" }} />
            <span className="o-ghost" style={{ width: "100%" }} />
            <span className="o-ghost" style={{ width: "66%" }} />
          </div>
        ) : null}

        {error ? (
          <div className="flex flex-col gap-2">
            <p role="alert" className="o-auth-error">
              {upgradeErrorMessage(
                error,
                mutation.error
                  ? "We couldn't upgrade your plan. Please try again."
                  : "We couldn't work out the price of this upgrade. Please try again.",
              )}
            </p>
            {getErrorCode(error) === "PAYMENT_METHOD_REQUIRED" ? (
              <UpdateCardButton />
            ) : null}
          </div>
        ) : null}
      </div>
    </GlassDialog>
  );
}

// e.g. "Dec 21", like the refill date on the Billing page.
function renewalDate(at: number) {
  return new Date(at).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}
