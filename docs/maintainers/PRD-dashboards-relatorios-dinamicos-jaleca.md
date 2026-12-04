# PRD — Dashboards e relatórios dinâmicos no OpenSEO

**Status:** proposta para revisão · **Data:** 4 dez. 2026 · **Projeto piloto:** Jaleca (`jaleca.com.br`) · **Relacionados:** [inteligência competitiva](./PRD-inteligencia-competitiva-jaleca.md) e [SEO ligado ao catálogo](./PRD-seo-catalogo-variantes-radar-impacto-jaleca.md).

## 1. Resumo e decisão

O OpenSEO já tem um dashboard de projeto com cartões de GSC, GA4, auditoria, backlinks e keywords, além de relatórios HTML salvos pelo agente, templates textuais, compartilhamento e exportação via impressão/PDF. O dashboard é montado no código e não funciona como construtor de visões. Relatórios são documentos estáticos: a edição substitui o HTML anterior sem histórico. Essas capacidades não resolvem o acompanhamento diário, o recorte por categoria nem a prestação de contas recorrente que a Jaleca precisa.

Criar uma **camada de analytics reutilizável** com dashboards configuráveis e relatórios dinâmicos baseados em widgets tipados. Uma visão dinâmica consulta dados disponíveis e mostra data/fonte de cada componente; uma edição publicada pode gerar um snapshot imutável em PDF/HTML para comparação e auditoria. O produto deve permitir montar uma visão por função, navegar do indicador à URL/keyword/produto, comparar períodos e concorrentes, e entregar um relatório periódico com narrativa e evidência.

**Resultado esperado:** o dono da Jaleca abre “Resultado orgânico e vendas” e entende o que cresceu, o que caiu e qual ação executar; o analista abre “Concorrentes e canibalização” e chega ao dado de origem em até três interações; a equipe compartilha um fechamento mensal reproduzível.

## 2. Benchmarks e lacuna real

| Capacidade | Semrush | OpenSEO atual | Decisão para o OpenSEO |
|---|---|---|---|
| Painel por projeto | SEO Dashboard reúne widgets de ferramentas, com acesso ao relatório completo | Dashboard existe, com cartões e abas fixas | Preservar visão padrão e permitir visões salvas/personalizadas |
| Construtor de relatório | My Reports usa widgets, layouts, temas e templates | Templates são instruções para agente gerar HTML | Criar construtor de widgets tipados; manter relatórios do agente como opção editorial |
| Filtros globais e comparação | Período, domínio, dispositivo e opções por widget | Filtros vivem nas telas de cada ferramenta | Filtros globais com contrato por métrica e override visível por widget |
| Atualização | Widgets usam cadência da fonte; relatórios podem atualizar e ser entregues em agenda | Dados do dashboard atualizam por suas consultas; relatórios HTML são salvos manualmente | Refresh de leitura, snapshots programados e indicador de frescor |
| Compartilhamento | Dashboards e relatórios para stakeholders, PDF e marca | Link público de relatório e PDF por navegador; dashboard exige acesso ao workspace | Link de visão somente leitura com controles de dados, PDF/CSV e histórico de edições |
| Benchmark de concorrentes | Widgets de ranking e comparação de rivais | Pesquisa de concorrentes separada | Widgets multirrival do PRD competitivo |
| Conversão e e-commerce | Integrações de marketing em My Reports | GA4/GSC próprios disponíveis, catálogo proposto | Unir busca, catálogo e receita sem misturar métricas estimadas |

**Limite consciente:** não reproduzir todas as integrações da Semrush nem lançar um canvas de design livre no MVP. Uma grade simples com widgets editáveis, filtros consistentes e exportação confiável resolve a necessidade principal.

## 3. Usuários e casos de uso da Jaleca

| Visão inicial | Usuário | Pergunta que responde | Componentes principais |
|---|---|---|---|
| **Resumo executivo** | Proprietário | O orgânico trouxe mais pedidos? Qual decisão importa agora? | Cliques não marca, sessões orgânicas, compras/receita, categorias que ganharam/perderam, 3 ações |
| **SEO e conteúdo** | Analista | Quais URLs e clusters precisam de correção? | GSC por página/query, posições, CTR, canibalização, auditoria e indexação |
| **Concorrentes** | Marketing/SEO | Quem ganhou `jaleco feminino` ou `scrub feminino` e por quê? | Share of visibility por cesta, keyword gap, páginas de rivais, mudanças observadas |
| **Catálogo e Shopping** | Gestor de produto | Estamos captando demanda para produtos vendáveis? | Demanda × oferta × resultado, estoque por família, variantes, schema/feed e Merchant Center quando houver |
| **Unidades locais** | Gestor local | Qual loja aparece em Maps e recebe ações? | Grid/GBP por unidade, reviews e termos locais, apenas se unidades configuradas |

Todos os modelos são editáveis e podem ser duplicados. O usuário pode criar uma visão em branco ou começar de um modelo. Sem conexão de GA4/GSC/catálogo, o componente explica a ausência e oferece próxima ação; não coloca zero em lugar de “indisponível”.

## 4. Experiência de dashboard

### 4.1 Criar e editar

Fluxo: Projeto → Dashboards → Novo → escolher modelo ou começar vazio → nome, descrição, visibilidade → filtros padrão → adicionar widgets → ordenar/redimensionar em grade → visualizar → salvar. Edição em rascunho até publicar. Um widget escolhe fonte, métrica, dimensão, visualização, comparação, limite de linhas e, se aplicável, domínio/cluster/URL. A UI oferece apenas combinações válidas para a fonte; componentes customizados por código ficam fora do MVP. Alterações de layout não refazem coleta paga.

**Grade:** 12 colunas desktop, uma coluna mobile; widgets com 1/2 ou largura total e altura padronizada. Cada widget exibe título, definição da métrica, fonte, última atualização, período efetivo, cobertura, estado de erro e link “ver detalhes”. Interações: clique em ponto/barra abre drill-down com filtros preservados; tabela permite busca, ordenação, coluna e exportação. Gráficos têm tabela acessível equivalente.

### 4.2 Filtros globais

Filtros: período, comparação (anterior/ano anterior/customizada), país, idioma, dispositivo, tipo de busca, categoria, cluster, URL/prefixo e concorrente. A barra de filtros indica quais widgets aceitam cada filtro. Um widget incompatível continua com escopo próprio claramente marcado, ou é ocultado da visão filtrada se a combinação seria enganosa. Filtros são serializados na URL para compartilhamento interno. Salvar “visão” persiste defaults; abrir um link com filtros temporários não modifica defaults.

**Regra temporal:** GSC pode atrasar alguns dias; GA4 e snapshots de rank/concorrentes têm cadências diferentes. O dashboard mostra período efetivo por widget. Para um KPI combinado, usar apenas a interseção de datas completas ou marcar comparação parcial. Não comparar mês corrente incompleto com mês completo sem aviso.

### 4.3 Catálogo inicial de widgets

| Grupo | Widget | Métrica/fonte | Drill-down |
|---|---|---|---|
| Busca própria | Cliques, impressões, CTR, posição | GSC | Query, página, país, dispositivo |
| Busca própria | Novas consultas e ganhos/perdas | GSC | Consulta → URLs |
| Negócio | Sessões, compras e receita orgânica | GA4 | Landing page/categoria; receita depende de eventos válidos |
| Rankings | Distribuição top 3/10/20 e URL ranqueada | Rank tracker | Keyword → histórico/SERP |
| Técnico | Auditoria e problemas de alto impacto | Site Audit | Issue → URLs afetadas |
| Autoridade | Domínios de referência, novos/perdidos | Backlinks | Domínio → links/páginas |
| Concorrência | Visibilidade na cesta de keywords | SERP/rank tracker | Cluster → consulta → URL/rival |
| Concorrência | Gap `missing/weak` e mudanças de rivais | PRD competitivo/radar | Keyword ou evento → evidência |
| Conteúdo | Casos de canibalização por severidade | PRD competitivo | Caso → URLs e série |
| E-commerce | Demanda × disponibilidade × conversão | PRD catálogo + GA4/GSC | Categoria → família/variante |
| E-commerce | Divergência página/schema/feed | PRD catálogo | Produto → campos observados |
| Ação | Recomendações abertas e impacto observado | PRDs relacionados | Ação → baseline/follow-up |
| IA/local | Menções, fontes e Map grid | AI Visibility/Local SEO | Prompt ou localização |

O conjunto do MVP usa fontes que já existem: GSC, GA4, rank tracker, audit, backlinks e visibilidade IA/local. Widgets de concorrentes e catálogo entram junto com os respectivos PRDs, sem bloquear a primeira versão do construtor.

### 4.4 Narrativa de decisão

No topo da visão executiva, um bloco opcional resume **o que mudou**, **evidências** e **próxima ação** em até três itens. Pode ser gerado por regras e revisado por agente, mas cada frase deve apontar para widget, fonte e período. Não atribuir causalidade a concorrente, mudança de página ou campanha com base em correlação. Usuário pode editar/ocultar a narrativa antes de publicar um relatório.

## 5. Relatórios dinâmicos

### 5.1 Dois modos explícitos

- **Visão dinâmica:** layout salvo que lê os dados atuais disponíveis. URL estável, filtros interativos e carimbo “atualizado em”. Abrir a visão não dispara pesquisa paga; usa dados já coletados ou cache. Refresh manual de fontes pagas passa por estimativa e teto de créditos.
- **Edição publicada:** snapshot imutável dos valores, filtros, definições de widgets, narrativa, fontes e horário da coleta. Exportável em PDF e CSV; versões anteriores continuam acessíveis. Atualização programada cria nova edição, sem alterar a antiga.

Isso corrige a limitação atual de relatórios HTML que são sobrescritos sem histórico. Relatórios existentes continuam acessíveis; migração automática para widget não é exigida. O editor pode incorporar um relatório HTML do agente como seção fixa com fonte, mas não fingir que seu conteúdo é dinâmico.

### 5.2 Construtor

Criar relatório a partir de um dashboard ou modelo: selecionar período e público, escolher widgets, ordem e largura, incluir texto, conclusão, responsáveis e próximos passos. Suportar cabeçalho com marca, cores e logo, mas preservar legibilidade e atribuição de dados. Preview de desktop, mobile e PDF. O usuário vê custo e fontes antes de publicar. Versão publicada não muda quando template ou dashboard é editado depois.

**Modelos iniciais:** `Fechamento mensal da Jaleca`, `SEO e receita por categoria`, `Benchmark de concorrentes`, `Auditoria e correções`, `Canibalização e URLs` e `Visibilidade IA`. Os nomes específicos podem ser personalizados; modelos de produto são genéricos. O fechamento mensal deve abrir com 3 números de negócio e terminar com no máximo 5 decisões com responsável e prazo.

### 5.3 Agenda e entrega

Agendamento diário, semanal ou mensal para **gerar a edição**; envio por e-mail, se implementado, é configuração separada com destinatários explícitos e prévia. Cada agendamento define timezone, período, dia/hora, fonte e teto de custo; não força nova coleta paga sem autorização/orçamento configurado. Se uma fonte falhar, a edição pode sair como parcial, identificando widgets afetados, ou o usuário pode escolher bloquear publicação. Evitar enviar o mesmo relatório duas vezes em retries. Pausar agenda preserva histórico.

### 5.4 Compartilhamento e permissões

Visões internas usam permissões do projeto. Link público é opt-in por relatório/visão e mostra uma prévia de todos os campos expostos, especialmente receita, margem e dados de catálogo. Por padrão, dados de margem nunca entram em link público. Quando uma visão dinâmica é pública, seu conteúdo pode mudar; o cabeçalho deve dizer isso. Revogar link invalida acesso; downloads gerados antes da revogação não podem ser recuperados. Edições publicadas podem receber link separado e estável. Logs registram publicação, alterações de permissão e exportação.

## 6. Contrato de métricas e consistência

Criar um catálogo tipado de métricas, não consultas SQL arbitrárias no navegador. Cada métrica declara: identificador, nome, descrição, unidade, fonte, granularidade, dimensões suportadas, agregação válida, timezone, atraso esperado, política de comparação, custo de leitura, permissão e `drilldownRoute`. Exemplos: `gsc.clicks` (soma), `gsc.ctr` (cliques/impressões ponderados, não média simples), `gsc.position` (média ponderada com limitações declaradas), `ga4.purchaseRevenue` (moeda e atribuição verificadas), `rank.visibility` (cesta fixa), `catalog.availableVariants` (snapshot). Cada widget persiste configuração validada e `schemaVersion`.

**Semântica de dados:**

- Não somar posições, taxas ou porcentagens. Não misturar visitas orgânicas estimadas de rivais com sessões GA4 próprias em uma mesma série sem legendas separadas.
- GSC e GA4 podem discordar por definição e atribuição; a interface nomeia ambos. Dados de concorrente são observados/estimados, nunca apresentados como receita real.
- `0`, `indisponível`, `sem conexão`, `sem coleta` e `coleta parcial` são estados distintos.
- Filtro por categoria requer mapeamento de URLs/produtos confirmado; sem ele, o widget deve mostrar cobertura parcial.
- Snapshot de relatório registra valores e metadados de origem, não apenas uma imagem; exportação reproduz o que o usuário viu.

## 7. Modelo técnico

**Entidades normalizadas:** `dashboard` (projeto, owner, visibilidade, versão), `dashboard_widget` (dashboard, tipo, posição, configuração, versão de schema), `saved_view` (filtros), `metric_definition` (catálogo em código/versionado), `report_definition` (projeto, origem, layout, template), `report_edition` (definição, período, dados congelados, estado, publicação), `report_schedule` (cadência, timezone, orçamento, estado), `report_delivery` (edição, destinatário, tentativa, idempotency key), `share_grant` (recurso, token, escopo, expiração/revogação) e `dashboard_access_log` para eventos sensíveis. Relações por IDs; nenhuma lista de widgets codificada em HTML persistido.

**Consulta:** server function → serviço de métricas → adaptadores por fonte → repositório/serviço existente. Adaptações de cada fonte preservam tipagem, escopo de projeto e RBAC. Grade do cliente usa TanStack Query; filtros estáveis na URL; visualizações como componentes tipados. Carga inicial consulta resumo; detalhes/tabelas maiores carregam sob demanda. Cache por projeto+fonte+parâmetros com TTL e invalidação quando chega nova coleta. Não gerar N chamadas pagas ao montar N widgets. SQLite e Postgres devem produzir os mesmos agregados.

**PDF:** renderizar edição congelada em tamanho A4/Letter com tabelas legíveis, quebras de página controladas, fontes sem CDN e alternativa textual para gráfico. CSV exporta dados de cada widget com metadados. Relatório HTML existente pode coexistir com a nova entidade; migração e compatibilidade serão decididas na implementação.

## 8. Requisitos não funcionais

- **Desempenho:** primeira dobra da visão com dados em cache em até 3 s p95 para projetos comuns; widgets pesados podem carregar depois, com estado próprio. Definir limite de linhas/pontos por widget e paginação.
- **Acessibilidade:** navegação por teclado, foco visível, tabela equivalente a gráfico, legendas que não dependam só de cor e contraste adequado.
- **Confiabilidade:** um widget com erro não derruba dashboard; edição parcial identifica falha. Agendamentos com idempotência e retries limitados.
- **Segurança:** validar configurações com Zod; isolar organização/projeto em todo acesso; sanitizar texto e HTML; não permitir consultas arbitrárias nem URLs externas sem política SSRF.
- **Custo:** abrir dashboard não deve gastar créditos de pesquisa; toda atualização paga mostra orçamento/teto antes de iniciar. Relatório agendado usa dados disponíveis salvo configuração específica.
- **Observabilidade:** acompanhar tempo por fonte, erro por widget, cobertura, uso de filtros, taxa de abertura de relatórios e ações originadas do dashboard.

## 9. Fases e prioridades

| Fase | Entrega | Aceite para avançar |
|---|---|---|
| P0 — Fundação | Catálogo de métricas, 4 dashboards modelo, filtros globais, drill-down, indicadores de frescor | Equipe Jaleca consegue responder desempenho por categoria e URL sem planilha |
| P1 — Personalização | Adicionar/remover/ordenar widgets, salvar visões, duplicar modelos, links internos | Analista monta visão própria sem engenharia |
| P1 — Relatórios | Definição por widgets, edição imutável, PDF/CSV, branding leve, histórico | Fechamento mensal reproduzível e comparável |
| P2 — Automação | Agenda de geração, delivery opt-in, narrativas revisáveis, alertas | Edição sai sem duplicação e com fontes/custos explícitos |
| P2 — Dados avançados | Widgets de concorrentes, catálogo, Merchant Center e intervenções | Funciona conforme PRDs relacionados, com cobertura declarada |

## 10. Critérios de aceite do MVP

1. A Jaleca abre um dashboard executivo com cliques GSC, sessões/compras GA4 e top categorias; conexões ausentes aparecem como ausentes, não como zero.
2. Um filtro `scrub feminino`, últimos 28 dias, mobile Brasil altera apenas widgets compatíveis, indica cobertura e pode ser compartilhado internamente por URL.
3. Ao clicar em queda de cliques, o usuário chega à tabela de queries/URLs já filtrada e pode abrir a fonte original em até três interações.
4. Um widget de CTR calcula cliques/impressões do conjunto filtrado, sem média aritmética de CTRs de linhas.
5. Usuário cria dashboard de modelo, altera ordem, salva, duplica e reabre sem perda da configuração.
6. Uma edição de relatório publicada em dezembro preserva números, período e texto quando fontes, dashboard ou template mudam em janeiro.
7. Exportação PDF corresponde à edição publicada; CSV inclui fonte, coleta, filtros e unidades.
8. Uma fonte indisponível isola o erro ao widget e a edição parcial informa o que faltou.
9. Membro sem permissão de receita/margem não recebe esses dados por tela, link, exportação, API ou MCP.
10. Abrir ou filtrar um dashboard não dispara pesquisa paga; qualquer refresh pago exige estimativa e teto.

## 11. Decisões em aberto

- **Modelo de colaboração:** visões pessoais, do projeto e da organização; definir quem publica/edita cada uma e quem pode compartilhar externamente.
- **Link público dinâmico:** decidir se será liberado no primeiro release ou apenas edições congeladas, dado o risco de revelar dados que mudam.
- **Entrega por e-mail:** escolher provedor e política de destinatários após validar o construtor; não é pré-requisito do dashboard.
- **Fontes externas:** Google Ads, Meta, Merchant Center e outras só entram quando houver conector confiável e demanda real; não simular paridade de dados da Semrush.
- **Métrica financeira:** validar GA4 da Jaleca antes de apresentar receita orgânica como KPI executivo.
- **Compatibilidade:** preservar relatórios HTML existentes e decidir se o novo builder os incorpora como conteúdo fixo ou mantém duas listas relacionadas.

## 12. Fontes

**Semrush:** [recursos de relatórios](https://www.semrush.com/features/reports/), [SEO Dashboard](https://www.semrush.com/kb/1195-seo-dashboard), [My Reports e Google](https://www.semrush.com/kb/941-my-reports-google), [automação](https://www.semrush.com/kb/1178-report-automation), [construtor de PDF](https://www.semrush.com/kb/1625-creating-a-pdf-report).

**OpenSEO:** [relatórios](https://openseo.so/docs/reports), [GSC e GA4](https://openseo.so/docs/google-integrations) e código local inspecionado em 4 dez. 2026: `src/client/features/dashboard/`, `src/client/features/reports/`, `src/db/reports.schema.ts`, `src/server/features/reports/` e `src/routes/_app/p/$projectId/`. A documentação e o código confirmam dashboard existente, relatórios HTML/PDF e ausência de histórico de versões no modelo atual.
