# PRD — Inteligência competitiva e oportunidades para e-commerce no OpenSEO

**Estado:** proposta para revisão · **Data:** 4 dez. 2026 · **Caso de referência:** Jaleca (`jaleca.com.br`) · **Mercado:** Google Brasil, português.

**Detalhamento da extensão de e-commerce:** [PRD de catálogo, variantes, radar e impacto](./PRD-seo-catalogo-variantes-radar-impacto-jaleca.md).
**Camada de visualização e acompanhamento:** [PRD de dashboards e relatórios dinâmicos](./PRD-dashboards-relatorios-dinamicos-jaleca.md).

## 1. Resumo executivo

O OpenSEO já oferece pesquisa de palavras-chave, métricas e SERPs, keywords ranqueadas por domínio/URL, descoberta de concorrentes por conjunto de termos, visão de domínio e backlinks, auditoria técnica, rastreamento de posições, SEO local, GSC, GA4, visibilidade em IA e relatórios. Há também um comparador público simples de concorrentes com palavras-chave exclusivas do rival. A lacuna central é transformar esses dados em um **sistema de decisão por página e grupo de produtos**: comparar vários concorrentes, detectar canibalização, ligar oportunidade à receita e acompanhar se a ação funcionou.

Para a Jaleca, o produto deve responder, em uma tela: “Para `jaleco feminino`, `scrub feminino` e `jaleco odontologia`, qual página da Jaleca deve ser a principal, quem ganha a SERP, onde existe demanda sem cobertura, que problema impede o ganho e quanto vale corrigir?” A solução proposta é um hub de **Inteligência Competitiva** com três fluxos P0: Matriz de concorrentes, Gap de palavras-chave e Canibalização. A recomendação editorial e técnica nasce da evidência; o sistema não altera o site automaticamente.

“Canalização” foi interpretada como **canibalização de palavras-chave**. O PRD também cobre a passagem entre canais (orgânico, Shopping e pago) como etapa posterior, pois isso pode ser o outro sentido pretendido.

## 2. Problema e público

**Usuários:** proprietário de e-commerce, gestor de SEO, analista de conteúdo e agência que atende lojas brasileiras. **Tarefa:** decidir qual coleção, categoria, produto ou guia melhorar antes de criar mais páginas ou gastar em anúncios. **Dor atual:** dados separados exigem exportação, cruzamento manual de URLs e planilhas. Isso dificulta distinguir rival comercial de marketplace, conflito real entre URLs de mera sobreposição semântica e tráfego estimado de venda medida.

**Contexto Jaleca:** fabricação própria, jalecos e scrubs para profissionais de saúde e estética, entrega nacional. O contexto salvo no OpenSEO aponta objetivo de captar buscas transacionais; aponta como temas `jaleco feminino`, `jaleco odontologia`, `jaleco personalizado`, `scrub feminino` e `jaleco masculino`. O projeto não tem concorrentes nem páginas-chave registrados e o registro anterior informa GSC não conectado em novembro de 2026. Esses são dados de configuração, não prova de posição atual. A Jaleca menciona Dra Cherie, JalecoBrasil, Rei dos Jalecos, Jaleco Online e JalecoChic em sua página pública; cada um deve entrar como **candidato**, com domínio confirmado e classificação antes de aparecer como concorrente medido.

## 3. Inventário Semrush × OpenSEO

Legenda: **Existe** = capacidade acessível no produto ou MCP; **Parcial** = dados/fluxo existem, mas sem experiência completa; **Lacuna** = não foi identificado módulo equivalente na documentação e no repositório inspecionados. Não significa que o dado seja impossível de obter. Semrush separa recursos por plano e toolkit; este quadro compara capacidade, não preço ou paridade de base de dados.

| Família Semrush | OpenSEO hoje | Lacuna útil para Jaleca | Prioridade |
|---|---|---|---|
| Keyword Magic, métricas, SERP, listas e clusters | Existe: pesquisa, volume/KD/CPC/intenção, SERP, keywords salvas; clustering via skill | Clusters persistidos, intenção por página e mapa keyword→URL; sazonalidade e histórico comparável | P1 |
| Organic Research, páginas e domínios | Existe: overview, keywords ranqueadas, top pages e concorrentes por conjunto de queries | Série temporal e comparação padronizada de 2–5 rivais por categoria/URL | P0 |
| Keyword Gap | Parcial: endpoint público compara rival×domínio e skill faz análise; não há hub multirrival no app | Missing, weak, shared, unique, strong; filtros de intenção, categoria, URL e potencial de receita | P0 |
| Position Tracking, concorrentes, SERP features | Parcial: posições, URL, dispositivo, local, histórico e features existem | Visibilidade relativa entre rivais, páginas vencedoras/perdedoras, tags por categoria e alertas por mudança | P1 |
| Relatório de canibalização | Parcial: GSC permite consulta `query,page` e tracker expõe URL; não há diagnóstico dedicado | Pares query×URLs, severidade, tendência, URL canônica pretendida e ação sugerida | P0 |
| Site Audit e On Page SEO Checker | Existe auditoria técnica com rastreamento, renderização e Lighthouse; ideias por URL×keyword não aparecem como produto | Recomendações editoriais e técnicas ligadas ao termo, benchmark SERP, schema Product/Offer/Breadcrumb, filtros/facetas | P1 |
| Backlink Analytics, Gap, Audit e outreach | Existe perfil, referring domains, anchors e links perdidos; link prospecting via skill | Matriz de domínios que linkam rivais e não Jaleca; triagem e acompanhamento de contatos | P1 |
| Traffic Analytics, Market Explorer, audiência | Existe visão orgânica estimada por domínio e GA4 próprio | Mix de canais e audiência de rivais depende de fornecedor externo; monitor de mercado por segmento | P2 |
| Advertising Research, Ads History | OpenSEO tem CPC de keyword e SERP, mas não há módulo de inteligência paga equivalente | Termos pagos, copies, landing pages e histórico de rivais | P2 |
| PLA/Shopping Research | Sem módulo dedicado identificado | Produtos, títulos, preços e anunciantes por consulta, quando houver cobertura de dados | P1, após P0 |
| Local Listing/GBP e reviews | Parcial: consulta de GBP, reviews, Maps SERP e grid local | Gestão/sincronização de cadastros, respostas e painéis das quatro lojas | P2 |
| AI Visibility, prompts e sentimento | Existe prompt research, rastreamento, fontes e menções; sentimento estruturado não identificado | Narrativas, alegações incorretas, share of voice por tema e ligação com páginas comerciais | P2 |
| Conteúdo, briefing e writing assistant | Parcial: skills geram análises e briefs via agente | Fluxo persistido de briefing→rascunho→revisão→publicação→resultado | P2 |
| Dashboards, relatórios e API/MCP | Existe dashboard fixo, relatórios HTML/PDF criados por agente, templates textuais e MCP; GA4/GSC read-only | Visões personalizáveis, widgets, filtros globais, drill-down, edições imutáveis e agenda; ver PRD específico | P0/P1 |
| Social, PR, display, vídeo e gestão de anúncios | Sem equivalência de suíte identificada | Fora do núcleo SEO; integrar dados existentes antes de construir gestão de campanha | P3 |

**Decisão de escopo:** não copiar a suíte inteira. O primeiro produto deve resolver decisões de SEO que elevam receita de categoria; PPC e Social entram apenas quando ajudam essa decisão e há fonte confiável. “Lacuna” não é defeito: algumas áreas da Semrush não servem à proposta central do OpenSEO.

## 4. Objetivos e indicadores

**Objetivo de usuário:** transformar uma análise de concorrência em uma ação verificável para uma URL. **Objetivo de negócio:** aumentar sessões orgânicas não marcadas e pedidos atribuídos a páginas comerciais, sem prometer ganho baseado em volume estimado.

**Métricas de produto:** (1) tempo da seleção de projeto até a primeira recomendação com evidência; alvo <10 min com integrações prontas; (2) percentual de recomendações com URL-alvo, concorrente e fonte citados; alvo 100%; (3) percentual de ações aceitas/concluídas; (4) reavaliação após 28 e 56 dias. **Métricas de resultado:** cliques GSC não marca, CTR e posição por cluster; sessões e compras GA4 por landing page; receita e margem quando disponíveis; número de conflitos de canibalização de alta confiança. **Guardrail:** nunca mostrar “receita potencial” como valor observado; não somar volume de variações quase idênticas.

## 5. Jornadas P0

### 5.1 Configuração

1. Usuário escolhe projeto, país/idioma e domínio próprio. A Jaleca inicia em Brasil/pt, mobile como padrão.
2. O sistema lê os concorrentes do contexto salvo. Sugere candidatos por sobreposição de SERP, por domínio orgânico e por lista manual. Exibe por que cada um foi sugerido. O usuário confirma tipo: **marca direta**, **marketplace/revendedor**, **publisher**, **outro**. Marketplace não entra em benchmark de preço/marca direta sem escolha explícita.
3. Usuário indica 5–10 clusters comerciais e suas URLs-alvo: `jaleco feminino`, `jaleco masculino`, `scrub feminino`, `jaleco odontologia`, `jaleco personalizado`, além de cauda longa de tecido, modelo, tamanho e profissão. Importação assistida por GSC e sitemap. URLs propostas ficam marcadas como propostas.
4. Antes da coleta, mostrar quantidade de consultas, janela temporal, fonte, custo máximo em créditos e opção de amostragem. Salvar snapshot com data e cobertura.

### 5.2 Matriz de concorrentes

Tela por cluster: Jaleca + até quatro rivais, com ranking orgânico, URL vencedora, tipo de página, keywords comuns, lacunas, snippets/features, backlinks e variação temporal quando houver. A tabela separa **dado observado em SERP**, **dado de fornecedor estimado** e **dado próprio GSC/GA4**. Drill-down exibe exemplos concretos de consultas e páginas. Filtro por marca/não marca, intenção, desktop/mobile, Brasil/local, categoria e período.

**Exemplo:** Dra Cherie e JalecoBrasil são rivais comerciais candidatos; Dental Speed é revendedor/marketplace candidato. O sistema só os chamará de “líderes” após medir uma cesta representativa de consultas. Não presumir que o domínio com mais tráfego total vence `jaleco feminino`.

### 5.3 Keyword Gap acionável

Para cada keyword/cluster, calcular: `missing` (rival ranqueia, Jaleca não na profundidade medida), `weak` (Jaleca abaixo do rival por ≥5 posições), `shared`, `strong` e `unique`. Mostrar posição e URL de cada domínio, volume, intenção, dificuldade, SERP features, similaridade de intenção, página-alvo sugerida, ação (`melhorar URL`, `criar coleção`, `criar guia`, `não atuar`) e justificativa. Preferir otimizar uma coleção existente quando ela satisfaz a intenção; proposta de nova URL exige evidência de intenção distinta.

**Priorização sugerida:** `Oportunidade = demanda ajustada × probabilidade de ganho × valor comercial × aderência de catálogo ÷ esforço`. Demanda ajustada usa um representante por cluster e limites de variações; probabilidade considera posição atual, força dos rivais e formato da SERP; valor comercial usa taxa de compra e receita GA4 por categoria quando disponíveis, senão rótulo qualitativo; esforço considera conteúdo, templates, links e desenvolvimento. Mostrar componentes, não um número mágico. Sem GA4, exibir “valor comercial não medido”.

### 5.4 Canibalização

**Detecção:** juntar GSC `query,page` dos últimos 90 dias (quando conectado), histórico de URLs do rank tracker, URLs ranqueadas e mapa de páginas. Normalizar URLs sem apagar diferenças relevantes: host, trailing slash, parâmetros de rastreamento, variantes indexáveis e canonicals são tratados separadamente e registrados. Gerar candidato quando ≥2 URLs próprias recebem impressões ou ocupam rankings para a mesma consulta/cluster. **Não chamar de conflito automaticamente.**

**Classificação:**

- **Provável conflito:** URLs de mesma intenção e mesma família, ambas indexáveis, alternância de URL vencedora em ≥2 observações ou divisão material de impressões/cliques; exemplo possível: `/jaleco-feminino` e `/categoria/jalecos-femininos` para a mesma consulta.
- **Sobreposição legítima:** categoria e produto aparecem para consultas com intenção mista, ou páginas por profissão/cor/tamanho atendem necessidades distintas; manter ambas e ajustar links/copy se necessário.
- **Duplicação técnica:** canonical divergente, variação indexável sem conteúdo distinto, filtros/paginação com URLs concorrendo.
- **Inconclusivo:** amostra insuficiente, variação sazonal, SERP local/device diferente ou ausência de GSC. Pedir mais observações.

**Severidade:** potencial de cliques do cluster × fração de sinais divididos × confiança × valor comercial; exibir intervalos e evidência. **Ações:** definir página primária e papel de cada URL; ajustar links internos/âncoras, title/H1, conteúdo e canonicals conforme intenção; consolidar e redirecionar apenas quando conteúdo e experiência permitirem. Um `canonical` não é correção universal para duas páginas úteis. Guardar decisão, data e métricas antes/depois.

## 6. Funcionalidades P1 e P2

**P1 — página de oportunidade:** ligar auditoria técnica, dados estruturados Product/Offer/Review/Breadcrumb, indexação GSC, velocidade, conteúdo e intenção da SERP à URL-alvo; apontar quem superou quem e por qual evidência. Para Jaleca, checar categorias/coleções, variantes de cor/tamanho, estoque, páginas de produto, paginação e filtros. **P1 — Backlink Gap:** matriz de referring domains de concorrentes, relevância editorial, página que recebeu link, tipo de oportunidade e status de outreach; sem automatizar envio. **P1 — Shopping:** relatório de títulos, preços e produtos exibidos para consultas comerciais, se a fonte suportar Brasil com cobertura suficiente. **P1 — painel executivo:** 4–8 KPIs, decisões abertas, ganhos/perdas por cluster e histórico de mudanças.

**P2 — inteligência paga e canais:** termos pagos, criativos, landing pages e Shopping de concorrentes, com dados rotulados como estimativas; comparar com orgânico para detectar demanda comercial e evitar produzir duas páginas para a mesma intenção. GA4 próprio permite comparar orgânico, pago e direto; tráfego multicanal de concorrentes requer fonte adicional/licença e pode ficar indisponível. **P2 — IA/local/conteúdo:** percepção de marca por tema, fontes citadas, quatro unidades físicas quando configuradas, e briefing de conteúdo ligado à página-alvo.

### 6.1 Extensão recomendada: SEO ligado ao catálogo

Este é o acréscimo de maior valor para a Jaleca. Uma keyword com volume e concorrentes fortes não deve virar prioridade se a coleção está sem grade de tamanhos, com poucas variantes disponíveis ou margem insuficiente. Criar uma visão **Demanda × Oferta × Resultado** por categoria e produto, alimentada por feed/catálogo autorizado, GSC e GA4. Campos mínimos: identificador do produto e grupo de variantes, URL canônica, categoria, cor, tamanho, disponibilidade, preço, margem ou faixa de margem quando fornecida, status Merchant Center e receita/conversão da landing page. Não exigir margem para funcionar; ausência dela reduz a precisão e é sinalizada.

**Regras de decisão:** (a) estoque baixo ou tamanhos-chave indisponíveis → “resolver oferta antes de ampliar tráfego”; (b) demanda e impressões altas, CTR baixo, produto disponível → avaliar título, imagem, preço e rich result; (c) cliques altos, conversão baixa → verificar página, frete, prazo, tamanho e checkout antes de criar conteúdo; (d) demanda alta e categoria sem produtos adequados → oportunidade de sortimento, não tarefa editorial; (e) produto em feed com preço/estoque divergente da página → alerta de qualidade de dados. O usuário escolhe se o sistema pode ler loja/feed; nenhuma atualização de estoque ou preço é feita pelo OpenSEO.

### 6.2 Integridade de variantes e Merchant Center

Jalecos e scrubs variam por cor, tamanho e modelo. Acrescentar uma verificação por **família de produto** para detectar variantes com URL indexável sem papel claro, `canonical` inconsistente, ID de grupo ausente, produto indisponível ainda promovido, divergência entre HTML, dados estruturados e feed, além de páginas de coleção marcadas incorretamente como produto individual. O diagnóstico deve respeitar os dois desenhos aceitos pelo Google: variantes em uma página ou em URLs próprias; não impor um canonical único para todo catálogo. Exibir SKU/grupo, URL, `Product`/`Offer`/`ProductGroup`, disponibilidade e preço observados, e qual fonte divergiu. Isso une auditoria técnica, Shopping e canibalização sem confundir variantes legítimas com duplicatas.

### 6.3 Radar de mudanças dos concorrentes

Monitorar apenas páginas e clusters escolhidos: nova coleção/categoria, mudança de title, preço público, frete, promoções, dados estruturados, posição e presença em Shopping. Gerar alerta somente quando houver mudança relevante e confirmada em duas coletas ou fonte confiável; guardar captura, data, URL e diferença. Não inferir vendas nem orçamento do concorrente a partir de preço ou posição. Para Jaleca, isso ajuda a explicar uma queda em `scrub feminino` quando um rival lança nova coleção ou muda a landing page, sem pedir uma auditoria manual toda semana.

### 6.4 Calendário de demanda e teste de impacto

Mostrar série histórica mensal por cluster quando disponível e calendário comercial configurável: formaturas, volta às aulas, contratação de turmas, datas de saúde e campanhas próprias. Sazonalidade deve vir de métricas observadas; eventos são hipóteses de planejamento. Para cada ação concluída, registrar baseline de 28 dias, data de publicação, estoque/preço no período, janela posterior e grupo de comparação quando existir. Exibir variação de cliques, conversão e receita com ressalva de causalidade. Isso evita declarar sucesso por uma oscilação sazonal ou promoção simultânea.

## 7. Dados, modelo e arquitetura

**Reusar:** `get_ranked_keywords`, `find_serp_competitors`, `get_serp_results`, `get_domain_overview`, GSC `query,page`, GA4 orgânico/e-commerce, audit pages/issues, backlinks, rank history e contexto do projeto. O comparador público já usa a interseção do DataForSEO para um rival; adaptá-la para o projeto com controle de custo, cache e limites. Não introduzir API da Semrush como dependência principal: paridade de workflow deve funcionar com provedores existentes, e campos não cobertos ficam indisponíveis.

**Entidades normalizadas:** `competitor` (projeto, domínio, tipo, origem, confirmação); `topic_cluster` (mercado, intenção, status); `cluster_keyword`; `target_page` (URL, tipo, indexabilidade, intenção); `analysis_run` (fonte, escopo, data, custo, estado e cobertura); `ranking_observation` (run, query, domínio, URL, posição, dispositivo/local); `gap_finding`; `cannibalization_case` (URLs, evidência, confiança, decisão, status); `recommendation` (ação, URL, owner, vencimento, métricas baseline e follow-up). Conservar relações por IDs, não listas JSON. Isolar dados por organização/projeto e suportar SQLite e Postgres.

**Pipeline:** selecionar escopo → estimar custo → coletar com cache e paginação → normalizar domínio/URL/keyword → classificar intenção e tipo de página → calcular gaps e conflitos → verificar evidência → gerar recomendações → registrar snapshot → reavaliar. Serviços backend seguem server function → service → repository. Inputs externos validados com Zod. Salvar versão da fórmula para comparabilidade temporal.

**Qualidade de dados:** mostrar `fonte`, `coletado em`, país/idioma/dispositivo, profundidade SERP, limites e taxa de cobertura em toda tabela. `não encontrado na profundidade` difere de `não ranqueia`; `0` difere de `desconhecido`. GSC agrega/anonimiza consultas e posição média; rank tracker observa uma configuração específica. Não misturar posições ou estimativas sem rótulo. Falha parcial de um rival não invalida os demais, mas reduz cobertura. Comparações históricas precisam mesmo mercado e parâmetros. Deduplicar keywords e URLs, respeitando canonicals reais.

**Custo e operação:** prévia por provedor/etapa, limite por execução e por projeto, cache com validade explícita, cancelamento, retomada e retenção configurável. Coleta cara de páginas/keywords apenas para concorrentes/temas selecionados; amostra inicial pequena antes de expandir. Checks recorrentes exigem orçamento e autorização específicos. Exportar CSV e relatório com metodologia, sem chaves ou dados pessoais.

## 8. Requisitos de interface e acessibilidade

Navegação: Projeto → Inteligência competitiva → Visão geral / Concorrentes / Keyword Gap / Canibalização / Oportunidades. O estado vazio deve propor a primeira comparação e explicar conexão GSC/GA4; sem conexão, operar com dados públicos e rotular limitações. Tabelas precisam de filtros, ordenação, exportação e links para a URL e a SERP. Cada recomendação mostra evidência, confiança, esforço e opção de aceitar, adiar ou descartar com motivo. Cores não podem ser o único sinal de status; suporte a teclado e leitura por leitor de tela.

## 9. Critérios de aceite

1. Comparar Jaleca e até quatro rivais confirmados na mesma cesta de keywords Brasil/pt; distinguir marca direta, revendedor e publisher.
2. Exportar `missing/weak/shared/strong/unique` com query, intenção, posições, URLs, fonte, data, cobertura e ação proposta.
3. Para um conflito como duas URLs de categoria candidatas, exibir as duas, série temporal e motivo da classificação; para categoria+produto de intenções diferentes, rotular sobreposição legítima ou inconclusiva.
4. Sem GSC, o relatório de canibalização não pode afirmar perda real de cliques; deve mostrar hipótese por SERP/tracker e orientar conexão.
5. Toda recomendação P0 tem uma única URL primária proposta, evidência rastreável e forma de medir antes/depois.
6. A coleta avisa custo máximo e bloqueia execução acima do limite; resultados parciais indicam quais concorrentes/keywords falharam.
7. Filtros e exports preservam mercado, dispositivo, período e tipo de concorrente. Dados de GA4 e GSC nunca aparecem como se fossem métricas de rivais.
8. Uma análise salva pode ser reaberta e comparada com nova coleta sem recalcular o snapshot antigo.
9. Com catálogo conectado, uma recomendação para página comercial informa disponibilidade da família de produtos e bloqueia projeção de venda quando produto essencial está sem estoque ou dados de conversão são insuficientes.
10. A auditoria de variantes distingue agrupamento legítimo de duplicação técnica e aponta divergências verificáveis entre página, schema e feed, sem sugerir canonical genérico.

## 10. Sequência de entrega

**Fase 0 — fundação:** confirmar roster e URLs da Jaleca; conectar GSC/GA4 se o proprietário quiser; taxonomia de clusters e páginas; instrumentar cobertura/custo. **Fase 1 — P0:** matriz, gap multirrival, casos de canibalização, métricas tipadas e dashboards iniciais. **Fase 2 — P1:** oportunidade por página, conexão opcional de catálogo, integridade de variantes/merchant, Backlink Gap, radar de concorrentes, relatórios dinâmicos e edições históricas; validar dados de Shopping Brasil antes de assumir o recurso. **Fase 3 — P2:** pesquisa paga, participação por canal, sentimento IA, calendário de demanda, automação de relatórios e fluxo de conteúdo. Avançar de fase por uso real e qualidade dos dados, não por quantidade de recursos copiados.

## 11. Dependências, riscos e decisões abertas

- **Integrações:** GSC e GA4 são read-only no OpenSEO; confirmar conexão no projeto antes de prometer receita ou canibalização com cliques observados.
- **Cobertura Brasil:** validar volume, histórico, PLA/Shopping e concorrentes no provedor antes de definir UI e preços; dados ausentes precisam aparecer como ausentes.
- **Intenção:** classificação automática pode confundir categoria, coleção e produto. Permitir revisão humana e preservar override.
- **Canibalização:** múltiplas URLs para uma consulta não provam dano. O classificador deve explicar por que chamou o caso de conflito.
- **Atribuição:** GA4 por landing page dá sinal de resultado próprio, mas não prova causalidade da intervenção SEO. Comparar período, sazonalidade e mudanças de estoque/preço.
- **Concorrentes:** roster do contexto está vazio. A lista pública da Jaleca é ponto de partida, não validação de domínio ou liderança orgânica.
- **Pergunta ao patrocinador:** “canalização” também inclui atribuição entre orgânico, Shopping e anúncios? Se sim, antecipar parte da Fase 3; a Fase 1 segue útil nos dois casos.

## 12. Fontes e evidência

**Produto e código local, inspecionados em 4 dez. 2026:** `src/routes/_app/p/$projectId/`, `src/server/mcp/tools/search-console-tools.ts`, `web/src/routes/api/competitor-analysis.ts`, `plugins/openseo/skills/`, contexto do projeto Jaleca no OpenSEO (objetivo, temas e log de 5 nov. 2026). O endpoint público já calcula keyword gap de um rival; não é correto dizer que o OpenSEO não tem gap algum.

**Documentação OpenSEO:** [recursos](https://www.openseo.so/features), [MCP](https://openseo.so/docs/mcp-tools), [rastreamento](https://openseo.so/docs/rank-tracking), [auditoria](https://openseo.so/docs/site-audits), [GSC e GA4](https://openseo.so/docs/google-integrations), [relatórios](https://openseo.so/docs/reports).

**Documentação Semrush:** [famílias de recursos](https://www.semrush.com/features/), [Organic Rankings](https://www.semrush.com/kb/20-organic-rankings), [Keyword Gap](https://www.semrush.com/kb/28-keyword-gap), [Position Tracking](https://www.semrush.com/kb/32-position-tracking), [canibalização](https://www.semrush.com/kb/1066-position-tracking-cannibalization-report), [Backlink Gap](https://www.semrush.com/kb/773-backlink-gap), [On Page SEO Checker](https://www.semrush.com/kb/564-on-page-seo-checker-overview), [Advertising Research](https://www.semrush.com/kb/22-advertising-research), [PLA Research](https://www.semrush.com/kb/23-pla-research), [mercado](https://www.semrush.com/features/market-analysis/), [Listing Management](https://www.semrush.com/kb/847-listing-management).

**Jaleca:** [sobre](https://jaleca.com.br/sobre), [jalecos](https://jaleca.com.br/jaleco), [categoria feminina](https://jaleca.com.br/categoria/jalecos-femininos), [scrubs](https://jaleca.com.br/categoria/conjuntos-femininos). Exemplos de páginas e concorrentes servem para desenhar o produto; nenhuma posição, volume ou perda de receita foi afirmada sem medição.

**Google para e-commerce:** [merchant listing e Product/Offer](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing), [variantes ProductGroup](https://developers.google.com/search/docs/appearance/structured-data/product-variants), [estrutura de URLs de e-commerce](https://developers.google.com/search/docs/specialty/ecommerce/designing-a-url-structure-for-ecommerce-sites), [atributos de preço e disponibilidade no Merchant Center](https://support.google.com/merchants/answer/7052112) e [status/visibilidade dos produtos](https://support.google.com/merchants/answer/16488801).
