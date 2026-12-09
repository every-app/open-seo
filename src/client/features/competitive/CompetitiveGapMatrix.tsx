import { useState } from "react";
import { Button } from "@/client/components/ui/button";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import type { GapState } from "@/shared/competitive-gap";
import type { getCompetitiveOverview } from "@/serverFunctions/competitive";

type Overview = Awaited<ReturnType<typeof getCompetitiveOverview>>;

const stateLabels: Record<GapState, string> = {
  missing: "Ausente na amostra",
  weak: "Abaixo dos rivais",
  shared: "Próximo dos rivais",
  strong: "À frente dos rivais",
  unique: "Só nosso na amostra",
  no_data: "Sem observação",
};

function csvCell(value: string | number | null | undefined) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function isGapState(value: string): value is GapState {
  return Object.hasOwn(stateLabels, value);
}

function downloadCsv(rows: Overview["matrix"], rivalDomains: string[]) {
  const header = [
    "cluster",
    "keyword",
    "status",
    "proxima_analise",
    "volume",
    "url_alvo",
    "posicao_propria",
    "url_propria",
    "coletado_em_proprio",
    ...rivalDomains.flatMap((rival) => [
      `${rival}_posicao`,
      `${rival}_url`,
      `${rival}_coletado_em`,
    ]),
  ];
  const lines = [
    header.map(csvCell).join(","),
    ...rows.map((row) =>
      [
        row.clusterName,
        row.keyword,
        row.state,
        row.nextStep,
        row.searchVolume,
        row.targetUrl,
        row.own?.position,
        row.own?.url,
        row.own?.observedAt,
        ...rivalDomains.flatMap((rivalDomain) => {
          const rival = row.rivals.find((item) => item.domain === rivalDomain);
          return [
            rival?.observation?.position,
            rival?.observation?.url,
            rival?.observation?.observedAt,
          ];
        }),
      ]
        .map(csvCell)
        .join(","),
    ),
  ];
  const blob = new Blob(["\uFEFF", lines.join("\r\n")], {
    type: "text/csv;charset=utf-8",
  });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = "keyword-gap.csv";
  link.click();
  URL.revokeObjectURL(href);
}

export function CompetitiveGapMatrix({ overview }: { overview: Overview }) {
  const [clusterFilter, setClusterFilter] = useState("all");
  const [stateFilter, setStateFilter] = useState<GapState | "all">("all");
  const rows = overview.matrix.filter(
    (row) =>
      (clusterFilter === "all" || row.clusterId === clusterFilter) &&
      (stateFilter === "all" || row.state === stateFilter),
  );
  const rivalDomains = overview.run
    ? [
        ...new Set(
          overview.matrix.flatMap((row) =>
            row.rivals.map((rival) => rival.domain),
          ),
        ),
      ]
    : [];
  return (
    <section className="space-y-4" aria-label="Matriz de Keyword Gap">
      <div>
        <h2 className="text-xl font-semibold">Keyword Gap</h2>
        <p className="text-sm text-muted-foreground">
          {overview.run
            ? `Fonte: ${overview.run.source}; coleta iniciada em ${overview.run.startedAt}; profundidade: ${overview.run.rowDepth} palavras por domínio; mercado ${overview.run.locationCode}/${overview.run.languageCode}.`
            : "Nenhuma coleta concluída neste projeto."}{" "}
          "Ausente" significa fora da amostra pesquisada, não fora do Google.
        </p>
      </div>
      {overview.run ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label>
            Cluster{" "}
            <select
              className="ml-1 rounded-md border bg-background px-2 py-1"
              value={clusterFilter}
              onChange={(event) => setClusterFilter(event.target.value)}
            >
              <option value="all">Todos</option>
              {overview.setup.clusters.map((cluster) => (
                <option key={cluster.id} value={cluster.id}>
                  {cluster.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Estado{" "}
            <select
              className="ml-1 rounded-md border bg-background px-2 py-1"
              value={stateFilter}
              onChange={(event) => {
                const value = event.target.value;
                if (value === "all" || isGapState(value)) setStateFilter(value);
              }}
            >
              <option value="all">Todos</option>
              {Object.entries(stateLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Button
            size="sm"
            variant="outline"
            onClick={() => downloadCsv(rows, rivalDomains)}
          >
            Exportar CSV filtrado
          </Button>
        </div>
      ) : null}
      {overview.run ? (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-220 text-left text-sm">
            <thead className="bg-muted/40">
              <tr>
                <th className="p-3">Cluster / keyword</th>
                <th className="p-3">Estado</th>
                <th className="p-3">Próxima análise</th>
                <th className="p-3">Volume</th>
                <th className="p-3">Nosso site</th>
                {rivalDomains.map((rival) => (
                  <th key={rival} className="p-3">
                    {rival}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={`${row.clusterId}:${row.keyword}`}
                  className="border-t"
                >
                  <th scope="row" className="p-3 font-medium">
                    {row.clusterName}
                    <span className="block font-normal">{row.keyword}</span>
                    {row.targetUrl ? (
                      <SafeExternalLink
                        url={row.targetUrl}
                        label="URL-alvo"
                        className="mt-1 inline-flex items-center gap-1 underline"
                      />
                    ) : null}
                  </th>
                  <td className="p-3">{stateLabels[row.state]}</td>
                  <td className="p-3">{row.nextStep}</td>
                  <td className="p-3 tabular-nums">
                    {row.searchVolume ?? "—"}
                  </td>
                  <td className="p-3">
                    {row.own?.position ?? "—"}
                    {row.own?.url ? (
                      <SafeExternalLink
                        url={row.own.url}
                        label="Abrir URL"
                        className="block underline"
                      />
                    ) : null}
                    {row.own?.observedAt ? (
                      <span className="block text-xs text-muted-foreground">
                        {row.own.observedAt}
                      </span>
                    ) : null}
                  </td>
                  {row.rivals.map((rival) => (
                    <td key={rival.domain} className="p-3">
                      {rival.observation?.position ?? "—"}
                      {rival.observation?.url ? (
                        <SafeExternalLink
                          url={rival.observation.url}
                          label="Abrir URL"
                          className="block underline"
                        />
                      ) : null}
                      {rival.observation?.observedAt ? (
                        <span className="block text-xs text-muted-foreground">
                          {rival.observation.observedAt}
                        </span>
                      ) : null}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length ? (
            <p className="p-4 text-sm text-muted-foreground">
              Nenhuma linha corresponde aos filtros.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
