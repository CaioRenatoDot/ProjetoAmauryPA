# Backlog de Execução — SIGEC

Versão: 1.0 · Deriva de `02-technical-plan.md`

Cada tarefa é uma unidade de trabalho para uma sessão do Claude Code. Marque `[x]` ao
concluir. **Não avance de fase sem o portão da fase anterior verde.**

Legenda: `⛔` bloqueia a demonstração · `🔻` primeiro a cair se o tempo apertar

---

## Fase 0 — Fundação (Dia 1, manhã)

- [ ] **T-001** ⛔ Criar projeto Next.js 15 + TypeScript strict + Tailwind + shadcn/ui.
- [ ] **T-002** ⛔ Configurar Vitest, fast-check, ESLint, Prettier. Scripts `lint`,
  `typecheck`, `test:unit`, `test:api`, `test:perf`, `build`.
- [ ] **T-003** ⛔ Regra de lint `no-restricted-imports` proibindo `src/engine/**` de
  importar `app/`, `lib/`, `next/*`, `@prisma/client` (Artigo I).
- [ ] **T-004** ⛔ Schema Prisma completo (`02-technical-plan.md` §3) + `prisma migrate dev`.
- [ ] **T-005** ⛔ `prisma/seed.ts` com PRNG semeado: 110 salas, 8 setores, 85 equipes,
  12 restrições, incluindo a Equipe Delta de 92 pessoas.
- [ ] **T-006** ⛔ `.github/workflows/ci.yml` mínimo (`npm ci` + `lint` + `typecheck` +
  `build`). Fazer o CI ficar verde **hoje**, com o projeto ainda vazio.

**Portão 0:** `npm run build` local e CI verdes; `npx prisma studio` mostra os dados de seed.

## Fase 1 — Núcleo do motor (Dia 1 tarde – Dia 2)

- [ ] **T-010** ⛔ `engine/types.ts`: `AllocationInput`, `EngineParams`, `AllocationResult`,
  `Explanation`, `UnallocatedTeam`, enums de `reasonCode` e `constraintKind`.
- [ ] **T-011** ⛔ Schemas Zod correspondentes em `engine/schema.ts` (usados na validação de
  saída — AC-03).
- [ ] **T-012** ⛔ `engine/random.ts`: PRNG mulberry32 semeado + `shuffle` determinístico.
  Teste unitário: mesma seed ⇒ mesma sequência.
- [ ] **T-013** ⛔ `engine/constraints.ts`: um avaliador por `kind`, assinatura uniforme
  `(team, room, state, constraint) => CheckResult`. Testes unitários por avaliador.
- [ ] **T-014** ⛔ `engine/scoring.ts`: `score(t, r)` local e `J(solution)` global conforme
  §4 do plano. Testes unitários com valores calculados à mão.
- [ ] **T-015** ⛔ `engine/greedy.ts`: pré-processamento, ordenação determinística,
  construção gulosa, **registro das alternativas avaliadas**.
- [ ] **T-016** ⛔ `engine/diagnose.ts`: `reasonCode`, causa e encaminhamento computado
  (RF-12, RF-13).
- [ ] **T-017** ⛔ `engine/index.ts`: `allocate()` orquestrando as fases, medindo duração e
  validando a saída contra o schema antes de retornar.
- [ ] **T-018** ⛔ Estratégia `FIRST_FIT` (baseline) no mesmo motor.

**Portão 1:** `tests/engine/known-optimal.test.ts` (nível 4) passando; `allocate()` roda
sobre o seed e produz resultado válido.

## Fase 2 — Suíte de confiança (Dia 2 tarde – Dia 3)

> Esta fase é o coração do desafio. Não a comprima.

- [ ] **T-020** ⛔ `arbitraryScenario()` — gerador fast-check de cenários realistas.
- [ ] **T-021** ⛔ `invariants.test.ts` — INV-01 a INV-08 sobre 200 cenários.
- [ ] **T-022** ⛔ `metamorphic.test.ts` — MR-01 a MR-07, 30 cenários cada.
- [ ] **T-023** ⛔ `baseline-comparison.test.ts` — 50 cenários, AC-05.
- [ ] **T-024** ⛔ `performance.test.ts` — p95 < 3s com 100 equipes / 120 salas (AC-06).
- [ ] **T-025** ⛔ Estender o CI com `test:unit` e `test:perf`; publicar cobertura.
- [ ] **T-026** Corrigir o que a suíte revelar. Espere que MR-03 falhe na primeira execução —
  dependência de ordem é o bug clássico da fase gulosa.

**Portão 2:** suíte inteira verde no CI. Registrar no README a taxa de alocação e o `J`
médio obtidos no seed — é o número de referência para detectar regressão.

## Fase 3 — Refinamento e API (Dia 4)

- [ ] **T-030** `engine/refine.ts`: `RELOCATE`, `SWAP`, `INSERT` com orçamento de tempo.
  Reexecutar a Fase 2 — nenhuma invariante pode quebrar.
- [ ] **T-031** ⛔ `lib/mappers.ts`: Prisma ⇄ tipos do motor + `inputHash` (SHA-256 do
  snapshot normalizado, com chaves ordenadas).
- [ ] **T-032** ⛔ CRUD: `/api/rooms`, `/api/sectors`, `/api/teams`, `/api/constraints`.
- [ ] **T-033** ⛔ `POST /api/optimize` — executa, persiste `OptimizationRun`, devolve
  resultado. Captura de erro grava `EngineError`.
- [ ] **T-034** ⛔ `POST /api/optimize/baseline`.
- [ ] **T-035** ⛔ `GET /api/runs`, `GET /api/runs/[id]`, `POST /api/runs/[id]/decision`
  (idempotente, 409 na segunda escrita).
- [ ] **T-036** ⛔ `POST /api/runs/[id]/overrides` com revalidação e flag de violação.
- [ ] **T-037** `GET /api/comparison` e `GET /api/metrics`.
- [ ] **T-038** ⛔ `tests/api/` conforme §8 da estratégia de testes (AC-08, AC-09).

**Portão 3:** `test:api` verde no CI; fluxo otimizar → auditar → sobrescrever funciona via
`curl`.

## Fase 4 — Interface (Dia 5)

- [ ] **T-040** ⛔ Layout, seletor de perfil (CG / CS) propagando `X-User-Role` e `X-User-Id`.
- [ ] **T-041** ⛔ `/alocacao`: botão **Gerar Alocação Otimizada**, tabela de resultados,
  score e duração visíveis.
- [ ] **T-042** ⛔ Painel de explicabilidade (RF-10, RF-11) — checks item a item e
  alternativas rejeitadas com score.
- [ ] **T-043** ⛔ `/dashboard`: cards (RF-18) + gráfico por andar + mapa dos 9 andares.
- [ ] **T-044** ⛔ `/excecoes`: equipes não alocadas com motivo, causa e encaminhamento.
- [ ] **T-045** ⛔ `/comparacao`: antes × depois com variação percentual.
- [ ] **T-046** `/salas`, `/equipes`, `/restricoes` — CRUD funcional, sem refinamento visual.
- [ ] **T-047** ⛔ Ação de sobrescrita manual na tela de alocação, com diálogo de
  justificativa e alerta de violação.
- [ ] **T-048** `/auditoria` — histórico com filtros e detalhe da execução.
- [ ] **T-049** `/monitoramento` — métricas do motor.
- [ ] **T-050** 🔻 Série temporal das últimas 20 execuções (RF-26).
- [ ] **T-051** 🔻 Pinagem de alocações (RF-17).

**Portão 4:** o roteiro de demonstração (`01-specification.md` §8) executa do início ao fim
sem erro de console.

## Fase 5 — Fechamento (Dia 6)

- [ ] **T-060** 🔻 Teste E2E Playwright do roteiro de demonstração.
- [ ] **T-061** ⛔ README: visão geral, arquitetura, como rodar, como testar, função
  objetivo explicada, limitações conhecidas, uso de IA no desenvolvimento.
- [ ] **T-062** ⛔ Preencher a tabela de rastreabilidade (`03-test-strategy.md` §9) com os
  nomes reais dos testes.
- [ ] **T-063** ⛔ Capturas de evidência: explicabilidade, auditoria, monitoramento,
  exceções, CI verde.
- [ ] **T-064** ⛔ Ensaiar as 5 perguntas da demonstração final (§21 do enunciado).

## Fase 6 — Folga (Dia 7)

Reservado para o que atrasou. Se nada atrasou, use para: um segundo algoritmo de
refinamento comparado ao primeiro pela suíte de baseline (evidência forte de "como sabemos
que não piorou"), ou polimento visual do dashboard.

---

## Ordem de corte

Se o tempo apertar, corte nesta ordem — e apenas nesta:

1. T-060 (E2E)
2. T-051 (pinagem)
3. T-050 (série temporal)
4. T-030 (refinamento — a solução gulosa sozinha já é válida e explicável)
5. Polimento visual de qualquer tela

**Nunca corte:** Fase 2 inteira, T-042 (explicabilidade), T-044 (exceções), T-033/T-036
(auditoria e intervenção), T-025 (CI). São exatamente esses itens que respondem à pergunta
central do desafio.
