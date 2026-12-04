# PRD mestre — Plataforma de inteligência SEO e e-commerce para a Jaleca

**Estado:** pronto para decomposição e implementação · **Data:** 4 dez. 2026 · **Repositório:** `open-seo` · **Piloto:** `jaleca.com.br` · **Mercado inicial:** Google Brasil, português, mobile.

> Este é o documento único para entregar a uma IA implementadora. Ele consolida os pedidos de análise das lacunas frente à Semrush, concorrentes, canibalização, catálogo, variantes, radar, calendário, dashboards e relatórios dinâmicos. Os três PRDs anteriores ficam como material de pesquisa, mas não são pré-requisito para entender o escopo abaixo.

## 1. Produto a construir

Criar no OpenSEO um fluxo completo de **descobrir → priorizar → executar → medir** oportunidades de crescimento orgânico para e-commerce. A primeira aplicação é a Jaleca, que vende jalecos e scrubs em variações de modelo, cor e tamanho. O produto deve responder:

1. Quem disputa as buscas comerciais da Jaleca e quais páginas vencem?
2. Quais keywords e temas os concorrentes cobrem melhor, e qual URL da Jaleca deve responder?
3. Há canibalização real entre URLs próprias ou apenas variações legítimas de produto/intenção?
4. A Jaleca tem produtos, tamanhos e condições comerciais para aproveitar essa demanda?
5. Que mudança deve ser feita primeiro e qual evidência sustenta a escolha?
6. Depois da mudança, o que melhorou em busca, tráfego e pedidos?
7. Como acompanhar tudo em dashboards e relatórios recorrentes, filtráveis e compartilháveis?

**Princípio de produto:** cada recomendação deve ter página/cluster, evidência, fonte, data, confiança, ação, responsável e métrica de acompanhamento. Não apresentar métricas estimadas de rival como vendas observadas. “Canalização” foi interpretada como **canibalização de palavras-chave**; análise entre canais orgânico/Shopping/pago também está incluída nas fases posteriores.

## 2. Contexto e estado inicial

O OpenSEO já oferece pesquisa de keywords, SERPs, keywords ranqueadas por domínio/URL, descoberta de concorrentes por cesta de consultas, visão de domínio, backlinks, auditoria técnica, rank tracking, GSC, GA4, SEO local, visibilidade em IA, dashboard fixo e relatórios HTML/PDF criados por agente. O comparador público de concorrentes já possui um gap simples de um rival. Reusar essas capacidades. As lacunas principais são análise multirrival persistente, classificação de canibalização, conexão com catálogo, widgets configuráveis, relatórios dinâmicos com versões e ciclo de medição de ações.

O projeto Jaleca já existe no OpenSEO. O contexto consultado tinha objetivo de captar consultas orgânicas de compra, com temas como `jaleco feminino`, `jaleco odontologia`, `jaleco personalizado`, `scrub feminino` e `jaleco masculino`; não havia concorrentes ou URLs-chave salvos. Um registro de novembro de 2026 dizia que GSC não estava conectado naquele momento. **A implementação não deve pressupor que esse estado ainda seja o atual**: ler conexões e contexto no início do piloto.

A própria Jaleca cita Dra Cherie, JalecoBrasil, Rei dos Jalecos, Jaleco Online e JalecoChic. Esses nomes são candidatos, não ranking validado. Confirmar domínio e classe antes de comparar. Dental Speed e marketplaces podem aparecer nas SERPs, mas devem ser rotulados como revendedores/marketplaces, não como fabricantes diretos.

### 2.1 Referência Semrush e decisão de paridade

| Família da Semrush | Estado OpenSEO | Entrega proposta |
|---|---|---|
| Organic Research e Keyword Gap | Dados disponíveis em ferramentas/skill e comparador público; fluxo fragmentado | Hub de concorrentes e gap multirrival por cluster/URL |
| Position Tracking e canibalização | Rastreamento e URLs existem; sem diagnóstico dedicado | Casos classificados com série, evidência e ação |
| Site Audit e On Page SEO Checker | Auditoria técnica existe; ideias URL×keyword são limitadas | Página de oportunidade conectando SERP, GSC, audit e catálogo |
| Backlink Analytics/Gap | Perfil existe; comparação de prospects não consolidada | Matriz Backlink Gap e oportunidades qualificadas |
| PLA/Shopping e Advertising Research | Sem módulo específico equivalente | Shopping/ads após validar cobertura Brasil e fonte |
| Traffic/Market Analytics | Orgânico estimado e GA4 próprio | Benchmark por cesta; multicanal de rivais só com fonte licenciada |
| Local, IA e conteúdo | Recursos e skills já existem | Widgets integrados; novos fluxos apenas quando agregam decisão |
| SEO Dashboard e My Reports | Dashboard fixo e HTML/PDF de agente, sem builder/histórico | Dashboards editáveis, widgets, filtros, edições imutáveis e agenda |

Não buscar paridade integral com Social, PR, display, vídeo ou gestão de anúncios na primeira entrega. O foco é decisão SEO que pode aumentar vendas da Jaleca.

## 3. Usuários, objetivos e métricas

**Personas:** proprietário/gestor da Jaleca, analista SEO, gestor de catálogo, marketing e agência. **Objetivo primário:** reduzir tempo entre “queda/oportunidade detectada” e “ação com URL e justificativa”. **Objetivo de negócio:** aumentar cliques não marca e pedidos de landing pages orgânicas, respeitando estoque, margem e sazonalidade.

**Métricas de adoção:** tempo até primeira recomendação com evidência (<10 min com dados prontos), visões/relatórios abertos por semana, percentual de recomendações aceitas e concluídas, percentual de decisões com follow-up em 28/56 dias. **Métricas de resultado:** cliques/impressões/CTR/posição GSC por cluster; sessões, compras e receita GA4 por landing page; disponibilidade de produtos relevantes; casos de canibalização resolvidos; cobertura de termos comerciais frente aos rivais. **Guardrails:** 100% dos KPIs com fonte e período; nenhum “zero” inventado para dado ausente; nenhuma projeção financeira sem base de conversão/estoque.

## 4. Escopo e fases do produto

| Fase | Valor entregue | Dependências |
|---|---|
| **0. Fundação** | Catálogo de métricas, escopo de projeto, fontes, cobertura, custo e snapshots | Capacidades existentes |
| **1. Dashboard e concorrência** | Painéis iniciais, matriz multirrival, Keyword Gap, oportunidades e drill-down | Fase 0; GSC opcional |
| **2. Canibalização e ações** | Classificação de conflitos, decisão de URL principal, registro de intervenção | Fase 1; GSC melhora confiança |
| **3. Catálogo e variantes** | CSV de produtos, Demanda × Oferta × Resultado, checagem de variantes e schema | Fases 1–2; feed/CSV |
| **4. Relatórios e medição** | Builder de widgets, edições históricas, PDF/CSV, calendário e follow-up | Fases 0–3; GA4 para receita |
| **5. Radar e automação** | Monitor de rivais, alertas, agendas e entrega opt-in | Snapshots, orçamento e permissão |
| **6. Extensões** | Merchant Center, Shopping/ads, conectores de loja e multicanal | Validação de dados, APIs e retorno |

Cada fase deve ser utilizável ao ser entregue; não bloquear dashboards e concorrência por falta de integração de catálogo. Funcionar em modo reduzido sem GSC/GA4, com limites claros.

## 5. Jornadas e requisitos funcionais

### RF-01 — Configuração do mercado, concorrentes e clusters

No projeto, escolher país/idioma/dispositivo e definir cesta de 5–10 clusters comerciais. Sugerir concorrentes por sobreposição de SERP e lista manual. Confirmar tipo `marca direta`, `revendedor/marketplace`, `publisher` ou `outro`, com motivo da sugestão. Vincular uma URL-alvo por cluster, existente ou proposta, e guardar histórico de decisões. A Jaleca inicia com as cinco famílias citadas na seção 2, sujeitas à pesquisa. Páginas propostas devem ser rotuladas como propostas; não criá-las no site.

**Aceite:** até quatro rivais confirmados podem ser comparados à Jaleca na mesma cesta, com domínio e tipo visíveis. Um marketplace nunca é chamado de marca direta automaticamente.

### RF-02 — Matriz de concorrentes e Keyword Gap

Mostrar por cluster e keyword: Jaleca e rivais, posição, URL, tipo de página, intenção, volume, dificuldade, SERP feature, data e fonte. Estados `missing`, `weak` (Jaleca ≥5 posições abaixo do melhor rival), `shared`, `strong`, `unique`; `missing` significa ausente na profundidade pesquisada, não ausência absoluta no Google. Filtros por marca/não marca, categoria, intenção, país, dispositivo, período e concorrente. Exportação com os mesmos filtros. Comparação de URL/subpasta quando a fonte permitir; marcar não suportado quando não permitir.

Oportunidades sugerem `melhorar URL`, `criar categoria/coleção`, `criar guia`, `resolver oferta` ou `não atuar`, com evidência. Não criar nova página se uma coleção existente satisfaz a intenção. Priorização mostra componentes: demanda ajustada, lacuna, chance de ganho, valor comercial, prontidão de oferta, confiança e esforço. Evitar soma ingênua de volumes de sinônimos.

**Aceite:** `scrub feminino` pode ser aberto do cluster até a SERP e às URLs específicas; cada linha explica por que foi classificada e qual URL da Jaleca deve receber a ação.

### RF-03 — Canibalização e papel das URLs

Juntar GSC `query,page` (90 dias quando conectado), ranking/URL histórica, SERP e inventário de páginas. Gerar candidato quando duas ou mais URLs próprias recebem impressões ou aparecem para mesma consulta/cluster. Classificar `provável conflito`, `sobreposição legítima`, `duplicação técnica`, `inconclusivo`. Critérios de conflito: intenção e família de páginas equivalentes, indexabilidade, alternância de vencedora em observações comparáveis e divisão material de sinais. Categoria+produto ou variantes úteis podem ser legítimos. Mostrar URLs, consultas, série, cliques/impressões, canonical declarado/escolhido, confiança e ação proposta.

Ações permitidas como recomendação: definir URL principal, ajustar links internos/âncoras, title/H1, conteúdo, canonical ou consolidar/redirecionar quando apropriado. Nunca aplicar automaticamente. `canonical` não é solução universal. Sem GSC, usar hipótese baseada em SERP/rank tracker e indicar ausência de cliques observados.

**Aceite:** o sistema distingue uma categoria `/jaleco-feminino` que compete com `/categoria/jalecos-femininos` de uma página de produto que complementa uma categoria; mostra por que tomou a decisão e permite revisão humana.

### RF-04 — Página de oportunidade SEO

Por URL, unir consulta/cluster, SERP, GSC, GA4, indexação, audit, backlinks, intenção, schema e recomendações. Para categorias da Jaleca, verificar paginação, filtros, links internos e páginas de produto. Para produtos, conferir dados `Product`/`Offer` e variantes. Exibir concorrentes vencedores e o que foi observado, sem afirmar que tamanho de texto ou quantidade de backlinks por si só causa ranking. Cada recomendação tem estado `nova`, `aceita`, `em andamento`, `concluída`, `descartada` e responsável opcional.

**Aceite:** usuário abre uma URL e vê uma única visão das evidências, decisão e modo de acompanhar depois, sem precisar cruzar quatro exports.

### RF-05 — Catálogo: Demanda × Oferta × Resultado

MVP com importação CSV validada, read-only: `product_id`, `url`, `title`, `category`, `price`, `currency`, `availability`, `updated_at`; opcionais `group_id`, `sku`, `gtin`, `size`, `color`, `stock_quantity`, `margin_band`, `shipping_cost`, `sale_price`, `image_url`. Mostrar preview, mapeamento, duplicatas, rejeições e data. Associar produto/variante a URL e cluster, com revisão de colisões. Conectores de loja/Merchant Center são extensão, não dependência do MVP. Credencial Shopify hoje usada para crawler não é autorização de catálogo.

Painel por categoria/cluster: demanda e GSC, URL-alvo, produtos ativos, variantes relevantes disponíveis, sessões/compras/receita GA4, status e melhor ação. Se `jaleco feminino plus size` não possui tamanhos relevantes, priorizar `repor oferta` ou `ampliar sortimento`; não sugerir texto como solução principal. Estoque e margem ausentes ficam `desconhecido`, não zero. Não armazenar dados pessoais de clientes.

**Aceite:** importação parcial não perde linhas válidas; o painel bloqueia projeção financeira para família sem oferta relevante ou sem conversão confiável.

### RF-06 — Integridade de variantes, schema e Merchant Center

Por família de produto, mostrar group/SKU, URLs, estratégia declarada (uma página, URLs próprias ou híbrida), canonical, indexabilidade, HTML, JSON-LD `Product`/`Offer`/`ProductGroup`, preço, disponibilidade e imagem. Comparar dados da página com CSV/feed e Merchant Center quando houver conexão autorizada. Classificar `válida`, `atenção`, `erro verificável`, `inconclusiva`, com regra e fonte. Não aplicar regra de rich result de produto único a uma categoria. Não exigir canonical único para famílias multipágina; respeitar os desenhos documentados pelo Google.

**Aceite:** uma divergência de preço entre página e feed mostra os dois valores e timestamps; variante legítima não vira caso de canibalização sem evidência de competição de intenção.

### RF-07 — Backlink Gap e radar de concorrentes

Backlink Gap: matriz de referring domains que linkam rivais e não Jaleca, página de origem/destino, relevância, tipo de oportunidade e status de prospecção. Não automatizar contato. Radar: watchlist de até cinco rivais e 20 clusters/páginas por monitoramento inicial; snapshots públicos de URL vencedora, title/H1, coleção, preço público, frete anunciado, disponibilidade pública, schema e posição quando acessíveis. Alertar mudança relevante após duas observações comparáveis ou fonte confiável. Falha de crawl é `sem dados`, não desaparecimento do rival. Mudança de rival pode explicar hipótese, nunca provar causa da queda.

**Aceite:** alerta tem URL, campo antes/depois, data, fonte, cobertura e confiança; pode ser pausado e não gera spam de alertas repetidos.

### RF-08 — Dashboards configuráveis

Manter o dashboard atual e criar área de dashboards salvos. Modelos iniciais: **Resumo executivo**, **SEO e conteúdo**, **Concorrentes**, **Catálogo e Shopping**, **Unidades locais** (quando configuradas). Criar/duplicar visão, adicionar/remover/ordenar/redimensionar widgets em grade, salvar filtros padrão e escopo. Filtros globais: período/comparação, país, dispositivo, tipo de busca, categoria, cluster, URL/prefixo e concorrente. Um widget incompatível com filtro indica escopo próprio ou fica indisponível; nunca aplica filtro parcialmente em silêncio. URL com filtros temporários é compartilhável internamente sem alterar visão salva.

Cada widget mostra definição, unidade, fonte, coleta, período efetivo, cobertura, estado de erro e drill-down. Gráficos possuem tabela acessível. Abrir/filtrar dashboard não dispara pesquisa paga. Carregar resumo primeiro; detalhes sob demanda. Widgets iniciais: GSC cliques/impressões/CTR/posição, ganhos/perdas por query/URL, GA4 sessões/compras/receita, rank distribution, audit issues, backlinks, concorrentes, Keyword Gap, canibalização, demanda×oferta, variantes, intervenções e IA/local. Widgets que dependem de fases futuras entram depois.

**Aceite:** filtro `scrub feminino`/mobile/Brasil/28 dias altera apenas widgets compatíveis; clique em queda de cliques chega a queries/URLs já filtradas em até três interações. Sem conexão, mostrar ausência com próxima ação.

### RF-09 — Relatórios dinâmicos e históricos

Dois conceitos: **visão dinâmica** (layout salvo, leitura dos dados atuais com filtros e timestamp) e **edição publicada** (snapshot imutável dos números, fontes, filtros, definições e texto). Criar relatório por dashboard/modelo ou em branco, ordenar widgets, adicionar texto/narrativa, logo e cores legíveis, prévia desktop/mobile/PDF. Exportar PDF e CSV com metodologia. Edição antiga permanece acessível mesmo que dashboard/template/fonte mude. Relatórios HTML gerados por agente existentes continuam acessíveis; não reescrevê-los automaticamente nem apresentá-los como dinâmicos.

Modelos: fechamento mensal, SEO/receita por categoria, benchmark de rivais, auditoria, canibalização e IA. Resumo narrativo opcional em três blocos: o que mudou, evidência e próxima ação; cada afirmação deve apontar widget/fonte/período e ser revisável antes de publicar. Links internos respeitam permissão; link público é opt-in com prévia dos campos expostos. Margem nunca entra em compartilhamento público por padrão.

Agenda diária/semanal/mensal gera **nova edição** com timezone, período e teto de custo. Envio por e-mail é configuração separada, com destinatários explícitos e prévia; sem autorização não enviar. Retry idempotente evita duplicação. Relatório parcial identifica fontes falhas. Refresh pago só ocorre após estimativa e limite aprovado, inclusive em agenda.

**Aceite:** edição de dezembro preserva valores ao abrir em janeiro; PDF corresponde à edição; fonte indisponível não derruba relatório; abrir visão dinâmica não consome créditos.

### RF-10 — Calendário, intervenções e impacto

Calendário por cluster com série mensal de demanda/GSC e eventos configuráveis (formaturas, volta às aulas, campanhas da Jaleca) tratados como hipóteses até validação. Registrar intervenção com URL/cluster, tipo, data, responsável, objetivo e baseline. Comparar 28 dias antes e 28/56 dias depois quando houver dados completos: GSC, GA4, rank, estoque/preço/promoção e mudanças de SERP. Permitir grupo de comparação sem intervenção quando disponível. Distinguir `resultado observado` de `causa provável`; não declarar uplift causal sem método adequado.

**Aceite:** uma ação concluída exibe antes/depois, cobertura, fatores de confusão e próxima reavaliação. Sem GA4, mede busca, mas não inventa vendas.

## 6. Contratos de métricas e qualidade de dados

Criar catálogo tipado de métricas: `id`, nome, descrição, unidade, fonte, granularidade, dimensões/filtros suportados, agregação, timezone, atraso, comparação válida, permissão, custo de leitura e rota de drill-down. Widgets persistem configuração validada e versão do contrato. Exemplos: `gsc.clicks` soma, `gsc.ctr` cliques/impressões ponderados, `ga4.purchaseRevenue` com moeda/atribuição validadas, `rank.visibility` para cesta fixa, `catalog.availableRelevantVariants` por snapshot. Nunca somar posições ou fazer média simples de taxas.

Mostrar estados distintos: `0`, `desconhecido`, `sem conexão`, `sem coleta`, `coleta parcial`, `fora da profundidade`. GSC é dado próprio agregado com atraso; rank tracker observa mercado/dispositivo configurado; dados de domínio/concorrentes são estimativas ou snapshots públicos. Comparações históricas usam mesmo escopo. Se datas completas diferem entre widgets, indicar período efetivo; KPI combinado usa interseção de datas ou marca parcial. Snapshots registram parâmetros e versão da fórmula. CSV/relatório inclui fonte, data, cobertura e limitações.

**Pontuação transparente de oportunidade:** `demanda ajustada × lacuna × chance de ganho × prontidão de oferta × valor comercial × confiança ÷ esforço`. Mostrar fatores e origem; normalizar para ordenar, não apresentar score como promessa de tráfego. Sem GA4/margem, usar classes qualitativas. Para canibalização, severidade combina demanda, sinais divididos, confiança e valor da página. Overrides humanos preservados e rastreáveis.

## 7. Arquitetura e modelo de dados

**Reuso prioritário:** serviços e repositórios existentes de keyword, SERP, domínio, backlink, audit, rank, GSC, GA4, AI/local, projeto/contexto, dashboard e reports. O endpoint público de competitor gap é referência de consulta, não backend definitivo para análise persistente. Guardar pesquisas pagas em snapshots com origem/escopo/custo. Não depender da API Semrush para operar o fluxo.

**Backend:** TanStack server function → service → repository. Validar entradas com Zod. Persistir SQLite e Postgres com semântica equivalente. Isolar organização/projeto em toda query e mutation. Dados relacionais em tabelas, não estruturas JSON opacas para evitar joins. `metric_definition` pode ser registro versionado em código; configurações de widget armazenam apenas parâmetros validados. Cache por projeto, fonte, mercado, filtros e data. Coleta cara nunca deve ser multiplicada pelo número de widgets.

| Grupo | Entidades propostas | Relação principal |
|---|---|---|
| Pesquisa | `analysis_run`, `topic_cluster`, `cluster_keyword`, `target_page`, `ranking_observation`, `gap_finding` | Projeto → cluster → keywords/URLs → observações |
| Concorrência | `competitor`, `competitor_watch`, `competitor_snapshot`, `backlink_gap_finding` | Projeto/cluster → domínio → evidência datada |
| Decisão | `cannibalization_case`, `recommendation`, `seo_intervention`, `impact_readout`, `market_event` | Evidência → decisão → execução → medição |
| Catálogo | `catalog_source`, `catalog_import`, `product_group`, `product_variant`, `catalog_snapshot`, `page_product_match`, `variant_check` | Fonte → família/variante → URL/snapshot |
| Visualização | `dashboard`, `dashboard_widget`, `saved_view`, `report_definition`, `report_edition`, `report_schedule`, `report_delivery`, `share_grant` | Métricas → visão → edição → entrega |

Campos mínimos transversais: `id`, `projectId`, `createdAt`, `updatedAt` e, para snapshots, `observedAt`, `source`, `market`, `coverage`, `schemaVersion`. Registros sensíveis carregam classificação/permissão. Não sobrescrever snapshots históricos. Integrações autenticadas referenciam credencial segura; tokens não ficam em tabela de análise. URLs externas seguem política SSRF e crawler/robots existente. Privacidade: importar somente catálogo e métricas agregadas, sem PII de compradores.

## 8. Interface e navegação

No projeto: **Visão geral** → **Inteligência competitiva** (Concorrentes, Keyword Gap, Canibalização, Radar, Backlink Gap) → **SEO para e-commerce** (Demanda × Oferta × Resultado, Famílias/variantes) → **Dashboards** → **Relatórios** → **Ações e calendário**. Rotas e nomes finais devem respeitar navegação existente. Tabelas com busca, filtros, ordenação, paginação e exportação. Link de cada linha para dado de origem. Responsivo, teclado, leitor de tela e contraste. Estados vazios explicam próximo passo sem prometer dados não conectados. Evitar termos de implementação em fluxos para usuários finais.

## 9. Segurança, custo e operação

**Permissões:** owner/admin configura integrações e compartilhamento externo; equipe com acesso ao projeto lê dados SEO; receita/margem requer permissão comercial explícita e não aparece em link público por padrão. Export e MCP obedecem os mesmos controles. Registrar publicação, revogação, exportação e alterações de permissão.

**Créditos:** prévia antes de coleta paga, teto por execução e projeto, estimativa de agenda recorrente, cache e amostra inicial pequena. Abrir dashboard, filtrar e abrir relatório salvo não deve comprar pesquisa. Checks programados param ao atingir teto ou perder autorização. **Efeitos externos:** publicar, compartilhar publicamente, enviar e-mail, alterar serviço/loja, aplicar canonical ou fazer deploy exigem OK do usuário; criar dados locais e executar testes não exigem.

**Observabilidade:** duração/erro/cobertura por fonte, falha parcial por widget, custo por run, uso de recomendações, edições publicadas e deliveries. Falha de um rival/fonte não derruba o conjunto; reduzir cobertura e explicar. Agendas/retries idempotentes. Backfill/reprocessamento preservam versão da fórmula e histórico.

## 10. Plano executável para a IA implementadora

Executar em PRs/tarefas autocontidas, cada uma entregando UI + backend + testes de comportamento necessário. Antes de criar abstração, procurar implementação existente. Não fazer migração gigante única. Cada etapa abaixo tem dependência e saída verificável.

| ID | Dependência | Entrega de implementação | Evidência de conclusão |
|---|---|---|---|
| T01 | nenhuma | Levantamento do código, schema, provedores, rotas e permissões; ADR curta de reuso e migrações | Mapa de fontes e contratos, sem código especulativo |
| T02 | T01 | Catálogo de métricas tipadas e adaptadores GSC/GA4/rank/audit/backlinks; estados de cobertura | Agregações corretas e fonte/período/erro por métrica |
| T03 | T02 | Dashboard modelo com filtros globais, URL de filtros e drill-down | Jaleca vê resumo e navega até URL/query |
| T04 | T01 | Entidades de cluster/competitor/run e onboarding de mercado/roster/URLs | Rival confirmado e cesta persistidos |
| T05 | T04 | Matriz multirrival e Keyword Gap persistido com cache/custo | Estados de gap e export coerentes |
| T06 | T04–T05 | Casos de canibalização com GSC/tracker e revisão humana | Conflito/legítimo/inconclusivo distinguíveis |
| T07 | T02, T05–T06 | Widgets de concorrentes, gap e canibalização no dashboard | Filtros/drill-down e cobertura consistentes |
| T08 | T04 | Importação CSV de catálogo, snapshots e matching URL/produto | Linhas válidas preservadas, colisões revisadas |
| T09 | T08 | Demanda × Oferta × Resultado e auditoria de variantes/schema | Ação de oferta vs SEO; divergências com fonte |
| T10 | T02–T03 | Builder de dashboard (adicionar, ordenar, duplicar, salvar) | Visão reaberta igual à salva, sem coleta paga |
| T11 | T02–T03, T10 | Relatório por widgets, edição imutável, PDF/CSV e histórico | Edição antiga reproduzível após mudança de fonte |
| T12 | T05, T08–T09 | Radar, Backlink Gap, calendário e intervenções | Snapshot datado, ação registrada e follow-up |
| T13 | T11–T12 | Agendas com teto, geração idempotente e envio opt-in | Sem duplicação, parcial explicado, pausa funciona |
| T14 | dados validados | Merchant Center/loja/Shopping/pago conforme fase 6 | Conector autorizado, cobertura Brasil e custo conhecidos |

**Ordem de entrega sugerida:** T01–T03 formam um primeiro incremento de dashboards reais; T04–T07 fecham concorrentes/canibalização; T08–T09 ligam e-commerce; T10–T11 completam relatórios; T12–T14 automatizam e ampliam. Tarefas independentes só podem avançar em paralelo se não editarem o mesmo schema/rota sem coordenação.

### 10.1 Contrato de execução da IA

1. Ler `AGENTS.md`, este PRD e arquivos de implementação relevantes em UTF-8; conferir `git status` e preservar trabalho preexistente.
2. Para cada tarefa, registrar decisão curta sobre reuso, migração SQLite/Postgres, custo de fonte, permissão e limites. Não pedir detalhes que o repositório já responde.
3. Implementar a menor fatia vertical utilizável: schema/repository/service/server function/UI e, quando for contrato público, MCP/skill. Atualizar plugin version apenas quando as regras de `AGENTS.md` exigirem.
4. Testar invariantes relevantes em entradas públicas e consultas reais; usar `pnpm types:check`, `pnpm lint`, `pnpm test` direcionado e build/CI conforme risco da mudança. Evitar testes que apenas repetem a implementação.
5. Demonstrar cada fluxo com dados sintéticos ou ambiente autorizado; nunca tratar números fabricados como dados reais da Jaleca. Fazer checklist de acessibilidade, mobile, vazio, erro, parcial, permissão e custo.
6. Não conectar uma conta externa, iniciar agenda paga, publicar, enviar relatório, alterar a Jaleca ou fazer deploy sem autorização explícita. Entregar artefato revisável primeiro.
7. Ao fechar tarefa, informar o que mudou, como foi validado, limitações e próximo ID desbloqueado. Não marcar fase completa com critérios de aceite pendentes.

## 11. Critérios de aceite integrados

1. Usuário escolhe `jaleco feminino` e compara Jaleca com até quatro rivais confirmados no Brasil/mobile; cada posição/URL tem fonte, data e profundidade.
2. Gap classifica `missing/weak/shared/strong/unique`, sugere URL e ação, e exporta filtros idênticos aos exibidos.
3. Canibalização apresenta evidência histórica, distingue sobreposição legítima de conflito e permite decisão humana; sem GSC não afirma perda de cliques.
4. CSV de 20 produtos e variantes é importado com rejeições por linha; Demanda × Oferta × Resultado prioriza reposição quando tamanhos essenciais faltam.
5. Variantes são avaliadas conforme a estratégia de URLs do produto; divergência de preço/estoque entre fonte, HTML/schema e feed mostra valores e horários.
6. Dashboard executivo combina métricas próprias sem confundir cliques GSC, sessões GA4 e tráfego estimado de rival; cada widget exibe frescor e cobertura.
7. Filtro global por cluster/28 dias/mobile atua somente onde é suportado e chega a URL/query por drill-down; abrir/filtrar não consome créditos.
8. Relatório dinâmico pode virar edição imutável com PDF/CSV; edições antigas sobrevivem à alteração do dashboard e do template.
9. Radar de rival só alerta mudança com evidência comparável; falha de coleta aparece como falha, não como ausência do rival.
10. Intervenção concluída mostra baseline, 28/56 dias, fatores de confusão e resultado observado; não declara causalidade automática.
11. Usuário sem permissão comercial não acessa margem/receita restrita via UI, API, MCP, link ou exportação. Links públicos são opt-in.
12. Coleta recorrente tem estimativa, teto, pausa e idempotência. Sem aprovação, nenhuma mensagem é enviada e nenhuma mudança externa ocorre.

## 12. Fora do escopo inicial e decisões pendentes

Fora do MVP: suíte social, gestão de mídia paga, produção/publicação automática de conteúdo, outreach automático, preço dinâmico, previsão de receita de rivais, otimização automática de estoque, monitoramento irrestrito de todo o mercado. Essas áreas só entram por necessidade validada e fonte adequada.

Validar antes do piloto: plataforma/CSV de catálogo da Jaleca; estado atual de GSC/GA4 e confiabilidade de compras/receita; se Merchant Center está disponível; roster/domínios de concorrentes; clusters e URLs-alvo; permissões para margem; cronograma/custo aceitável de coleta. Ausência de resposta não impede implementar dashboard genérico, gap ou CSV — impede apenas ativar integrações/monitoramentos dependentes.

## 13. Instrução inicial pronta para a IA

Copiar a mensagem abaixo em uma sessão de IA aberta na raiz do repositório. A primeira execução deve cobrir apenas T01–T03; as demais tarefas seguem a ordem do plano e podem ser iniciadas em sessões posteriores com o ID explícito.

```text
Leia AGENTS.md e docs/maintainers/PRD-mestre-plataforma-seo-jaleca.md em UTF-8. Implemente T01–T03 do PRD como uma fatia vertical utilizável: catálogo de métricas tipadas, dashboard inicial da Jaleca, filtros globais, estados de cobertura/frescor e drill-down. Reuse os serviços e componentes existentes. Preserve alterações preexistentes. Mantenha SQLite e Postgres compatíveis. Teste os invariantes relevantes e execute os checks do repositório adequados ao escopo. Não faça deploy, conecte contas, inicie coletas pagas/agendas, publique links ou envie mensagens sem meu OK. Ao concluir, apresente arquivos alterados, comportamento demonstrado, testes, limitações e próximos IDs desbloqueados.
```

## 14. Fontes

**Semrush:** [famílias de recursos](https://www.semrush.com/features/), [Keyword Gap](https://www.semrush.com/kb/28-keyword-gap), [canibalização](https://www.semrush.com/kb/1066-position-tracking-cannibalization-report), [Backlink Gap](https://www.semrush.com/kb/773-backlink-gap), [SEO Dashboard](https://www.semrush.com/kb/1195-seo-dashboard), [My Reports](https://www.semrush.com/features/reports/), [PLA Research](https://www.semrush.com/kb/23-pla-research).

**OpenSEO:** [recursos](https://www.openseo.so/features), [MCP](https://openseo.so/docs/mcp-tools), [GSC/GA4](https://openseo.so/docs/google-integrations), [auditoria](https://openseo.so/docs/site-audits), [rank tracking](https://openseo.so/docs/rank-tracking), [relatórios](https://openseo.so/docs/reports). Código base em `src/client/features/dashboard/`, `src/client/features/reports/`, `src/server/features/`, `src/server/mcp/tools/`, `src/db/` e `web/src/routes/api/competitor-analysis.ts`.

**Google e Jaleca:** [merchant listings](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing), [variantes ProductGroup](https://developers.google.com/search/docs/appearance/structured-data/product-variants), [URLs de e-commerce](https://developers.google.com/search/docs/specialty/ecommerce/designing-a-url-structure-for-ecommerce-sites), [dados de produto Merchant Center](https://support.google.com/merchants/answer/7052112), [sobre a Jaleca](https://jaleca.com.br/sobre) e [jalecos](https://jaleca.com.br/jaleco). Recursos, regras e integração devem ser rechecados na implementação; esta especificação não afirma rankings ou resultados atuais da Jaleca.
