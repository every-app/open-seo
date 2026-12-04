import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { sort } from "remeda";
import { getExecutiveInsights } from "@/serverFunctions/dashboard";
import {
  insightMetricCatalog,
  type InsightMetric,
  type InsightMetricId,
  type InsightRange,
} from "@/shared/insight-metrics";
import { Button } from "@/client/components/ui/button";

const ranges: Array<{ value: InsightRange; label: string }> = [
  { value: "last_7_days", label: "7 dias" },
  { value: "last_28_days", label: "28 dias" },
  { value: "last_3_months", label: "3 meses" },
];

function formatMetric(metric: InsightMetric): string {
  if (metric.value === null) return "—";
  const definition = insightMetricCatalog[metric.id];
  if (definition.unit === "ratio")
    return new Intl.NumberFormat("pt-BR", {
      style: "percent",
      maximumFractionDigits: 1,
    }).format(metric.value);
  if (definition.unit === "currency")
    return metric.currency
      ? new Intl.NumberFormat("pt-BR", {
          style: "currency",
          currency: metric.currency,
          maximumFractionDigits: 0,
        }).format(metric.value)
      : new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(
          metric.value,
        );
  return new Intl.NumberFormat("pt-BR", {
    maximumFractionDigits: definition.unit === "position" ? 1 : 0,
  }).format(metric.value);
}

function stateText(metric: InsightMetric): string | null {
  if (metric.status === "not_connected") return "Fonte não conectada";
  if (metric.status === "error") return "Não foi possível carregar";
  if (metric.status === "no_data") return "Sem dados no período";
  return null;
}

function comparisonText(metric: InsightMetric): string | null {
  if (
    metric.status !== "ok" ||
    metric.value === null ||
    metric.previous === null
  )
    return null;
  const change = metric.value - metric.previous;
  const definition = insightMetricCatalog[metric.id];
  if (definition.unit === "ratio")
    return `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1, signDisplay: "always" }).format(change * 100)} p.p. vs. período anterior`;
  if (definition.unit === "position")
    return `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1, signDisplay: "always" }).format(change)} posições vs. período anterior`;
  if (metric.previous === 0) return "Sem base comparável no período anterior";
  return `${new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1, signDisplay: "always" }).format(change / metric.previous)} vs. período anterior`;
}

export function ExecutiveInsights({
  projectId,
  metricIds,
}: {
  projectId: string;
  metricIds?: readonly InsightMetricId[];
}) {
  const [dateRange, setDateRange] = useState<InsightRange>("last_28_days");
  const query = useQuery({
    queryKey: ["executive-insights", projectId, dateRange],
    queryFn: () => getExecutiveInsights({ data: { projectId, dateRange } }),
    staleTime: 5 * 60_000,
  });
  const visibleMetrics = query.data
    ? sort(
        query.data.metrics.filter(
          (metric) => !metricIds || metricIds.includes(metric.id),
        ),
        (a, b) =>
          metricIds ? metricIds.indexOf(a.id) - metricIds.indexOf(b.id) : 0,
      )
    : [];

  return (
    <section className="space-y-4" aria-label="Resumo executivo de SEO">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Busca orgânica e resultado</h2>
          <p className="text-sm text-muted-foreground">
            Métricas próprias do Search Console e Analytics, no mesmo período.
          </p>
        </div>
        <div className="flex gap-1" role="group" aria-label="Período">
          {ranges.map((range) => (
            <Button
              key={range.value}
              size="sm"
              variant={range.value === dateRange ? "default" : "outline"}
              onClick={() => setDateRange(range.value)}
              aria-pressed={range.value === dateRange}
            >
              {range.label}
            </Button>
          ))}
        </div>
      </div>
      {query.isError ? (
        <p role="alert">Não foi possível carregar o resumo executivo.</p>
      ) : !query.data ? (
        <p aria-busy="true">Carregando métricas…</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {visibleMetrics.map((metric) => {
              const definition = insightMetricCatalog[metric.id];
              const state = stateText(metric);
              return (
                <div
                  key={metric.id}
                  className="rounded-lg border bg-card p-4 text-card-foreground"
                >
                  <p className="text-sm text-muted-foreground">
                    {definition.label}
                  </p>
                  <p className="mt-2 text-2xl font-semibold tabular-nums">
                    {formatMetric(metric)}
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {state ?? definition.source} · {metric.startDate} a{" "}
                    {metric.endDate}
                  </p>
                  {comparisonText(metric) ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {comparisonText(metric)}
                    </p>
                  ) : null}
                  {metric.id.startsWith("gsc.") ? (
                    <Link
                      to="/p/$projectId/search-performance"
                      params={{ projectId }}
                      className="mt-2 inline-block text-xs underline"
                    >
                      Ver consultas e páginas
                    </Link>
                  ) : null}
                </div>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            Search Console mede cliques da busca; Analytics mede sessões e
            compras atribuídas ao tráfego orgânico. Os totais podem diferir.
          </p>
        </>
      )}
    </section>
  );
}
