import { Seg } from "@/client/components/optic";
import { BillingInvoices } from "@/client/features/billing/BillingInvoices";
import { BillingUsage } from "@/client/features/billing/BillingUsage";
import { Section } from "@/client/features/settings/optic/layout";
import { BILLING_TABS, type BillingTab } from "@/shared/billing";

/**
 * Usage and, for owners, invoices in one section with a segmented switch.
 * Members see usage alone: invoices follow the billing permission.
 */
export function BillingTabs({
  tab,
  onTabChange,
  invoiceEmailsEnabled,
}: {
  tab: BillingTab;
  onTabChange: (tab: BillingTab) => void;
  /** Null hides the Invoices tab. */
  invoiceEmailsEnabled: boolean | null;
}) {
  const showInvoices = invoiceEmailsEnabled !== null && tab === "invoices";

  return (
    <Section
      title={showInvoices ? "Invoices" : "Usage"}
      actions={
        invoiceEmailsEnabled !== null ? (
          <Seg
            label="Billing history"
            size="sm"
            value={tab}
            onChange={onTabChange}
            options={BILLING_TABS.map((item) => ({
              value: item.value,
              label: item.label,
            }))}
          />
        ) : null
      }
      flush={showInvoices}
    >
      {showInvoices ? (
        <BillingInvoices invoiceEmailsEnabled={invoiceEmailsEnabled} />
      ) : (
        <BillingUsage />
      )}
    </Section>
  );
}
