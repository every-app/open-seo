import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import { useQuery } from "@tanstack/react-query";
import {
  organizationContextQueryOptions,
  useCanManageBilling,
} from "@/client/features/team/organizationQueries";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { captureClientError, captureClientEvent } from "@/client/lib/posthog";
import {
  billingAccountQueryOptions,
  prefetchBillingAccount,
} from "@/client/features/billing/billingAccountQuery";
import { createBillingPortalSession } from "@/serverFunctions/billing";
import { BILLING_ROUTE } from "@/shared/billing";
import { CheckCircleIcon } from "@phosphor-icons/react";
import {
  Btn,
  btnClass,
  Panel,
  SectionMessage,
  Spinner,
} from "@/client/components/optic";
import {
  GhostRows,
  LoadError,
  Note,
  Row,
  Section,
  WorkspacePage,
} from "@/client/features/settings/optic/layout";
import { pageHead } from "@/client/lib/pageHead";

const SUPPORT_EMAIL = "support@openseo.so";

// How long the post-portal "checking" screen polls Autumn before telling the
// user the retry is still pending, and how often it polls.
const CHECKING_TIMEOUT_MS = 30_000;
const CHECKING_POLL_MS = 1000;

// Linked from the payment-failed email. Deliberately narrower than /billing:
// one problem, one fix. The Stripe portal both saves the new card as the
// default and lets the customer pay the open invoice, so it is the only action.
export const Route = createFileRoute("/_app/billing_/fix-payment")({
  head: () => pageHead("Billing"),
  // The loader fills the module-scoped query client, so keep it out of server
  // requests: one worker isolate must not cache another account's billing.
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { returned?: true } => ({
    returned:
      search.returned === true || search.returned === "true" ? true : undefined,
  }),
  beforeLoad: () => {
    if (!isHostedClientAuthMode()) {
      throw notFound();
    }
  },
  // Most visits are full loads from the payment-failed email: start the
  // billing read alongside the session check, not after it.
  loader: () => prefetchBillingAccount(),
  component: FixPaymentPage,
});

function FixPaymentPage() {
  const { returned } = Route.useSearch();
  const [isOpeningPortal, setIsOpeningPortal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkingTimedOut, setCheckingTimedOut] = useState(false);
  const viewCaptured = useRef(false);

  const accountQuery = useQuery({
    ...billingAccountQueryOptions(),
    // Stripe retries the invoice with the new card and Autumn relays the
    // result a few seconds later; poll until the subscription is no longer
    // past due. An interval never cancels a read in flight, unlike refetch().
    refetchInterval: (query) =>
      returned && !checkingTimedOut && query.state.data?.isPastDue
        ? CHECKING_POLL_MS
        : false,
  });
  const account = accountQuery.data;

  const canManageBilling = useCanManageBilling();
  // The hook above reports true while the role loads (a UI choice); the
  // telemetry waits for the real role.
  const roleResolved =
    useQuery(organizationContextQueryOptions()).data !== undefined;

  const isLoaded = account !== undefined;
  const isPastDue = account?.isPastDue ?? false;
  const isChecking = Boolean(returned) && isPastDue && !checkingTimedOut;

  useEffect(() => {
    if (!isChecking) return;
    const timeout = setTimeout(() => {
      setCheckingTimedOut(true);
      // The user did the right thing and we could not confirm it worked.
      // Rare enough that every occurrence is worth a look.
      captureClientError(
        new Error("Subscription still past due after billing portal return"),
        { context: "fix_payment_check_timeout" },
      );
    }, CHECKING_TIMEOUT_MS);
    return () => clearTimeout(timeout);
  }, [isChecking]);

  // Funnel: viewed -> portal_opened -> returned -> payment_fixed. Each fires
  // once per page load; `returned` is a full navigation back from Stripe.
  useEffect(() => {
    if (!isLoaded || !roleResolved || viewCaptured.current) return;
    viewCaptured.current = true;
    captureClientEvent(
      returned ? "billing:fix_payment_returned" : "billing:fix_payment_viewed",
      { past_due: isPastDue, can_manage_billing: canManageBilling },
    );
  }, [isLoaded, roleResolved, returned, isPastDue, canManageBilling]);

  useEffect(() => {
    if (returned && isLoaded && !isPastDue) {
      captureClientEvent("billing:payment_fixed");
    }
  }, [returned, isLoaded, isPastDue]);

  async function openPortal() {
    setError(null);
    setIsOpeningPortal(true);
    captureClientEvent("billing:fix_payment_portal_opened");
    try {
      window.location.assign(
        await createBillingPortalSession({
          data: { returnTo: "/billing/fix-payment?returned=true" },
        }),
      );
    } catch (err) {
      captureClientError(err, { context: "fix_payment_open_portal" });
      setError(
        getStandardErrorMessage(
          err,
          "We couldn't open the billing portal. Please try again.",
        ),
      );
      setIsOpeningPortal(false);
    }
  }

  if (accountQuery.isPending) {
    return (
      <Page title="Fix your payment">
        <Section title="Payment">
          <GhostRows rows={1} label="Loading your billing details" />
        </Section>
      </Page>
    );
  }

  // A failed refetch keeps the loaded page; only a failed first read stops.
  if (!isLoaded) {
    return (
      <Page title="Billing unavailable">
        <LoadError
          error={accountQuery.error}
          fallback="We couldn't load your billing details right now. Please try again."
          onRetry={() => void accountQuery.refetch()}
          retrying={accountQuery.isFetching}
        />
      </Page>
    );
  }

  if (isChecking) {
    return (
      <Page
        title="Checking your payment…"
        description="Stripe is retrying the charge with your updated card. This usually takes a few seconds."
      >
        <div className="o-ws-checking">
          <Spinner label="Waiting for Stripe" />
        </div>
      </Page>
    );
  }

  // The page keeps its name; the outcome is the message in its panel.
  if (!isPastDue) {
    return (
      <Page title="Fix your payment">
        <Panel>
          <SectionMessage
            size="page"
            tone="ok"
            icon={CheckCircleIcon}
            title={returned ? "You're all set" : "Your billing is up to date"}
            actions={
              <Link to={BILLING_ROUTE} className={btnClass("secondary")}>
                Back to billing
              </Link>
            }
          >
            {returned
              ? "The payment went through and your subscription is active again."
              : "There's nothing outstanding on your account."}
          </SectionMessage>
        </Panel>
      </Page>
    );
  }

  if (!canManageBilling) {
    return (
      <Page
        title="Fix your payment"
        description="A payment for this organization didn’t go through. Only the organization owner can update the card, so please ask them to visit this page."
      />
    );
  }

  return (
    <Page
      title={returned ? "Still showing as unpaid" : "Fix your payment"}
      description={
        returned
          ? "Your subscription is still marked past due. Stripe can take a few minutes to retry the charge. If you added a new card but the invoice is still listed as open in the portal, you can pay it there directly."
          : "Your last payment didn't go through. This usually means the card expired or the bank declined the charge. Nothing has been turned off yet."
      }
    >
      <Section title="Payment method">
        <Row
          label="Card on file"
          description="Add a working card in the billing portal. It becomes your default for future renewals, and the open invoice can be paid on the same screen."
        >
          <Btn
            variant="primary"
            pending={isOpeningPortal}
            onClick={() => void openPortal()}
          >
            {isOpeningPortal ? "Opening Stripe…" : "Open billing portal"}
          </Btn>
        </Row>
        {error ? (
          <div className="o-ws-row-note">
            <Note tone="bad">{error}</Note>
          </div>
        ) : null}
      </Section>
    </Page>
  );
}

function Page({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <WorkspacePage title={title} description={description}>
      {children}
      <p className="o-ws-page-foot">
        Something look wrong? Email {SUPPORT_EMAIL}.
      </p>
    </WorkspacePage>
  );
}
