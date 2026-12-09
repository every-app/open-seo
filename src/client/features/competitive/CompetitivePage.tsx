import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/client/components/ui/button";
import {
  collectCompetitiveRun,
  getCompetitiveOverview,
} from "@/serverFunctions/competitive";
import { CompetitiveSetup } from "./CompetitiveSetup";
import { CompetitiveGapMatrix } from "./CompetitiveGapMatrix";
import {
  getKeywordDataProvider,
  LOCATION_OPTIONS,
} from "@/shared/keyword-locations";

export function CompetitivePage({ projectId }: { projectId: string }) {
  const client = useQueryClient();
  const [locationCode, setLocationCode] = useState<number | undefined>();
  const overview = useQuery({
    queryKey: ["competitive-overview", projectId, locationCode],
    queryFn: () =>
      getCompetitiveOverview({ data: { projectId, locationCode } }),
    staleTime: 60_000,
  });
  const refresh = () =>
    void client.invalidateQueries({
      queryKey: ["competitive-overview", projectId],
    });
  const collect = useMutation({
    mutationFn: () =>
      collectCompetitiveRun({
        data: {
          projectId,
          locationCode,
          maxCredits: overview.data?.preview.estimatedCredits ?? 0,
        },
      }),
    onSuccess: refresh,
  });
  return (
    <main className="mx-auto max-w-7xl space-y-8 px-4 py-6 md:px-6">
      <div>
        <h1 className="text-2xl font-semibold">Inteligência competitiva</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Compare palavras da sua cesta com até quatro rivais confirmados. Cada
          coleta é iniciada por você e salva como retrato datado.
        </p>
      </div>
      {overview.isError ? (
        <p role="alert">
          Não foi possível carregar o mercado. Confira o domínio do projeto em{" "}
          <Link
            to="/p/$projectId/settings"
            params={{ projectId }}
            className="underline"
          >
            Configurações
          </Link>
          .
        </p>
      ) : null}
      {overview.isPending ? <p aria-busy="true">Carregando mercado…</p> : null}
      {overview.data ? (
        <>
          <CompetitiveSetup
            projectId={projectId}
            overview={overview.data}
            refresh={refresh}
          />
          <section
            className="space-y-3 rounded-lg border p-5"
            aria-label="Coleta competitiva"
          >
            <h2 className="text-lg font-semibold">Coletar posições</h2>
            <label className="block max-w-xs text-sm">
              Mercado
              <select
                className="mt-1 w-full rounded-md border bg-background px-2 py-1"
                value={
                  locationCode ?? overview.data.preview.market.locationCode
                }
                onChange={(event) =>
                  setLocationCode(Number(event.target.value))
                }
              >
                {LOCATION_OPTIONS.filter(
                  (option) => getKeywordDataProvider(option.code) === "labs",
                ).map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-sm text-muted-foreground">
              Mercado {overview.data.preview.market.locationCode}/
              {overview.data.preview.market.languageCode}; até{" "}
              {overview.data.preview.rowDepth} keywords de maior tráfego por
              domínio; {overview.data.preview.domains} domínios; teto estimado
              de {overview.data.preview.estimatedCredits} créditos. Cache pode
              reduzir o consumo real. A fonte não separa desktop de mobile.
            </p>
            <Button
              disabled={
                collect.isPending ||
                !overview.data.setup.rivals.length ||
                !overview.data.setup.clusters.length
              }
              onClick={() => collect.mutate()}
            >
              {collect.isPending
                ? "Pesquisando…"
                : `Pesquisar com teto de ${overview.data.preview.estimatedCredits} créditos`}
            </Button>
            {collect.isError ? (
              <p role="alert" className="text-sm text-destructive">
                {collect.error.message}
              </p>
            ) : null}
            {overview.data.latestAttempt?.status === "error" ? (
              <p
                role="status"
                className="text-sm text-amber-700 dark:text-amber-400"
              >
                A última coleta, iniciada em{" "}
                {overview.data.latestAttempt.startedAt}, falhou. O retrato
                anterior continua disponível; dados parciais dessa tentativa não
                entram na matriz.
              </p>
            ) : null}
          </section>
          <CompetitiveGapMatrix overview={overview.data} />
        </>
      ) : null}
    </main>
  );
}
