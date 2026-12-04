# PRD — SEO conectado ao catálogo, variantes, concorrentes e resultado

**Status:** proposta para revisão · **Data:** 4 dez. 2026 · **Projeto piloto:** Jaleca (`jaleca.com.br`) · **Documentos relacionados:** [inteligência competitiva](./PRD-inteligencia-competitiva-jaleca.md) e [dashboards e relatórios dinâmicos](./PRD-dashboards-relatorios-dinamicos-jaleca.md).

## 1. Decisão de produto

Construir uma camada de decisão para e-commerce sobre os dados de SEO existentes no OpenSEO. Ela combina demanda de busca, cobertura orgânica, catálogo, disponibilidade, dados de produto na página, desempenho comercial e movimentos dos concorrentes. A resposta principal é: **“Qual ação nesta categoria ou produto tem maior chance de gerar vendas, e como saberemos se funcionou?”**

O piloto usa a Jaleca, que vende jalecos e scrubs com variações de modelo, cor e tamanho. O desenho deve servir a outros e-commerces sem codificar regras específicas de jalecos. O produto não edita páginas, preços, estoque, anúncios nem feeds. Ele apresenta evidência, propõe ações e acompanha resultados.

### Proposta de valor

Uma oportunidade como `scrub feminino` só recebe prioridade alta se houver página adequada, produtos vendáveis, tamanhos disponíveis e dados que indiquem valor comercial. Uma queda de cliques deve ser contextualizada por estoque, preço, SERP e mudanças dos concorrentes. Variantes legítimas não podem ser confundidas com canibalização.

### Escopo deste PRD

1. **Demanda × Oferta × Resultado:** catálogo e priorização comercial de oportunidades SEO.
2. **Integridade de variantes e presença no Google:** URLs, schema, feed e Merchant Center quando conectado.
3. **Radar de concorrentes:** mudanças verificáveis em páginas e SERPs selecionadas.
4. **Calendário e medição de impacto:** sazonalidade, intervenções, antes/depois e fatores de confusão.

O hub multirrival de Keyword Gap e a detecção geral de canibalização pertencem ao PRD relacionado. Este documento especifica como essas saídas se ligam a produtos e receita.

## 2. Usuários, decisões e limites

| Persona | Decisão | Evidência mínima |
|---|---|---|
| Dono/gestor da Jaleca | Investir em conteúdo, sortimento ou correção técnica? | Demanda, oferta disponível e resultado comercial próprio |
| Analista SEO | Qual URL deve responder à consulta? | Intenção, SERP, GSC, página e variantes |
| Gestor de catálogo | Quais tamanhos, cores ou linhas limitam a oportunidade? | Estoque por variante, grupo de produto e demanda |
| Marketing | A queda veio de rival, promoção, sazonalidade ou problema interno? | Linha do tempo de posições, páginas, catálogo e ações |

**Não objetivos na primeira entrega:** estimar faturamento real de concorrente, trocar preços automaticamente, publicar conteúdo, gerenciar anúncios, enviar mensagens a rivais, afirmar causalidade de uma ação SEO sem controle adequado ou integrar todo ERP/loja do mercado.

## 3. Situação atual e dependências

O OpenSEO já possui pesquisa de keywords, SERPs, auditoria, rastreamento de posição, GSC, GA4 e relatório de e-commerce no MCP. O projeto Jaleca está cadastrado, mas o contexto consultado não tinha concorrentes ou páginas-chave salvos; o registro de pesquisa de novembro informava GSC não conectado naquele momento. O código atual tem credencial Shopify para **acesso do crawler**; isso não é uma integração de catálogo. Nenhum conector de catálogo ou Merchant Center foi identificado no repositório inspecionado. O produto deve funcionar com importação CSV antes de depender de novas conexões OAuth ou APIs de loja.

**Fontes, em ordem de confiança para cada pergunta:**

| Pergunta | Fonte preferida | Alternativa | Limite |
|---|---|---|---|
| O que o Google mostrou/recebeu cliques? | GSC do projeto | SERP/rank tracker | GSC agrega e omite consultas; SERP é uma observação pontual |
| O que vendeu após visita orgânica? | GA4 do projeto | CSV de pedidos agregado | Atribuição e instrumentação precisam de validação |
| O que está à venda e com qual preço? | Feed/loja autenticada | CSV de catálogo | Snapshot pode ficar obsoleto |
| O que a página declara? | Crawl HTML e schema | Renderização, se necessária | Bloqueio/rate limit reduz cobertura |
| O que aparece em Shopping? | Merchant Center próprio, se autorizado | SERP pública | Aprovação não garante visibilidade |
| O que o rival fez? | Página pública + SERP coletadas e datadas | Snapshot anterior | Preço/estoque público não revela vendas |

## 4. Fluxos e telas

### 4.1 Primeira configuração

No projeto, o usuário abre **SEO para e-commerce**. A tela mostra conexões GSC e GA4, oferta de importação CSV de catálogo, cobertura por domínio, mercado e data da última atualização. O usuário associa URLs de categoria/coleção e produtos a grupos de catálogo; o sistema sugere correspondências por URL e nome, mas pede revisão para colisões. A interface não cria automaticamente páginas ou canonicals.

**CSV mínimo:** `product_id`, `group_id` (opcional), `url`, `title`, `category`, `price`, `currency`, `availability`, `updated_at`. **Opcionais:** `sku`, `gtin`, `brand`, `size`, `color`, `stock_quantity`, `margin_band`, `shipping_cost`, `image_url`, `sale_price`. `stock_quantity` e margem podem ser omitidos; nesse caso o sistema não usa afirmações numéricas sobre grade/margem. Upload confirma número de linhas, rejeições, duplicatas e mapeamento de colunas antes de salvar. Não guardar dados pessoais de pedidos.

**Futuras fontes:** integração read-only com plataforma de loja ou feed Merchant Center. A escolha do conector deve ser guiada pelo ambiente real da Jaleca; não presumir Shopify, WooCommerce ou plataforma própria a partir do suporte atual do crawler.

### 4.2 Painel Demanda × Oferta × Resultado

Uma linha por cluster e URL principal mostra: buscas/volume e sazonalidade, impressões/cliques/CTR/posição GSC, posição SERP, famílias de produtos ativas, proporção de variantes disponíveis, conversão/receita GA4 e melhor ação. A métrica de oferta usa **variantes relevantes para o cluster**: em `jaleco feminino plus size`, falta de tamanho grande pesa mais que falta de cor secundária; em `scrub azul marinho`, disponibilidade dessa cor é essencial. A regra depende de mapeamento explícito entre termo, atributo e variantes.

**Estados de ação:** `captar demanda`, `melhorar CTR`, `corrigir página`, `repor oferta`, `ampliar sortimento`, `corrigir dados do produto`, `investigar`, `sem ação`. Cada estado exibe motivo e dados de suporte. Estoque baixo nunca gera automaticamente sugestão de nova página. A ausência de GA4 não bloqueia análise SEO; retira apenas pontuação financeira.

### 4.3 Página da família de produto

Mostra parent/group, URLs, SKUs, tamanhos e cores, preço/estoque da fonte, canonical declarado e escolhido pelo Google quando GSC fornecer, JSON-LD `Product`, `Offer` e `ProductGroup`, status de indexação e Merchant Center se conectado. Divergências são exibidas por campo e URL. O usuário marca a estratégia esperada: variantes em uma página, variantes com URLs próprias, ou híbrida. A validação aplica a regra escolhida e as exigências atuais do Google; não recomenda canonical único por padrão.

### 4.4 Radar de concorrentes

O usuário escolhe até cinco domínios e até 20 clusters/páginas por monitoramento. O sistema registra snapshot inicial e observa mudanças em SERP, URL vencedora, title/H1, coleção nova, preço público, disponibilidade pública, frete anunciado e schema quando esses campos forem acessíveis. Alertas exigem diferença persistente ou confirmação por segunda fonte. O painel separa “mudança de rival observada” de “possível explicação para a queda da Jaleca”. Uma mudança de preço não prova que ela causou perda de posição.

### 4.5 Calendário e registro de intervenções

Uma linha do tempo reúne mudanças de conteúdo, canonical/schema, preço/estoque próprio, promoções, publicações de concorrentes e movimentos de ranking. O usuário pode registrar uma ação com URL, data, responsável, descrição e objetivo. O calendário de demanda mostra séries mensais de keyword/GSC, com eventos comerciais configuráveis como hipóteses. Datas de formatura, volta às aulas e campanhas de saúde são exemplos para o piloto, não picos presumidos sem dados.

### 4.6 Resultado após a ação

A página de intervenção compara janela anterior de 28 dias com 28 e 56 dias após estabilização da indexação, quando houver dados. Mostra cliques, impressões, CTR, posições, sessões orgânicas, compras e receita por landing page, além de estoque, preço e promoção no período. Permite escolher grupo de comparação com cluster parecido sem intervenção; se não houver, mostra comparação simples com confiança menor. Exibe “resultado observado” e “fatores que podem explicar” em campos distintos. Não usar “incremento causado” sem método experimental adequado.

## 5. Regras de decisão e cálculos

### 5.1 Elegibilidade comercial

`eligible = page_indexable AND relevant_products > 0 AND essential_variants_available`. A última condição pode ser `unknown`; `unknown` não vira `false`. Uma categoria com muitos produtos indisponíveis recebe alerta de oferta. Produto descontinuado e sem equivalente é excluído de projeções. Página informativa pode continuar elegível para demanda informacional sem produto direto.

### 5.2 Priorização

Pontuação transparente por componentes: `demanda × lacuna de visibilidade × prontidão de oferta × valor comercial × confiança ÷ esforço`. Normalizar cada fator entre 0 e 1, mas mostrar valores originais. `valor comercial` usa receita e conversão próprias quando há amostra suficiente; margem, se informada, muda a ordenação e aparece como dado privado. Sem margem ou GA4, usar classes qualitativas e não estimativa de reais. Considerar estoque, preço, frete e sazonalidade. Ao comparar keywords do mesmo cluster, não somar todos os volumes como se fossem buscas únicas.

### 5.3 Alertas

- **Divergência de produto:** preço, disponibilidade ou ID divergem entre CSV/feed, HTML/schema e Merchant Center; apresentar fonte, valor e timestamp.
- **Perda de cobertura:** página comercial perde indexação, produtos elegíveis ou tamanhos essenciais.
- **Mudança competitiva:** rival muda URL principal, entra em top 10 ou altera página comercial relevante; exigir duas observações comparáveis.
- **Mudança de demanda:** variação fora da faixa sazonal esperada com cobertura suficiente; nunca inferir demanda a partir de uma única SERP.

Alertas semelhantes são agrupados por cluster/URL, com limite de frequência e opção de silenciar. Sem fonte atualizada, usar `dados insuficientes`, não alerta negativo.

### 5.4 Integridade de variantes

Classificar cada família em `válida`, `atenção`, `erro verificável`, `inconclusiva`. Verificar IDs de produto/grupo, vínculo entre variantes, URL de pré-seleção quando aplicável, canonical, dados `Product`/`Offer`/`ProductGroup`, disponibilidade, preço e imagem. Categoria com múltiplos produtos não deve ser avaliada pelas regras de rich result de um produto único. Diferenciar conflito entre duas páginas que disputam a mesma intenção de variantes legítimas do mesmo produto.

## 6. Modelo de dados e contratos

Entidades novas, com relações explícitas e escopo por organização/projeto:

| Entidade | Campos essenciais | Retenção/observação |
|---|---|---|
| `catalog_source` | tipo, projeto, credencial referenciada, último sync, status | Credenciais nunca em tabelas de análise |
| `catalog_import` | fonte, hash, timestamp, linhas válidas/rejeitadas | Histórico de importação auditável |
| `product_group` | ID externo, categoria, marca, URL principal | Grupo pode existir sem variantes detalhadas |
| `product_variant` | ID externo, grupo, SKU, atributos, URL, preço, disponibilidade | Snapshot separado do cadastro estável |
| `catalog_snapshot` | import, variante, preço, disponibilidade, data | Não sobrescrever histórico |
| `page_product_match` | URL, grupo/variante, confiança, confirmação | Colisões revisadas pelo usuário |
| `variant_check` | URL, regra, fonte, esperado, observado, status | Versão da regra registrada |
| `competitor_watch` | domínio, cluster, URL, frequência, ativo | Apenas páginas públicas |
| `competitor_snapshot` | watch, URL, campos públicos, hash, data, cobertura | Sem reprodução integral desnecessária da página |
| `market_event` | cluster, data, tipo, fonte, intensidade | Evento não equivale a causalidade |
| `seo_intervention` | URL/cluster, tipo, data, responsável, objetivo, estado | Ação registrada pelo usuário |
| `impact_readout` | intervenção, janelas, métricas, fatores de confusão, método | Snapshot imutável e recalculável em nova versão |

**Pipeline:** importação/consulta → validação Zod → normalização de IDs, URLs e moeda → snapshots → correspondência página/produto → joins com GSC/GA4/auditoria/ranking → regras de decisão → recomendações e relatórios. Backend segue server function → service → repository; persistência compatível com SQLite e Postgres. Separar dados próprios de dados públicos de rival. URLs externas passam pelas regras de SSRF, robots e limites do crawler existentes.

## 7. Experiência, permissões e custos

O fluxo funciona em modo reduzido sem GSC, GA4 ou catálogo; cada ausência retira análises específicas e é indicada na tela. O usuário pode corrigir correspondências e classificações automáticas. Filtros por categoria, cluster, URL, tipo de página, dispositivo, data e status. Exportação CSV/relatório inclui fonte, data, escopo, cobertura e legenda de estimativa. Diferenciar visualmente `observado`, `estimado`, `inferido` e `desconhecido`, com texto além de cor.

Dados de margem e vendas são visíveis apenas a membros com acesso autorizado ao projeto e ao módulo comercial; exportações herdam essas permissões. Importações não contêm nome, e-mail ou telefone de comprador. Excluir fonte remove acesso futuro, com política de retenção para snapshots já usados em relatórios. Coletas pagas mostram estimativa e teto antes de executar; monitoramento recorrente requer limite periódico e controles de pausa. Primeiro release pode operar com CSV manual e coleta pontual, evitando custo recorrente inesperado.

## 8. Fases de entrega

| Fase | Entrega | Dependência | Saída verificável |
|---|---|---|---|
| 0 — pesquisa de integração | Confirmar plataforma da Jaleca, feed disponível, GA4/GSC e Merchant Center; amostrar 20 produtos e 5 famílias | Acesso fornecido pelo proprietário | Mapa de campos, qualidade e cobertura |
| 1 — catálogo via CSV | Importação, matching, snapshots, Demanda × Oferta × Resultado | PRD competitivo: clusters e URL-alvo; GA4/GSC opcionais | Ações comerciais explicáveis por cluster |
| 2 — variantes | Auditoria de URLs/schema/HTML/feed e tela de família | Crawl e catálogo | Casos verificáveis separados de hipóteses |
| 3 — radar | Watchlist, snapshots públicos, comparação e alertas | Concorrentes confirmados e limites de coleta | Mudanças relevantes com evidência datada |
| 4 — impacto | Intervenções, calendário, comparações 28/56 dias | GSC/GA4 e histórico suficientes | Resultado observado e fatores de confusão |
| 5 — conectores | Loja e Merchant Center read-only, se retorno justificar | Avaliação de API, permissão e custo | Redução de importação manual e dados mais atuais |

**Critério de avanço:** qualidade de correspondência URL↔produto, uso semanal das recomendações e taxa de ações úteis. Não avançar só porque uma integração existe.

## 9. Critérios de aceite

1. Um CSV com 20 produtos e variantes é importado com relatório de válidos, rejeitados e duplicados; erro em uma linha não descarta as outras.
2. `scrub feminino` mostra demanda, URL-alvo, oferta disponível e resultado orgânico/comercial conforme conexões existentes; cada valor tem fonte e data.
3. Uma coleção sem tamanhos essenciais disponíveis recebe ação `repor oferta` e não recebe projeção financeira de ganho por SEO.
4. Uma variante legítima de cor/tamanho não é rotulada como canibalização sem evidência de intenção concorrente; uma divergência de preço entre schema e feed aponta valores e URLs.
5. O radar mostra mudança de URL/title/preço de rival apenas quando a captura é comparável e atribui confiança; falha de crawler é `sem dados`.
6. Uma intervenção registrada pode ser avaliada após 28/56 dias com cliques GSC e compras GA4, quando conectados, e assinala promoções/estoque como possíveis fatores de confusão.
7. Sem GA4, GSC ou catálogo, o painel permanece útil e marca métricas indisponíveis sem inventar zero, receita ou conversões.
8. Membro sem permissão comercial não vê margem nem em tela, MCP, relatório ou exportação.
9. Todo monitoramento recorrente pode ser pausado e tem orçamento máximo visível; ultrapassar o limite impede nova coleta.

## 10. Riscos e decisões pendentes

- **Plataforma da Jaleca:** confirmar origem e formato do catálogo antes de escolher conector. A credencial Shopify de crawler existente não autoriza leitura de produtos/estoque da loja.
- **GA4:** validar eventos de compra, moeda, receita e atribuição antes de pontuar oportunidade financeira. Dados agregados de landing page não equivalem a margem por SKU.
- **Merchant Center:** conexão read-only e escopos de OAuth precisam ser definidos separadamente; o primeiro release não depende dela.
- **Preço de concorrente:** variações por região, promoção e sessão podem tornar snapshots incomparáveis. Mostrar contexto da captura e evitar alerta falso.
- **Estoque e sazonalidade:** snapshots semanais podem perder ruptura curta; frequência depende do conector e do custo. Calendário editorial não substitui série histórica.
- **Privacidade:** margem é dado sensível do negócio; revisar roles e exports antes de disponibilizar o módulo.
- **Canibalização:** decisão sobre canonical depende do desenho real das variantes e da intenção de busca; intervenção automática está fora do escopo.

## 11. Fontes

**Código OpenSEO inspecionado em 4 dez. 2026:** `src/server/mcp/tools/google-analytics-tools.ts`, `src/server/mcp/tools/search-console-tools.ts`, `src/server/lib/audit/`, `src/db/project-context.schema.ts`, `src/db/app.schema.ts` e rotas do projeto. **Documentação do produto:** [GSC e GA4](https://openseo.so/docs/google-integrations), [auditoria](https://openseo.so/docs/site-audits), [MCP](https://openseo.so/docs/mcp-tools).

**Regras externas:** [merchant listings e Product/Offer](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing), [ProductGroup e variantes](https://developers.google.com/search/docs/appearance/structured-data/product-variants), [estrutura de URLs de e-commerce](https://developers.google.com/search/docs/specialty/ecommerce/designing-a-url-structure-for-ecommerce-sites), [especificação de dados de produto](https://support.google.com/merchants/answer/7052112) e [visibilidade no Merchant Center](https://support.google.com/merchants/answer/16488801). Conferir essas regras na implementação, pois o Google as atualiza.
