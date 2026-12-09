import { useQuery } from "@tanstack/react-query";
import { ChartBarIcon } from "@phosphor-icons/react";
import { getCompetitiveOverview } from "@/serverFunctions/competitive";
import { DashPanel, PanelLink } from "./parts";

/** Reads the saved research only. Opening the dashboard never starts a paid run. */
export function CompetitiveSummary({ projectId }: { projectId: string }) {
  const query = useQuery({
    queryKey: ["competitive-overview", projectId],
    queryFn: () => getCompetitiveOverview({ data: { projectId } }),
    staleTime: 15 * 60_000,
    retry: false,
  });
  const data = query.data;
  const gaps = data?.matrix.filter(
    (row) => row.state === "missing" || row.state === "weak",
  );

  return (
    <DashPanel
      id="competitive-summary"
      title="Concorrentes e lacunas"
      icon={<ChartBarIcon className="o-dash-src-ic" aria-hidden />}
      meta={
        data?.run
          ? `Coleta ${new Date(data.run.startedAt).toLocaleDateString("pt-BR")}`
          : "Pesquisa salva"
      }
      action={
        <PanelLink
          to="/p/$projectId/competitive"
          params={{ projectId }}
          aria-label="Abrir matriz de concorrentes"
        >
          Abrir matriz
        </PanelLink>
      }
    >
      <div className="o-dash-body space-y-2 text-sm">
        {query.isPending ? (
          <p aria-busy="true">Carregando pesquisa salva…</p>
        ) : query.isError ? (
          <p role="alert">
            Não foi possível carregar a pesquisa de concorrentes.
          </p>
        ) : !data?.run ? (
          <p>
            {data?.setup.rivals.length ?? 0} rivais confirmados. Defina clusters
            e inicie uma pesquisa na matriz para comparar posições.
          </p>
        ) : (
          <>
            <p>
              <strong>{gaps?.length ?? 0}</strong> consultas com lacuna ou
              posição mais fraca, entre {data.matrix.length} consultas na cesta
              pesquisada.
            </p>
            <p className="text-muted-foreground">
              {data.setup.rivals.length} rivais confirmados · mercado{" "}
              {data.run.locationCode} · fonte: pesquisa de domínios salva.
              Ausência significa fora da profundidade pesquisada.
            </p>
          </>
        )}
      </div>
    </DashPanel>
  );
}
