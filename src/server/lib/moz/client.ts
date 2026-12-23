import { asAppError } from "@/server/lib/errors";
import { meterProviderCalls } from "@/server/billing/search";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import type { ProviderResponse } from "@/server/billing/providerResponse";
import {
  fetchMozLinkingDomains,
  fetchMozLinks,
  fetchMozSiteMetrics,
  fetchMozSiteMetricsHistories,
  fetchMozTopPages,
  mozSiteMetricsSchema,
  type MozSiteMetrics,
  type MozHistories,
} from "./backlinks";
import { mozPricing } from "./pricing";

export function createMozClient(customer: BillingCustomerContext) {
  const billing = {
    customer,
    provider: "moz",
    creditFeature: "backlinks",
  } as const;
  function meter<I, T>(
    fetcher: (input: I) => Promise<ProviderResponse<T>>,
    estimateUsd: (input: I) => number,
  ) {
    return async (input: I) => {
      const [result] = await meterProviderCalls(billing, [
        {
          estimatedUsd: estimateUsd(input),
          execute: () => fetcher(input),
        },
      ]);
      if (result.status === "rejected") throw result.reason;
      return result.value;
    };
  }
  return {
    async siteOverview(
      input: Parameters<typeof fetchMozSiteMetricsHistories>[0],
    ) {
      const [metrics, history] = await meterProviderCalls<
        MozSiteMetrics | MozHistories
      >(billing, [
        {
          estimatedUsd: mozPricing.siteMetrics(),
          execute: () => fetchMozSiteMetrics(input),
        },
        {
          estimatedUsd: mozPricing.siteMetricsHistories(input),
          execute: () => fetchMozSiteMetricsHistories(input),
        },
      ]);
      if (metrics.status === "rejected") throw metrics.reason;
      return {
        metrics: mozSiteMetricsSchema.parse(metrics.value),
        histories: history.status === "fulfilled" ? history.value : null,
        historyErrorCode:
          history.status === "rejected"
            ? (asAppError(history.reason)?.code ?? "INTERNAL_ERROR")
            : null,
      };
    },
    links: meter(fetchMozLinks, mozPricing.list),
    linkingDomains: meter(fetchMozLinkingDomains, mozPricing.list),
    topPages: meter(fetchMozTopPages, mozPricing.list),
  };
}
