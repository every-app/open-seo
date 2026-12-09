import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/client/components/ui/button";
import {
  addCompetitiveRival,
  addTopicCluster,
  removeCompetitiveRival,
  removeTopicCluster,
  type getCompetitiveOverview,
} from "@/serverFunctions/competitive";

type Overview = Awaited<ReturnType<typeof getCompetitiveOverview>>;
const kindLabels = {
  direct: "Marca direta",
  retailer: "Revendedor ou marketplace",
  publisher: "Publisher",
  other: "Outro",
} as const;
type RivalKind = keyof typeof kindLabels;

function isRivalKind(value: string): value is RivalKind {
  return Object.hasOwn(kindLabels, value);
}

function RivalSetup({
  projectId,
  overview,
  refresh,
}: {
  projectId: string;
  overview: Overview;
  refresh: () => void;
}) {
  const [domain, setDomain] = useState("");
  const [kind, setKind] = useState<RivalKind>("direct");
  const add = useMutation({
    mutationFn: () =>
      addCompetitiveRival({ data: { projectId, domain, kind } }),
    onSuccess: () => {
      setDomain("");
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      removeCompetitiveRival({ data: { projectId, id } }),
    onSuccess: refresh,
  });
  return (
    <div className="space-y-4 rounded-lg border p-5">
      <h2 className="text-lg font-semibold">Rivais confirmados</h2>
      {overview.suggestions.length ? (
        <div className="text-sm">
          <p className="font-medium">Sugestões do contexto do projeto</p>
          <p className="text-muted-foreground">
            Confirme o tipo antes de comparar:{" "}
            {overview.suggestions.map((item) => item.domain).join(", ")}.
          </p>
        </div>
      ) : null}
      <ul className="space-y-2">
        {overview.setup.rivals.map((rival) => (
          <li
            key={rival.id}
            className="flex items-center justify-between gap-2 text-sm"
          >
            <span>
              {rival.domain} · {kindLabels[rival.kind]}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={remove.isPending}
              onClick={() => remove.mutate(rival.id)}
            >
              Remover
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          add.mutate();
        }}
      >
        <label className="block text-sm">
          Domínio
          <input
            className="mt-1 w-full rounded-md border bg-background px-3 py-2"
            value={domain}
            onChange={(event) => setDomain(event.target.value)}
            placeholder="concorrente.com.br"
            required
          />
        </label>
        <label className="block text-sm">
          Tipo
          <select
            className="mt-1 w-full rounded-md border bg-background px-3 py-2"
            value={kind}
            onChange={(event) => {
              if (isRivalKind(event.target.value)) setKind(event.target.value);
            }}
          >
            {Object.entries(kindLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <Button
          disabled={add.isPending || overview.setup.rivals.length >= 4}
          type="submit"
        >
          Confirmar rival
        </Button>
        {add.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {add.error.message}
          </p>
        ) : null}
        {remove.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {remove.error.message}
          </p>
        ) : null}
      </form>
    </div>
  );
}

function ClusterSetup({
  projectId,
  overview,
  refresh,
}: {
  projectId: string;
  overview: Overview;
  refresh: () => void;
}) {
  const [name, setName] = useState("");
  const [targetUrl, setTargetUrl] = useState("");
  const [keywordText, setKeywordText] = useState("");
  const add = useMutation({
    mutationFn: () =>
      addTopicCluster({
        data: {
          projectId,
          name,
          targetUrl: targetUrl.trim() || null,
          keywords: keywordText
            .split(/\r?\n/)
            .map((value) => value.trim())
            .filter(Boolean),
        },
      }),
    onSuccess: () => {
      setName("");
      setTargetUrl("");
      setKeywordText("");
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => removeTopicCluster({ data: { projectId, id } }),
    onSuccess: refresh,
  });
  return (
    <div className="space-y-4 rounded-lg border p-5">
      <h2 className="text-lg font-semibold">Clusters e URLs-alvo</h2>
      <ul className="space-y-2">
        {overview.setup.clusters.map((cluster) => (
          <li
            key={cluster.id}
            className="flex items-start justify-between gap-2 text-sm"
          >
            <span>
              <strong>{cluster.name}</strong> · {cluster.keywords.join(", ")}
              {cluster.targetUrl ? (
                <span className="block text-muted-foreground">
                  URL-alvo: {cluster.targetUrl}
                </span>
              ) : (
                <span className="block text-muted-foreground">
                  Sem URL-alvo definida
                </span>
              )}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={remove.isPending}
              onClick={() => remove.mutate(cluster.id)}
            >
              Remover
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          add.mutate();
        }}
      >
        <label className="block text-sm">
          Nome do cluster
          <input
            className="mt-1 w-full rounded-md border bg-background px-3 py-2"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Jaleco feminino"
            required
          />
        </label>
        <label className="block text-sm">
          URL-alvo existente ou proposta
          <input
            className="mt-1 w-full rounded-md border bg-background px-3 py-2"
            value={targetUrl}
            onChange={(event) => setTargetUrl(event.target.value)}
            placeholder="https://..."
          />
        </label>
        <label className="block text-sm">
          Palavras-chave, uma por linha
          <textarea
            className="mt-1 min-h-24 w-full rounded-md border bg-background px-3 py-2"
            value={keywordText}
            onChange={(event) => setKeywordText(event.target.value)}
            placeholder="jaleco feminino&#10;scrub feminino"
            required
          />
        </label>
        <Button
          disabled={add.isPending || overview.setup.clusters.length >= 10}
          type="submit"
        >
          Salvar cluster
        </Button>
        {add.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {add.error.message}
          </p>
        ) : null}
        {remove.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {remove.error.message}
          </p>
        ) : null}
      </form>
    </div>
  );
}

export function CompetitiveSetup({
  projectId,
  overview,
  refresh,
}: {
  projectId: string;
  overview: Overview;
  refresh: () => void;
}) {
  return (
    <section
      className="grid gap-6 lg:grid-cols-2"
      aria-label="Configuração do mercado"
    >
      <RivalSetup projectId={projectId} overview={overview} refresh={refresh} />
      <ClusterSetup
        projectId={projectId}
        overview={overview}
        refresh={refresh}
      />
    </section>
  );
}
