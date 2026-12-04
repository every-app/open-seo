import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getCatalogSummary, importCatalogCsv } from "@/serverFunctions/catalog";
import { Button } from "@/client/components/ui/button";

export function CatalogPage({ projectId }: { projectId: string }) {
  const [file, setFile] = useState<File | null>(null);
  const client = useQueryClient();
  const summary = useQuery({
    queryKey: ["catalog-summary", projectId],
    queryFn: () => getCatalogSummary({ data: { projectId } }),
  });
  const upload = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error("Selecione um arquivo CSV.");
      return importCatalogCsv({
        data: { projectId, fileName: file.name, csv: await file.text() },
      });
    },
    onSuccess: () =>
      void client.invalidateQueries({
        queryKey: ["catalog-summary", projectId],
      }),
  });

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-6">
      <div>
        <h1 className="text-2xl font-semibold">Catálogo e oferta</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Importe um retrato do catálogo para relacionar oportunidades de busca
          com produtos disponíveis. O OpenSEO não altera sua loja.
        </p>
      </div>
      <section className="rounded-lg border p-5" aria-label="Importar catálogo">
        <h2 className="font-semibold">Importar CSV</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Até 1.000 linhas e 2 MB. Colunas: product_id, url, title, category,
          price, currency, availability, updated_at. Opcionais: group_id, size,
          color. Use preço como 300.00 ou 300,00 e availability como in_stock,
          out_of_stock ou preorder. As URLs devem pertencer ao domínio do
          projeto.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input
            aria-label="Arquivo CSV do catálogo"
            type="file"
            accept=".csv,text/csv"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
          <Button
            disabled={!file || upload.isPending}
            onClick={() => upload.mutate()}
          >
            {upload.isPending ? "Importando…" : "Importar catálogo"}
          </Button>
        </div>
        {upload.isError ? (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {upload.error.message}
          </p>
        ) : null}
        {upload.data ? (
          <p role="status" className="mt-3 text-sm">
            {upload.data.acceptedRows} produtos importados;{" "}
            {upload.data.rejectedRows} linhas rejeitadas.
          </p>
        ) : null}
        {upload.data?.errors.length ? (
          <ul className="mt-2 list-inside list-disc text-sm text-muted-foreground">
            {upload.data.errors.map((error) => (
              <li key={error.line}>
                Linha {error.line}: {error.reason}
              </li>
            ))}
          </ul>
        ) : null}
      </section>
      <section aria-label="Oferta por categoria">
        <h2 className="text-lg font-semibold">Oferta por categoria</h2>
        {summary.isError ? (
          <p role="alert">Não foi possível carregar o catálogo.</p>
        ) : !summary.data ? (
          <p aria-busy="true">Carregando catálogo…</p>
        ) : !summary.data.import ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Nenhum catálogo importado neste projeto.
          </p>
        ) : (
          <>
            <p className="mt-1 text-sm text-muted-foreground">
              Importação de {summary.data.import.createdAt} ·{" "}
              {summary.data.import.acceptedRows} produtos
            </p>
            <div className="mt-4 overflow-x-auto rounded-lg border">
              <table className="w-full text-left text-sm">
                <thead className="bg-muted/40">
                  <tr>
                    <th scope="col" className="p-3">
                      Categoria
                    </th>
                    <th scope="col" className="p-3">
                      Produtos
                    </th>
                    <th scope="col" className="p-3">
                      Disponíveis
                    </th>
                    <th scope="col" className="p-3">
                      Menor preço
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {summary.data.categories.map((category) => (
                    <tr key={category.category} className="border-t">
                      <td className="p-3">{category.category}</td>
                      <td className="p-3 tabular-nums">{category.items}</td>
                      <td className="p-3 tabular-nums">{category.available}</td>
                      <td className="p-3 tabular-nums">
                        {new Intl.NumberFormat("pt-BR", {
                          style: "currency",
                          currency: category.currency,
                        }).format(category.startingPriceCents / 100)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
