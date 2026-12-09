import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import {
  getCannibalizationCandidates,
  saveCannibalizationDecision,
} from "@/serverFunctions/dashboard";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import { normalizeCannibalizationQuery } from "@/shared/cannibalization";

const count = new Intl.NumberFormat("pt-BR");
const position = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 1,
});

type Candidate = Awaited<
  ReturnType<typeof getCannibalizationCandidates>
>["candidates"][number];
type Decision = Awaited<
  ReturnType<typeof getCannibalizationCandidates>
>["decisions"][number];
type Classification = Decision["classification"];

const classifications: { value: Classification; label: string }[] = [
  { value: "inconclusive", label: "Ainda inconclusivo" },
  { value: "legitimate_overlap", label: "Sobreposição legítima" },
  { value: "probable_conflict", label: "Conflito provável" },
  { value: "technical_duplicate", label: "Duplicação técnica" },
];

function CandidateReview({
  projectId,
  candidate,
  decision,
}: {
  projectId: string;
  candidate: Candidate;
  decision: Decision | undefined;
}) {
  const queryClient = useQueryClient();
  const [classification, setClassification] = useState<Classification>(
    decision?.classification ?? "inconclusive",
  );
  const [primaryUrl, setPrimaryUrl] = useState(decision?.primaryUrl ?? "");
  const [notes, setNotes] = useState(decision?.notes ?? "");
  const mutation = useMutation({
    mutationFn: () =>
      saveCannibalizationDecision({
        data: {
          projectId,
          query: candidate.query,
          classification,
          primaryUrl: primaryUrl || null,
          notes,
        },
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ["cannibalization-candidates", projectId],
      }),
  });
  const needsPrimary =
    classification === "probable_conflict" ||
    classification === "technical_duplicate";

  return (
    <form
      className="mt-4 grid gap-3 border-t pt-4 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        mutation.mutate();
      }}
    >
      <h4 className="font-medium">Revisão humana</h4>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1">
          Classificação
          <select
            className="rounded border bg-background p-2"
            value={classification}
            onChange={(event) => {
              const selected = classifications.find(
                (item) => item.value === event.target.value,
              );
              if (selected) setClassification(selected.value);
            }}
          >
            {classifications.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          URL principal {needsPrimary ? "(obrigatória)" : "(opcional)"}
          <select
            className="rounded border bg-background p-2"
            value={primaryUrl}
            onChange={(event) => setPrimaryUrl(event.target.value)}
            required={needsPrimary}
          >
            <option value="">Selecione uma página</option>
            {candidate.pages.map((page) => (
              <option key={page.url} value={page.url}>
                {page.url}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="grid gap-1">
        Observações
        <textarea
          className="min-h-20 rounded border bg-background p-2"
          maxLength={2000}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Registre a intenção de busca e o motivo da decisão."
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={mutation.isPending || (needsPrimary && !primaryUrl)}
          className="rounded bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50"
        >
          {mutation.isPending ? "Salvando…" : "Salvar revisão"}
        </button>
        {decision ? (
          <span className="text-xs text-muted-foreground">
            Revisado em {new Date(decision.updatedAt).toLocaleString("pt-BR")}
          </span>
        ) : null}
        {mutation.isSuccess ? <span role="status">Revisão salva.</span> : null}
        {mutation.isError ? (
          <span role="alert" className="text-destructive">
            Não foi possível salvar. Confira se a URL pertence ao projeto.
          </span>
        ) : null}
      </div>
    </form>
  );
}

export function CannibalizationCandidates({
  projectId,
}: {
  projectId: string;
}) {
  const query = useQuery({
    queryKey: ["cannibalization-candidates", projectId],
    queryFn: () => getCannibalizationCandidates({ data: { projectId } }),
    staleTime: 15 * 60_000,
  });

  if (query.isError)
    return (
      <p role="alert">
        Não foi possível consultar as páginas do Search Console. Tente
        novamente.
      </p>
    );
  if (!query.data) return <p aria-busy="true">Analisando consultas e URLs…</p>;
  if (!query.data.connected)
    return (
      <div className="rounded-lg border p-6">
        <h2 className="font-semibold">Conecte o Search Console</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Precisamos das consultas e páginas medidas pelo Google para apontar
          sobreposições com evidência.
        </p>
        <Link
          to="/p/$projectId/settings"
          params={{ projectId }}
          className="mt-3 inline-block underline"
        >
          Abrir integrações
        </Link>
      </div>
    );

  return (
    <section className="space-y-4" aria-label="Possíveis sobreposições de URLs">
      <div>
        <h2 className="text-xl font-semibold">
          Possíveis sobreposições de URLs
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Consultas que tiveram impressões em duas ou mais páginas nos últimos
          três meses. Isso é um ponto de investigação, não prova de
          canibalização.
        </p>
        {query.data.limited ? (
          <p className="mt-2 text-sm text-amber-700 dark:text-amber-400">
            A consulta atingiu o limite de 1.000 pares consulta/página; a lista
            pode omitir casos de menor tráfego.
          </p>
        ) : null}
      </div>
      {query.data.candidates.length === 0 ? (
        <p className="rounded-lg border p-6 text-sm text-muted-foreground">
          Nenhuma consulta com duas páginas e pelo menos 10 impressões foi
          encontrada na amostra.
        </p>
      ) : (
        <div className="space-y-4">
          {query.data.candidates.map((candidate) => (
            <article
              key={candidate.query}
              className="rounded-lg border bg-card p-4"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-semibold">{candidate.query}</h3>
                <span className="text-sm text-muted-foreground">
                  {count.format(candidate.impressions)} impressões ·{" "}
                  {count.format(candidate.clicks)} cliques
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {candidate.samePageType
                  ? "Páginas do mesmo tipo aparente; compare a intenção antes de decidir."
                  : "Tipos de página distintos podem atender intenções diferentes."}
              </p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b text-muted-foreground">
                      <th scope="col" className="py-2 pr-3 font-medium">
                        Página
                      </th>
                      <th scope="col" className="py-2 pr-3 font-medium">
                        Impressões
                      </th>
                      <th scope="col" className="py-2 pr-3 font-medium">
                        Posição média
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {candidate.pages.map((page) => (
                      <tr key={page.url} className="border-b last:border-0">
                        <td className="max-w-md break-all py-2 pr-3">
                          <SafeExternalLink
                            url={page.url}
                            label={page.url}
                            className="inline-flex items-center gap-1 underline"
                          />
                        </td>
                        <td className="py-2 pr-3 tabular-nums">
                          {count.format(page.impressions)}
                        </td>
                        <td className="py-2 pr-3 tabular-nums">
                          {position.format(page.position)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <CandidateReview
                projectId={projectId}
                candidate={candidate}
                decision={query.data.decisions.find(
                  (item) =>
                    item.query ===
                    normalizeCannibalizationQuery(candidate.query),
                )}
              />
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
