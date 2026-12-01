import type { ReactNode } from "react";
import { CheckIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import {
  monthlyCreditsFeature,
  type PlanOffer,
} from "@/client/features/billing/plan-offers";
import { Panel } from "@/client/components/optic";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/client/components/ui/tooltip";
import { SUPPORT_EMAIL } from "@/client/lib/support";

// Shared card for the full-page checkout screens (/subscribe). Callers
// pass the CTA and any extra notes as children.
export function PlanOfferCard({
  offer,
  description,
  priceUsd = offer.priceUsd,
  period = "month",
  features,
  highlighted = false,
  children,
}: {
  offer: PlanOffer;
  description?: string;
  priceUsd?: number;
  period?: "month" | "year";
  features: string[];
  highlighted?: boolean;
  children: ReactNode;
}) {
  return (
    <Panel
      as="div"
      className={cn("o-plan-card", highlighted && "o-plan-highlighted")}
    >
      <div>
        <h2 className="o-panel-title">{offer.name}</h2>
        {description ? <p className="o-plan-desc">{description}</p> : null}
        {/* The credits are what sets the plans apart, so they sit with
            the price instead of at the end of the list. */}
        <p className="o-plan-price">
          <b>${priceUsd.toLocaleString()}</b>
          <span>/{period}</span>
        </p>
        <p className="o-plan-credits">{monthlyCreditsFeature(offer)}</p>
      </div>

      <ul className="o-plan-features">
        {features.map((item) => (
          <li key={item}>
            <CheckIcon aria-hidden />
            {item}
          </li>
        ))}
      </ul>

      {children}
    </Panel>
  );
}

export function PlanGuarantee() {
  return (
    <p className="o-plan-foot text-center">
      <Tooltip>
        <TooltipTrigger className="cursor-help">
          30-day money-back guarantee
        </TooltipTrigger>
        <TooltipContent>
          Not for you yet? Email {SUPPORT_EMAIL} within 30 days of your charge
          and we'll refund your subscription.
        </TooltipContent>
      </Tooltip>
      . Cancel anytime. Powered by Stripe.
    </p>
  );
}
