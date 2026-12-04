import {
  insightMetricCatalog,
  type InsightMetric,
} from "@/shared/insight-metrics";

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character] ?? character,
  );
}

function displayValue(metric: InsightMetric): string {
  if (metric.value === null) return "Sem dados";
  const unit = insightMetricCatalog[metric.id].unit;
  if (unit === "ratio")
    return new Intl.NumberFormat("pt-BR", {
      style: "percent",
      maximumFractionDigits: 1,
    }).format(metric.value);
  if (unit === "currency" && metric.currency)
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: metric.currency,
    }).format(metric.value);
  return new Intl.NumberFormat("pt-BR", {
    maximumFractionDigits: unit === "position" ? 1 : 0,
  }).format(metric.value);
}

const stateLabel = {
  ok: "Dados disponíveis",
  no_data: "Sem dados no período",
  not_connected: "Fonte não conectada",
  error: "Falha de leitura da fonte",
} as const;

export function insightReportHtml(input: {
  title: string;
  generatedAt: string;
  metrics: InsightMetric[];
}): string {
  const rows = input.metrics
    .map((metric) => {
      const definition = insightMetricCatalog[metric.id];
      return `<tr><th scope="row">${escapeHtml(definition.label)}</th><td>${escapeHtml(displayValue(metric))}</td><td>${escapeHtml(definition.source)}</td><td>${escapeHtml(metric.startDate)} a ${escapeHtml(metric.endDate)}</td><td>${escapeHtml(stateLabel[metric.status])}</td></tr>`;
    })
    .join("");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(input.title)}</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:1100px;margin:40px auto;padding:0 24px;color:#17212b}h1{line-height:1.2}p{color:#536171}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #d7dde3;padding:12px;text-align:left;vertical-align:top}thead{background:#f3f5f7}@media print{body{margin:0;max-width:none}}</style></head><body><main><h1>${escapeHtml(input.title)}</h1><p>Edição gerada em ${escapeHtml(input.generatedAt)}. Valores preservados no momento da geração.</p><table><thead><tr><th scope="col">Métrica</th><th scope="col">Valor</th><th scope="col">Fonte</th><th scope="col">Período efetivo</th><th scope="col">Cobertura</th></tr></thead><tbody>${rows}</tbody></table><p>Search Console mede cliques e impressões da busca. Analytics mede sessões, compras e receita atribuídas ao tráfego orgânico. As fontes podem ter escopos e atrasos diferentes.</p></main></body></html>`;
}
