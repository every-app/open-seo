import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Button } from "@/client/components/ui/button";
import { ExecutiveInsights } from "@/client/features/dashboard/ExecutiveInsights";
import {
  deleteInsightDashboard,
  generateInsightReport,
  listInsightDashboards,
  saveInsightDashboard,
} from "@/serverFunctions/insightDashboards";
import {
  insightMetricCatalog,
  insightMetricIds,
  insightRangeSchema,
  type InsightMetricId,
  type InsightRange,
} from "@/shared/insight-metrics";

type Draft = { id?: string; name: string; metricIds: InsightMetricId[] };

function knownMetrics(ids: string[]): InsightMetricId[] {
  return ids.filter((id): id is InsightMetricId =>
    insightMetricIds.some((known) => known === id),
  );
}

export function InsightDashboardsPage({ projectId }: { projectId: string }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [reportRange, setReportRange] = useState<InsightRange>("last_28_days");
  const client = useQueryClient();
  const views = useQuery({
    queryKey: ["insight-dashboards", projectId],
    queryFn: () => listInsightDashboards({ data: { projectId } }),
  });
  const selected = views.data?.views.find(
    (view) => view.id === (selectedId ?? views.data.views[0]?.id),
  );
  const save = useMutation({
    mutationFn: (value: Draft) =>
      saveInsightDashboard({ data: { projectId, ...value } }),
    onSuccess: (result) => {
      setDraft(null);
      setSelectedId(result.id);
      void client.invalidateQueries({
        queryKey: ["insight-dashboards", projectId],
      });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      deleteInsightDashboard({ data: { projectId, id } }),
    onSuccess: () => {
      setSelectedId(null);
      setDraft(null);
      void client.invalidateQueries({
        queryKey: ["insight-dashboards", projectId],
      });
    },
  });
  const report = useMutation({
    mutationFn: (dashboardId: string) =>
      generateInsightReport({
        data: { projectId, dashboardId, dateRange: reportRange },
      }),
  });

  function toggleMetric(id: InsightMetricId) {
    setDraft((current) => {
      if (!current) return current;
      return {
        ...current,
        metricIds: current.metricIds.includes(id)
          ? current.metricIds.filter((item) => item !== id)
          : [...current.metricIds, id],
      };
    });
  }

  function moveMetric(index: number, direction: -1 | 1) {
    setDraft((current) => {
      if (!current) return current;
      const target = index + direction;
      if (target < 0 || target >= current.metricIds.length) return current;
      const metricIds = [...current.metricIds];
      [metricIds[index], metricIds[target]] = [
        metricIds[target],
        metricIds[index],
      ];
      return { ...current, metricIds };
    });
  }

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 md:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Meus painéis</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Escolha métricas do seu site, ordene os cards e salve até 20 painéis
            por projeto.
          </p>
        </div>
        <Button
          onClick={() =>
            setDraft({ name: "", metricIds: ["gsc.clicks", "gsc.impressions"] })
          }
        >
          Novo painel
        </Button>
      </div>
      {views.isError ? (
        <p role="alert">Não foi possível carregar os painéis.</p>
      ) : null}
      {views.isPending ? <p aria-busy="true">Carregando painéis…</p> : null}
      {views.data?.views.length ? (
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="Painéis salvos"
        >
          {views.data.views.map((view) => (
            <Button
              key={view.id}
              variant={selected?.id === view.id ? "default" : "outline"}
              onClick={() => {
                setSelectedId(view.id);
                setDraft(null);
              }}
            >
              {view.name}
            </Button>
          ))}
        </div>
      ) : views.data ? (
        <p className="text-sm text-muted-foreground">
          Nenhum painel salvo. Crie um para acompanhar as métricas importantes
          para você.
        </p>
      ) : null}
      {draft ? (
        <section
          className="space-y-4 rounded-lg border p-5"
          aria-label="Editor de painel"
        >
          <h2 className="text-lg font-semibold">
            {draft.id ? "Editar painel" : "Novo painel"}
          </h2>
          <label className="block max-w-md text-sm font-medium">
            Nome
            <input
              className="mt-1 w-full rounded-md border bg-background px-3 py-2"
              maxLength={80}
              value={draft.name}
              onChange={(event) =>
                setDraft({ ...draft, name: event.target.value })
              }
            />
          </label>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">
              Métricas disponíveis
            </legend>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {insightMetricIds
                .filter(
                  (id) =>
                    id !== "ga4.purchaseRevenue" ||
                    views.data?.canReadCommercial,
                )
                .map((id) => (
                  <label key={id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={draft.metricIds.includes(id)}
                      onChange={() => toggleMetric(id)}
                    />
                    {insightMetricCatalog[id].label}
                  </label>
                ))}
            </div>
          </fieldset>
          {draft.metricIds.length ? (
            <ol className="space-y-2" aria-label="Ordem dos cards">
              {draft.metricIds.map((id, index) => (
                <li key={id} className="flex items-center gap-2 text-sm">
                  <span className="min-w-40">
                    {insightMetricCatalog[id].label}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={index === 0}
                    onClick={() => moveMetric(index, -1)}
                    aria-label={`Subir ${insightMetricCatalog[id].label}`}
                  >
                    ↑
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={index === draft.metricIds.length - 1}
                    onClick={() => moveMetric(index, 1)}
                    aria-label={`Descer ${insightMetricCatalog[id].label}`}
                  >
                    ↓
                  </Button>
                </li>
              ))}
            </ol>
          ) : null}
          <div className="flex gap-2">
            <Button
              disabled={
                !draft.name.trim() || !draft.metricIds.length || save.isPending
              }
              onClick={() => save.mutate(draft)}
            >
              Salvar painel
            </Button>
            <Button variant="outline" onClick={() => setDraft(null)}>
              Cancelar
            </Button>
          </div>
          {save.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {save.error.message}
            </p>
          ) : null}
        </section>
      ) : null}
      {selected && !draft ? (
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-semibold">{selected.name}</h2>
            <div className="flex gap-2">
              {selected.editable ? (
                <Button
                  variant="outline"
                  onClick={() =>
                    setDraft({
                      id: selected.id,
                      name: selected.name,
                      metricIds: knownMetrics(selected.metricIds),
                    })
                  }
                >
                  Editar
                </Button>
              ) : null}
              <Button
                variant="outline"
                onClick={() =>
                  setDraft({
                    name: `${selected.name} (cópia)`,
                    metricIds: knownMetrics(selected.metricIds).filter(
                      (id) =>
                        id !== "ga4.purchaseRevenue" ||
                        views.data?.canReadCommercial,
                    ),
                  })
                }
              >
                Duplicar
              </Button>
              {selected.editable ? (
                <Button
                  variant="outline"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(selected.id)}
                >
                  Excluir
                </Button>
              ) : null}
            </div>
          </div>
          {remove.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {remove.error.message}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label htmlFor="insight-report-range">Período da edição</label>
            <select
              id="insight-report-range"
              className="rounded-md border bg-background px-2 py-1"
              value={reportRange}
              onChange={(event) => {
                const parsed = insightRangeSchema.safeParse(event.target.value);
                if (parsed.success) setReportRange(parsed.data);
              }}
            >
              <option value="last_7_days">7 dias</option>
              <option value="last_28_days">28 dias</option>
              <option value="last_3_months">3 meses</option>
            </select>
            <Button
              variant="outline"
              disabled={
                report.isPending ||
                selected.metricIds.includes("ga4.purchaseRevenue")
              }
              onClick={() => report.mutate(selected.id)}
            >
              {report.isPending ? "Gerando…" : "Gerar edição de relatório"}
            </Button>
          </div>
          {selected.metricIds.includes("ga4.purchaseRevenue") ? (
            <p className="text-sm text-muted-foreground">
              A geração de relatórios com receita ficará disponível após o
              controle de acesso específico para edições compartilháveis.
            </p>
          ) : null}
          {report.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {report.error.message}
            </p>
          ) : null}
          {report.isSuccess ? (
            <p role="status" className="text-sm">
              Edição salva.{" "}
              <Link
                to="/p/$projectId/reports"
                params={{ projectId }}
                className="underline"
              >
                Abrir relatórios
              </Link>
              .
            </p>
          ) : null}
          <ExecutiveInsights
            projectId={projectId}
            metricIds={knownMetrics(selected.metricIds)}
          />
        </section>
      ) : null}
    </main>
  );
}
