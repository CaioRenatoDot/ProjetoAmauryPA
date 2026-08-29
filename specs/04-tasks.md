# Backlog de Execução — SIGEC

Versão: 1.1 · Deriva de `02-technical-plan.md` · Decisões em `05-decisoes-arquiteturais.md`

Cada tarefa é uma unidade de trabalho para uma sessão do Claude Code. Marque `[x]` ao
concluir. **Não avance de fase sem o portão da fase anterior verde.**

Legenda: `⛔` bloqueia a demonstração · `🔻` primeiro a cair se o tempo apertar

**Mudanças desta versão:** a busca local foi cortada e substituída pelo portfólio multi-start
com regra de dominância, que subiu para a Fase 1 (D-03, D-22). A antiga Fase 3 passa a ser só
API. A Fase 4 (interface) recebeu o dia liberado e teve o escopo de CRUD reduzido (D-23),
devolvendo meia diária de folga ao Dia 7. A pinagem **no motor** saiu da lista de cortes,
porque AC-10 depende dela; só a interface de pinagem continua cortável.

**Specs congeladas em 2026-08-28.** Divergência encontrada durante a implementação volta para
`05-decisoes-arquiteturais.md` como emenda formal — não se resolve no código.

---

## Fase 0 — Fundação (Dia 1, manhã)

- [x] **T-001** ⛔ Criar projeto Next.js 15 + TypeScript strict + Tailwind + shadcn/ui.
- [x] **T-002** ⛔ Configurar Vitest, fast-check, ESLint, Prettier. Scripts `lint`,
  `typecheck`, `test:unit`, `test:api`, `test:perf`, `build`.
- [x] **T-003** ⛔ Regra de lint `no-restricted-imports` proibindo `src/engine/**` de
  importar `app/`, `lib/`, `next/*`, `@prisma/client` (Artigo I). Cobre alias, caminho
  relativo e `import type` — verificado com arquivo de prova descartável.
- [x] **T-004** ⛔ Schema Prisma completo (`02-technical-plan.md` §3), incluindo
  `RunDecision` e `CurrentAllocation` + `prisma migrate dev`. Imutabilidade do Artigo VII
  garantida por triggers SQLite `BEFORE UPDATE`/`BEFORE DELETE`, não por convenção da
  camada de dados.
- [x] **T-005** ⛔ `prisma/seed.ts` com PRNG semeado: 110 salas, 8 setores, 85 equipes,
  12 restrições, incluindo a Equipe Delta de 92 pessoas e ao menos um caso que produza
  `EXHAUSTED_DURING_CONSTRUCTION`.
  Os dados são projetados para tornar **todos** os `reasonCode` alcançáveis; as
  pré-condições estruturais de cada um estão verificadas em
  `tests/api/seed-scenarios.test.ts`.
- [x] **T-006** ⛔ `.github/workflows/ci.yml` mínimo (`npm ci` + `lint` + `typecheck` +
  `build`). Fazer o CI ficar verde **hoje**, com o projeto ainda vazio.
  - [x] Etapa **verificação de isolamento do motor**: o CI recria
    `src/engine/__proof.ts` com as seis importações proibidas (pacote, `import type`,
    `next/*`, alias, caminho relativo e client gerado), roda o lint e **reprova o build se o lint passar**.
    Apaga o arquivo em seguida. Uma regra de proteção verificada manualmente uma única vez
    pode ser afrouxada sem ninguém perceber — esta etapa é o Artigo I virando verificação
    contínua em vez de pontual.
  - [x] Verificado a partir de clone limpo: `migrate deploy` + `db seed` do zero.
  - [x] Quebras deliberadas registradas em `docs/evidencias/isolamento-do-motor.md`.
  - [ ] **Pendente de remoto:** criar o repositório no GitHub, dar push, capturar a aba
    Actions com o job vermelho e proteger `main` exigindo o workflow verde
    (Settings → Branches). Sem a proteção, o Artigo X não tem como ser cumprido.

**Portão 0:** T-001 e T-002 compartilham um único portão (D-21) — os itens 2 e 3 da definição
de pronto do CLAUDE.md não se aplicam a tarefas de andaime. `npm run build` local e CI verdes;
`npx prisma studio` mostra os dados de seed.

## Fase 1 — Núcleo do motor (Dia 1 tarde – Dia 2)

- [x] **T-010** ⛔ `engine/types.ts`: `AllocationInput`, `EngineParams` (contrato completo de
  §6, com `now`, `clock`, `strategy`, `K`, `maxIterations`), `AllocationResult`,
  `Explanation`, `UnallocatedTeam`, enums de `reasonCode`, `infeasibilityState`,
  `decidingFactor` e `constraintKind`. **Slot `(sala, turno)` é o tipo central.**
- [x] **T-011** ⛔ Schemas Zod correspondentes em `engine/schema.ts` (validação de saída —
  AC-03) e validação dos pesos (soma = 1 ± 1e-6 — D-15).
- [x] **T-012** ⛔ `engine/random.ts`: PRNG mulberry32 semeado + `shuffle` determinístico.
  Teste unitário: mesma seed ⇒ mesma sequência.
  - [x] Trocar a cópia local do mulberry32 em `prisma/seed.ts` por um import desta
    versão canônica — verificado que o hash dos dados de seed não mudou.
- [x] **T-013** ⛔ `engine/constraints.ts`: um avaliador por `kind`, assinatura uniforme
  `(team, room, state, constraint) => CheckResult`, **separados em estáticos e dinâmicos**
  (D-07). Testes unitários por avaliador.
- [x] **T-014** ⛔ `engine/weights.ts` + `engine/scoring.ts`: `score(t, r)` local com as três
  fórmulas de §4.2, `J(solution)` global e as três métricas de ocupação de §4.1. Testes
  unitários com valores calculados à mão.
- [x] **T-015** ⛔ `engine/greedy.ts`: pré-processamento estático, ordenação determinística,
  uma construção gulosa sobre slots, **registro das candidatas pontuadas** e cálculo de
  `decidingFactor`. Suporte a `pinnedAllocations`.
  - [ ] **Primeiro número a pedir:** a taxa de alocação sobre o seed. São 2.616 assentos
    para 2.634 pessoas — com o modelo de slot há folga (5.232 assentos-turno), mas em
    turno único a demanda supera a oferta. Isso é bom para demonstrar que otimizar
    importa, e arriscado se a taxa sair baixa: um dashboard com 60% de equipes alocadas
    passa a impressão errada na apresentação, mesmo estando correto. Se sair baixa,
    o ajuste é no seed, nunca na métrica.
  - [x] Medido: 76/85 alocadas (89,4%), J = 76,09. Ver o relatório da sessão.
- [ ] **T-016** ⛔ `engine/diagnose.ts`: `infeasibilityState`, `reasonCode`, causa e
  encaminhamento computado (RF-12, RF-13), com coerência estado × código.
- [ ] **T-017** ⛔ `engine/portfolio.ts`: `K` construções (first-fit, padrão, perturbadas),
  seleção por maior `J` **entre as candidatas que satisfazem a regra de dominância**
  (`teamsAllocated >= teamsAllocated(first-fit)`), desempate pelo menor `k`,
  `selectionNote: 'DOMINANCE_GUARD_ACTIVE'` quando só o first-fit qualificar, contagem de
  iterações e válvula `timeBudgetMs` via `params.clock` com flag `budgetExceeded`
  (D-02, D-03, D-22).
- [ ] **T-018** ⛔ `engine/index.ts`: `allocate()` orquestrando as fases e validando a saída
  contra o schema antes de retornar. **Não mede duração** — isso é da rota (Artigo II).
- [ ] **T-019** ⛔ Estratégia `FIRST_FIT` isolada (`K = 1`), reaproveitada como construção
  `k = 0` do portfólio e como baseline do RF-09.

**Portão 1:** `tests/engine/known-optimal.test.ts` (nível 4) passando, incluindo os dois casos
novos de slot exclusivo; `allocate()` roda sobre o seed e produz resultado válido.

## Fase 2 — Suíte de confiança (Dia 2 tarde – Dia 3)

> Esta fase é o coração do desafio. Não a comprima.

- [ ] **T-020** ⛔ `arbitraryScenario()` — gerador fast-check de cenários realistas, e o
  **corpus fixo de 30 cenários** (seed e `numRuns` fixos) usado pelos metamórficos (D-04).
- [ ] **T-021** ⛔ `invariants.test.ts` — INV-01 a INV-11 sobre 200 cenários.
  - [x] Remover `--passWithNoTests` do script `test:unit` — feito em T-010/T-011, quando
    `tests/engine/schema.test.ts` passou a existir.
- [ ] **T-022** ⛔ `metamorphic.test.ts` — MR-01 a MR-07 sobre o corpus fixo, com as
  assertivas estatísticas (limiar 90%, ε versionado) e impressão da taxa de conformidade.
- [ ] **T-023** ⛔ `baseline-comparison.test.ts` — 50 cenários, AC-05, delta médio de `J`,
  distribuição de `winningStart` e frequência de `DOMINANCE_GUARD_ACTIVE`.
- [ ] **T-024** ⛔ `performance.test.ts` — p95 < 3s com 100 equipes / 120 salas (AC-06).
  - [ ] Remover `--passWithNoTests` do script `test:perf`. Um benchmark que não roda é pior
    que nenhum benchmark: ele passa.
- [ ] **T-025** ⛔ Estender o CI com `test:unit` e `test:perf`; publicar cobertura e os
  indicadores de qualidade no log.
- [ ] **T-026** Corrigir o que a suíte revelar. Espere que MR-03 falhe na primeira execução —
  dependência de ordem é o bug clássico da fase gulosa. Verificar o tempo de `test:unit`
  contra a meta de 90 s (D-17).

**Portão 2:** suíte inteira verde no CI. Registrar no README a taxa de alocação, o `J` médio
obtidos no seed e a taxa de conformidade de cada relação estatística — são os números de
referência para detectar regressão.

## Fase 3 — API e persistência (Dia 4)

- [ ] **T-030** ⛔ `lib/mappers.ts`: Prisma ⇄ tipos do motor + `inputHash` (SHA-256 do
  snapshot normalizado, com chaves ordenadas).
- [ ] **T-031** ⛔ CRUD: `/api/rooms`, `/api/sectors`, `/api/teams`, `/api/constraints`.
- [ ] **T-032** ⛔ `POST /api/optimize` — executa, **mede a duração**, injeta o relógio real,
  persiste `OptimizationRun` com `strategy`, `isBaseline`, pesos e `budgetExceeded`. Captura
  de erro grava `EngineError` e `status = FAILED`.
- [ ] **T-033** ⛔ `POST /api/optimize/baseline` (`strategy = FIRST_FIT`, `isBaseline = true`).
- [ ] **T-034** ⛔ `GET /api/runs`, `GET /api/runs/[id]`, `POST /api/runs/[id]/decision`
  (cria `RunDecision`, 409 na segunda, `ACCEPTED` atualiza `CurrentAllocation`).
- [ ] **T-035** ⛔ `POST /api/runs/[id]/overrides` com revalidação e flag de violação.
- [ ] **T-036** ⛔ `POST /api/allocations/validate` — revalidação sem persistência (RF-15).
- [ ] **T-037** `GET /api/comparison` (mesmo conjunto de métricas nos dois lados) e
  `GET /api/metrics` (excluindo baseline).
- [ ] **T-038** ⛔ `tests/api/` conforme §8 da estratégia de testes (AC-08, AC-09, AC-12,
  AC-13).
  - [x] Remover `--passWithNoTests` do script `test:api` — feito em T-004, quando
    `tests/api/immutability.test.ts` passou a existir.
  - [ ] O restante de §8: as demais rotas. A parte de imutabilidade (AC-08) já está
    coberta por `immutability.test.ts`, escrita em T-004.

**Portão 3:** `test:api` verde no CI; fluxo otimizar → auditar → decidir → sobrescrever
funciona via `curl`, e `CurrentAllocation` reflete o run aceito.

## Fase 4 — Interface (Dia 5 – Dia 6, e manhã do Dia 7)

> Recebeu o dia liberado pelo corte da busca local. São 2,5 dias, não 1 — e o escopo de CRUD
> foi reduzido por D-23 para devolver meia diária de folga ao Dia 7.

- [ ] **T-040** ⛔ Layout, seletor de perfil (CG / CS) propagando `X-User-Role` e `X-User-Id`.
- [ ] **T-041** ⛔ `/alocacao`: botão **Gerar Alocação Otimizada**, tabela de resultados,
  score e duração visíveis.
- [ ] **T-042** ⛔ Painel de explicabilidade (RF-10, RF-11) — checks item a item e
  alternativas rejeitadas com score.
- [ ] **T-043** ⛔ `/dashboard`: cards (RF-18, com os três nomes de ocupação distintos) +
  gráfico por andar + mapa dos 9 andares, lendo de `CurrentAllocation`.
- [ ] **T-044** ⛔ `/excecoes`: equipes não alocadas agrupadas pelos dois estados de
  infactibilidade, com motivo, causa e encaminhamento.
- [ ] **T-045** ⛔ `/comparacao`: antes × depois com variação percentual.
- [ ] **T-046** ⛔ `/equipes` (CS) — edição do `size` de uma equipe, que é o passo 2 do
  roteiro. Formulário completo de cadastro só depois disso, se sobrar tempo.
- [ ] **T-047** ⛔ `/restricoes` (CG/CS) — cadastro de `TEAM_PROXIMITY` e
  `SECTOR_SEPARATION` e toggle de ativação, que é o passo 3 do roteiro. Formulário genérico
  para os demais `kind` só depois disso.
- [ ] **T-048** `/salas` (CG) — **listagem somente-leitura** sobre o seed, com filtros por
  andar, tipo e recursos. CRUD de salas está fora de escopo (D-23) e vai para "trabalho
  futuro" no README.
- [ ] **T-049** ⛔ Ação de sobrescrita manual na tela de alocação, com revalidação em tempo
  real, diálogo de justificativa e alerta de violação.
- [ ] **T-050** `/auditoria` — histórico com filtros e detalhe da execução (parâmetros, pesos,
  hash, `budgetExceeded`, `selectionNote`, decisão).
- [ ] **T-051** `/monitoramento` — métricas do motor.
- [ ] **T-052** 🔻 Série temporal das últimas 20 execuções (RF-26).
- [ ] **T-053** 🔻 **Interface** de pinagem de alocações (RF-17). O suporte a pinagem no
  motor é T-015 e **não é cortável** — AC-10 depende dele.

**Portão 4:** o roteiro de demonstração (`01-specification.md` §8) executa do início ao fim
sem erro de console.

## Fase 5 — Fechamento (Dia 7, tarde)

> T-061 e T-062 começam de forma incremental já na Fase 2 — não deixe os dois para a última
> tarde.

- [ ] **T-060** 🔻 Teste E2E Playwright do roteiro de demonstração.
- [ ] **T-061** ⛔ README: visão geral, arquitetura, como rodar, como testar, função objetivo
  explicada, **limitações conhecidas** (heurística sem garantia de otimalidade nem de
  monotonicidade estrita, com as taxas de conformidade medidas), uso de IA no desenvolvimento.
- [ ] **T-062** ⛔ Preencher a tabela de rastreabilidade (`03-test-strategy.md` §9) com os
  nomes reais dos testes.
- [ ] **T-063** ⛔ Capturas de evidência: explicabilidade, auditoria, monitoramento,
  exceções, CI verde.
- [ ] **T-064** ⛔ Ensaiar as 5 perguntas da demonstração final (§21 do enunciado).

## Fase 6 — Folga (meia diária, Dia 7)

Reservada para o que atrasou. Se nada atrasou, use para: formulário completo de cadastro em
`/equipes` e `/restricoes`, ou o CRUD de salas que D-23 mandou para trabalho futuro, ou
polimento visual do dashboard.

---

## Ordem de corte

Se o tempo apertar, corte nesta ordem — e apenas nesta:

1. T-060 (E2E)
2. T-053 (**interface** de pinagem — o suporte no motor fica)
3. T-052 (série temporal)
4. T-048 (`/salas`, já reduzida a listagem por D-23)
5. Reduzir `K` do portfólio de 5 para 3 em produção (degrada qualidade da solução, não a
   corretude nem a explicabilidade; AC-05 continua valendo por construção, porque a regra de
   dominância independe de `K`)
6. Polimento visual de qualquer tela

**Nunca corte:** Fase 2 inteira, T-015 (pinagem no motor, exigida por AC-10), T-017 (regra de
dominância, exigida por AC-05 e INV-11), T-042 (explicabilidade), T-044 (exceções), T-046 e
T-047 (passos 2 e 3 do roteiro), T-032/T-034/T-035 (auditoria, decisão e intervenção), T-025
(CI). São exatamente esses itens que respondem à pergunta central do desafio.
