import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { DownloadSimpleIcon, ReceiptIcon } from "@phosphor-icons/react";
import {
  btnClass,
  DataGrid,
  type GridColumn,
  SectionMessage,
  Switch,
} from "@/client/components/optic";
import {
  GhostRows,
  LoadError,
  Row,
} from "@/client/features/settings/optic/layout";
import { billingAccountQueryOptions } from "@/client/features/billing/billingAccountQuery";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { queryClient } from "@/client/tanstack-db";
import {
  listBillingInvoices,
  setInvoiceEmails,
} from "@/serverFunctions/billing";

const dateFormat: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "short",
  year: "numeric",
};

function formatDate(epochMs: number) {
  return new Date(epochMs).toLocaleDateString(undefined, dateFormat);
}

function formatAmount(total: number, currency: string) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(total);
}

const invoicesQueryOptions = queryOptions({
  queryKey: ["billing", "invoices"],
  queryFn: () => listBillingInvoices(),
});

type Invoice = Awaited<
  ReturnType<typeof listBillingInvoices>
>["invoices"][number];

const COLUMNS: GridColumn<Invoice>[] = [
  {
    id: "number",
    header: "Invoice",
    width: "minmax(130px, 1fr)",
    cell: (invoice) => (
      <span className="o-ws-strong">{invoice.number ?? "—"}</span>
    ),
  },
  {
    id: "date",
    header: "Date",
    width: "120px",
    cell: (invoice) => (
      <span className="o-ws-muted">{formatDate(invoice.createdAt)}</span>
    ),
  },
  {
    id: "period",
    header: "Billing period",
    width: "minmax(200px, 1.2fr)",
    hideBelow: 700,
    cell: (invoice) => (
      <span className="o-ws-muted">
        {invoice.periodStart !== null && invoice.periodEnd !== null
          ? `${formatDate(invoice.periodStart)} – ${formatDate(invoice.periodEnd)}`
          : "—"}
      </span>
    ),
  },
  {
    id: "amount",
    header: "Amount",
    width: "110px",
    align: "end",
    cell: (invoice) => formatAmount(invoice.total, invoice.currency),
  },
  {
    id: "status",
    header: "Status",
    width: "100px",
    cell: (invoice) => (
      <span
        className="o-ws-status o-ws-cap"
        data-tone={
          invoice.status === "paid"
            ? "ok"
            : invoice.status === "open"
              ? "warn"
              : undefined
        }
      >
        {invoice.status}
      </span>
    ),
  },
];

/** Invoice emails and the newest invoices, the billing Invoices tab.
 *  Owner-only at the call site, as the server enforces: invoices show the
 *  billing address. */
export function BillingInvoices({
  invoiceEmailsEnabled,
}: {
  invoiceEmailsEnabled: boolean;
}) {
  return (
    <>
      <InvoiceEmailsToggle invoiceEmailsEnabled={invoiceEmailsEnabled} />
      <InvoiceTable />
    </>
  );
}

function InvoiceEmailsToggle({
  invoiceEmailsEnabled,
}: {
  invoiceEmailsEnabled: boolean;
}) {
  const switchId = useId();
  const mutation = useMutation({
    mutationFn: (enabled: boolean) => setInvoiceEmails({ data: { enabled } }),
    // The error shows inline under the switch.
    meta: { errorToast: false },
    onSuccess: (_, enabled) => {
      queryClient.setQueryData(billingAccountQueryOptions().queryKey, (prev) =>
        prev ? { ...prev, invoiceEmailsEnabled: enabled } : prev,
      );
    },
  });

  const checked = mutation.isPending
    ? mutation.variables
    : invoiceEmailsEnabled;

  return (
    <div className="o-ws-invoice-emails">
      <Row
        label="Email me a receipt for each invoice"
        htmlFor={switchId}
        description="Stripe sends the receipt to the billing email on your account after each payment."
        error={
          mutation.isError
            ? getStandardErrorMessage(
                mutation.error,
                "We couldn't save this setting. Please try again.",
              )
            : undefined
        }
      >
        <Switch
          id={switchId}
          checked={checked}
          disabled={mutation.isPending}
          onCheckedChange={(enabled) => mutation.mutate(enabled)}
        />
      </Row>
    </div>
  );
}

function InvoiceTable() {
  const invoicesQuery = useQuery(invoicesQueryOptions);

  if (invoicesQuery.isPending) {
    return <GhostRows rows={3} label="Loading invoices" />;
  }

  if (invoicesQuery.isError) {
    return (
      <LoadError
        error={invoicesQuery.error}
        fallback="We couldn't load your invoices. Please try again."
        onRetry={() => void invoicesQuery.refetch()}
        retrying={invoicesQuery.isFetching}
      />
    );
  }

  const { invoices, hasMore } = invoicesQuery.data;

  if (invoices.length === 0) {
    return (
      <SectionMessage compact icon={ReceiptIcon} title="No invoices yet">
        Invoices for your plan and credit purchases show up here.
      </SectionMessage>
    );
  }

  return (
    <>
      <DataGrid
        label="Invoices"
        columns={COLUMNS}
        rows={invoices}
        getRowId={(invoice) => invoice.id}
        actionsWidth="84px"
        actionsVisible
        rowActions={(invoice) =>
          invoice.pdfUrl ? (
            <a
              href={invoice.pdfUrl}
              target="_blank"
              rel="noreferrer"
              className={btnClass("quiet", "sm")}
              aria-label={`Download ${invoice.number ?? "invoice"} PDF`}
            >
              <DownloadSimpleIcon aria-hidden />
              PDF
            </a>
          ) : null
        }
      />
      {hasMore ? (
        <p className="o-ws-table-foot">
          Showing your newest invoices. Find older invoices under Manage
          subscription.
        </p>
      ) : null}
    </>
  );
}
