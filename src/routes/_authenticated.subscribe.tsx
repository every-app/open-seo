import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CaretLeftIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { StatusScreen } from "@/client/components/StatusScreen";
import { Wordmark } from "@/client/components/Wordmark";
import {
  billingAccountQueryOptions,
  prefetchBillingAccount,
} from "@/client/features/billing/billingAccountQuery";
import {
  openUpgradeCheckout,
  prefetchUpgradeCheckout,
} from "@/client/features/billing/checkout";
import { AnnualPlanDialog } from "@/client/features/billing/AnnualPlanDialog";
import { PlanChangeAction } from "@/client/features/billing/PlanChange";
import { UpgradePlanDialog } from "@/client/features/billing/UpgradePlanDialog";
import { PlanPageAccountMenu } from "@/client/features/billing/PlanPageAccountMenu";
import { PlanOfferCard } from "@/client/features/billing/PlanOfferCard";
import {
  TIERS,
  isTier,
  type Tier,
} from "@/client/features/billing/subscribe-tiers";
import { captureClientEvent } from "@/client/lib/posthog";
import { useSession } from "@/lib/auth-client";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { getSubscribeRouteState } from "@/client/features/billing/route-state";
import { normalizeAuthRedirect } from "@/lib/auth-redirect";
import { useCanManageBilling } from "@/client/features/team/organizationQueries";
import { SUPPORT_EMAIL } from "@/client/lib/support";
import { Btn, Seg } from "@/client/components/optic";
import { LoadError } from "@/client/features/settings/optic/layout";
import { pageHead } from "@/client/lib/pageHead";
import { isMonthlyPlan } from "@/shared/billing";

// How long the post-checkout "finalizing" screen polls Autumn before giving
// up and letting the user through anyway, and how often it polls.
const FINALIZING_TIMEOUT_MS = 30_000;
const FINALIZING_POLL_MS = 1000;

export const Route = createFileRoute("/_authenticated/subscribe")({
  head: () => pageHead("Choose a plan"),
  // The loader fills the module-scoped query client, so keep it out of server
  // requests: one worker isolate must not cache another account's billing.
  ssr: false,
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    upgrade?: true;
    redirect?: string;
    checkout?: "success";
    plan?: Tier;
    billing?: "yearly";
  } => ({
    upgrade:
      search.upgrade === true || search.upgrade === "true" ? true : undefined,
    redirect:
      typeof search.redirect === "string"
        ? normalizeAuthRedirect(search.redirect)
        : undefined,
    checkout: search.checkout === "success" ? "success" : undefined,
    plan: isTier(search.plan) ? search.plan : undefined,
    billing: search.billing === "yearly" ? "yearly" : undefined,
  }),
  loaderDeps: ({ search: { upgrade, checkout, plan, billing } }) => ({
    upgrade,
    checkout,
    plan,
    billing,
  }),
  // Start the billing read alongside the session check, not after it. Upgrade
  // links outside Billing land here with ?upgrade=true, and hovering one
  // preloads this route, so the checkout link starts before the click.
  loader: ({ deps }) => {
    prefetchBillingAccount();
    if (deps.upgrade && deps.checkout !== "success") {
      prefetchUpgradeCheckout(
        checkoutPlanId(deps.plan ?? "base", deps.billing === "yearly"),
      );
    }
  },
  component: SubscribePage,
});

function checkoutPlanId(tier: Tier, yearly: boolean) {
  return yearly ? TIERS[tier].annual.planId : TIERS[tier].offer.planId;
}

/**
 * The first name to greet with. Email sign-ups store the address's local part
 * as the name, which reads as a username in a greeting, so greet by name only
 * when one was given.
 */
function greetingName(user?: { name?: string | null; email?: string | null }) {
  const name = user?.name?.trim() ?? "";
  if (!name || name === user?.email?.split("@")[0]) return "";
  return name.split(" ")[0];
}

function SubscribePage() {
  const navigate = useNavigate();
  const {
    upgrade: isUpgradeFlow,
    redirect,
    checkout,
    plan: requestedPlan,
    billing,
  } = Route.useSearch();
  const { data: session } = useSession();
  // The plan whose checkout is opening, so only its button spins.
  const [attachingPlan, setAttachingPlan] = useState<Tier | null>(null);
  // The pricing page's Yearly switch carries over with ?billing=yearly.
  const [yearly, setYearly] = useState(billing === "yearly");
  // The plan whose yearly-switch dialog is open, for a subscriber who picks
  // a yearly plan, and the plan whose upgrade dialog is open.
  const [annualPlan, setAnnualPlan] = useState<Tier | null>(null);
  const [upgradeTier, setUpgradeTier] = useState<Tier | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [finalizingTimedOut, setFinalizingTimedOut] = useState(false);
  const checkoutCompleted = checkout === "success";

  const accountQuery = useQuery({
    ...billingAccountQueryOptions(),
    // Autumn can lag Stripe by a few seconds after checkout; poll until the
    // subscription shows up so the just-paid user isn't shown the paywall
    // again. An interval never cancels a read in flight, unlike refetch().
    refetchInterval: (query) =>
      checkoutCompleted &&
      !finalizingTimedOut &&
      query.state.data?.planStatus !== "paid"
        ? FINALIZING_POLL_MS
        : false,
  });
  const account = accountQuery.data;
  const paidPlanId = account?.paidPlanId ?? null;
  const paidPlanName = account?.paidPlanName ?? null;

  // Checkout is owner-only; other members hitting the paywall are pointed at
  // their organization owner instead of a Subscribe button that would 403.
  const canManageBilling = useCanManageBilling();

  const subscribeRouteState = getSubscribeRouteState({
    isCustomerLoading: accountQuery.isPending,
    isCustomerError: accountQuery.isError,
    hasCustomerData: account !== undefined,
    hasManagedAccess: account?.hasManagedAccess ?? false,
    planStatus: account?.planStatus ?? "free",
    isUpgradeFlow: isUpgradeFlow === true,
    isPlanChange:
      isMonthlyPlan(paidPlanId) &&
      (isUpgradeFlow === true || requestedPlan !== undefined),
    checkoutCompleted,
    finalizingTimedOut,
  });
  const isChangingPlan = subscribeRouteState === "changePlan";
  const highlightedPlan = requestedPlan ?? (isChangingPlan ? null : "base");

  // Armed once on landing with checkout=success (not on the finalizing state,
  // which a refetch with no cached data can leave for "loading" and re-enter)
  // so the deadline is a hard bound from arrival.
  useEffect(() => {
    if (!checkoutCompleted || finalizingTimedOut) return;
    const timeout = setTimeout(
      () => setFinalizingTimedOut(true),
      FINALIZING_TIMEOUT_MS,
    );
    return () => clearTimeout(timeout);
  }, [checkoutCompleted, finalizingTimedOut]);

  useEffect(() => {
    if (subscribeRouteState === "redirectToApp") {
      if (checkoutCompleted) {
        captureClientEvent("billing:checkout_success");
      } else if (requestedPlan && paidPlanId) {
        // A paying customer whose plan changes through support (yearly, or
        // granted by hand) followed a pricing-page plan link; say so
        // instead of a silent redirect.
        const wanted = TIERS[requestedPlan].offer;
        toast.info(
          paidPlanId === wanted.planId
            ? `You're already on the ${wanted.name}`
            : `You're on the ${paidPlanName}`,
          {
            id: "subscribe-plan-switch",
            description:
              paidPlanId === wanted.planId
                ? undefined
                : `To switch to the ${wanted.name}, email ${SUPPORT_EMAIL}.`,
            duration: 10_000,
          },
        );
      }
      void navigate({ href: redirect ?? "/", replace: true });
    }
  }, [
    checkoutCompleted,
    navigate,
    paidPlanId,
    paidPlanName,
    redirect,
    requestedPlan,
    subscribeRouteState,
  ]);

  useEffect(() => {
    if (subscribeRouteState === "showPaywall" && !isUpgradeFlow) {
      captureClientEvent("billing:paywall_viewed");
    }
  }, [isUpgradeFlow, subscribeRouteState]);

  if (
    subscribeRouteState === "loading" ||
    subscribeRouteState === "redirectToApp"
  ) {
    return <StatusScreen pending />;
  }

  if (subscribeRouteState === "finalizing") {
    return (
      <StatusScreen
        logo
        size="sm"
        title="Finalizing your subscription…"
        pending
        description="This usually takes a few seconds."
        footer={
          <>
            Taking longer?{" "}
            <a
              className="underline underline-offset-2 hover:text-foreground"
              href={`mailto:${SUPPORT_EMAIL}`}
            >
              Email {SUPPORT_EMAIL}
            </a>
            .
          </>
        }
      />
    );
  }

  if (subscribeRouteState === "error") {
    return (
      <StatusScreen logo title="Billing unavailable" size="sm">
        <LoadError
          fallback="We couldn't verify your billing status right now. Please try again."
          onRetry={() => void accountQuery.refetch()}
          retrying={accountQuery.isFetching}
        />
      </StatusScreen>
    );
  }

  async function handleSubscribe(tier: Tier) {
    setError(null);
    setAttachingPlan(tier);

    try {
      await openUpgradeCheckout(checkoutPlanId(tier, yearly));
    } catch (err) {
      setError(
        getStandardErrorMessage(
          err,
          "We couldn't start the checkout. Please try again.",
        ),
      );
      setAttachingPlan(null);
    }
  }

  function openAnnualDialog(tier: Tier) {
    setAnnualPlan(tier);
    captureClientEvent("billing:annual_plan_interest", {
      planId: TIERS[tier].offer.planId,
    });
  }

  const firstName = greetingName(session?.user);

  return (
    // The top padding clears the pinned Back to app and account buttons.
    <div className="w-full max-w-5xl space-y-8 pt-12 pb-4">
      {/* Pinned like the account menu across from it, at the same height. */}
      {isUpgradeFlow ? (
        <div className="o-plan-back">
          <Btn
            variant="quiet"
            icon={<CaretLeftIcon aria-hidden />}
            onClick={() => void navigate({ to: "/", replace: true })}
          >
            Back to app
          </Btn>
        </div>
      ) : null}
      <PlanPageAccountMenu email={session?.user?.email} />

      <div className="flex flex-col items-center gap-6">
        <div className="o-plan-head">
          <Wordmark className="o-auth-logo" />
          <h1>
            {isChangingPlan
              ? "Change your plan"
              : isUpgradeFlow
                ? "Upgrade your plan"
                : firstName
                  ? `Welcome to OpenSEO, ${firstName}!`
                  : "Welcome to OpenSEO!"}
          </h1>
          <p>
            SEO on your terms. All your SEO tools in one place at a fair price.
          </p>
        </div>

        <Seg
          label="Billing period"
          value={yearly ? "yearly" : "monthly"}
          onChange={(period) => setYearly(period === "yearly")}
          options={[
            { value: "monthly", label: "Monthly" },
            {
              value: "yearly",
              label: (
                <span className="o-plan-period">
                  Yearly
                  <span className="o-ws-tag o-ws-tag-accent">
                    2 months free
                  </span>
                </span>
              ),
            },
          ]}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {Object.keys(TIERS)
          .filter(isTier)
          .map((tier) => {
            const { offer, annual, description, features } = TIERS[tier];
            return (
              <PlanOfferCard
                key={tier}
                offer={offer}
                description={description}
                priceUsd={yearly ? annual.priceUsd : offer.priceUsd}
                period={yearly ? "year" : "month"}
                features={features}
                highlighted={tier === highlightedPlan}
              >
                {!canManageBilling ? null : isChangingPlan ? (
                  <PlanChangeAction
                    offer={offer}
                    currentPlanId={paidPlanId}
                    highlighted={tier === highlightedPlan}
                    yearly={yearly}
                    onUpgrade={() => setUpgradeTier(tier)}
                    onSwitchToYearly={() => openAnnualDialog(tier)}
                  />
                ) : (
                  <Btn
                    size="lg"
                    className="w-full"
                    variant={tier === highlightedPlan ? "primary" : "secondary"}
                    pending={attachingPlan === tier}
                    // One checkout at a time: a second one would replace the first.
                    disabled={attachingPlan !== null}
                    onClick={() => void handleSubscribe(tier)}
                  >
                    {attachingPlan === tier ? "Redirecting..." : "Subscribe"}
                  </Btn>
                )}
              </PlanOfferCard>
            );
          })}
      </div>

      {error || !canManageBilling ? (
        <div className="mx-auto max-w-md space-y-2 text-center">
          {error ? (
            <p role="alert" className="o-auth-error">
              {error}
            </p>
          ) : null}
          {canManageBilling ? null : (
            <p className="o-auth-text">
              {isChangingPlan
                ? "Only the organization owner can change the plan. Ask them if you need a bigger one."
                : "Only the organization owner can subscribe. Ask them to upgrade this organization."}
            </p>
          )}
        </div>
      ) : null}

      <p className="o-plan-foot flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
        <a
          href="https://openseo.so/pricing"
          target="_blank"
          rel="noreferrer"
          onClick={() => captureClientEvent("billing:pricing_estimator_click")}
        >
          How far do usage credits go? <span aria-hidden="true">&#8599;</span>
        </a>
        <span aria-hidden="true">&middot;</span>
        <span>30-day money-back guarantee</span>
        <span aria-hidden="true">&middot;</span>
        <span>Cancel anytime</span>
        <span aria-hidden="true">&middot;</span>
        <span>
          Questions? <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
        </span>
      </p>

      {annualPlan ? (
        <AnnualPlanDialog
          onClose={() => setAnnualPlan(null)}
          planName={TIERS[annualPlan].offer.name}
          annualPriceUsd={TIERS[annualPlan].annual.priceUsd}
        />
      ) : null}

      {isChangingPlan && upgradeTier ? (
        <UpgradePlanDialog
          onClose={() => setUpgradeTier(null)}
          offer={TIERS[upgradeTier].offer}
        />
      ) : null}
    </div>
  );
}
