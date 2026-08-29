# Plano Técnico — SIGEC

Versão: 1.0 · Deriva de `01-specification.md` · Governado por `00-constitution.md`

---

## 1. Stack

| Camada | Escolha | Justificativa |
|---|---|---|
| Framework | Next.js 15 (App Router) + TypeScript strict | Front e back no mesmo repositório; Route Handlers evitam um segundo serviço |
| UI | Tailwind CSS + shadcn/ui | Componentes prontos e acessíveis; velocidade em 1 semana |
| Gráficos | Recharts | Barras, linhas e pizza suficientes para o dashboard |
| Estado de servidor | TanStack Query | Cache e revalidação após otimizar/sobrescrever |
| Validação | Zod | Um schema serve para API, formulários e validação de saída do motor (AC-03) |
| Persistência | Prisma + SQLite (arquivo local) | Auditoria real e imutável sem infraestrutura |
| Testes | Vitest + fast-check | `fast-check` gera cenários para testes metamórficos e de propriedade |
| E2E | Playwright (1 smoke test) | Cobre o fluxo de demonstração |
| CI | GitHub Actions | Exigência do enunciado |

Versão do motor exposta em `src/engine/version.ts` como `ENGINE_VERSION = "allocation-engine-v1"`.
Incrementar a cada mudança de comportamento do algoritmo ou dos pesos.

## 2. Estrutura de pastas

```
src/
  engine/                    # Artigo I — zero I/O, zero imports de app/
    types.ts                 # AllocationInput, AllocationResult, Explanation...
    constraints.ts           # avaliadores HARD e SOFT
    scoring.ts               # função objetivo e métricas
    greedy.ts                # fase construtiva
    refine.ts                # busca local
    diagnose.ts              # motivos e encaminhamentos (RF-12, RF-13)
    random.ts                # PRNG semeado (mulberry32)
    version.ts
    index.ts                 # allocate()
  app/
    (coordenador-geral)/     # dashboard, salas, alocacao, comparacao, excecoes,
                             # auditoria, monitoramento
    (coordenador-setor)/     # equipes, restricoes
    api/                     # route handlers
  components/
  lib/                       # prisma client, hash, mapeadores db <-> engine
prisma/
  schema.prisma
  seed.ts                    # 9 andares, ~110 salas, 8 setores, ~85 equipes
tests/
  engine/                    # unitários, invariantes, metamórficos, performance
  api/                       # integração
  e2e/
specs/
```

Regra de lint aplicada: `src/engine/**` não pode importar de `src/app/**`, `src/lib/**`,
`@prisma/client` nem `next/*`.

## 3. Modelo de dados (Prisma)

Além das entidades de `01-specification.md` §3:

```prisma
model OptimizationRun {
  id              String   @id @default(cuid())
  createdAt       DateTime @default(now())
  userId          String
  userRole        String
  engineVersion   String
  inputHash       String              // SHA-256 do snapshot normalizado
  params          Json                // pesos, seed, timeBudgetMs, maxIterations
  status          String              // SUCCESS | PARTIAL | FAILED
  teamsAnalyzed   Int
  roomsAnalyzed   Int
  teamsAllocated  Int
  teamsUnallocated Int
  hardViolations  Int                 // esperado 0
  softViolations  Int
  occupancyRate   Float
  score           Float
  durationMs      Int
  result          Json                // AllocationResult completo
  decision        String?             // ACCEPTED | REJECTED | null
  decidedAt       DateTime?
  overrides       Override[]
}

model Override {
  id             String   @id @default(cuid())
  runId          String
  run            OptimizationRun @relation(fields: [runId], references: [id])
  teamId         String
  fromRoomId     String?
  toRoomId       String?
  userId         String
  justification  String
  overridesHardConstraint Boolean @default(false)
  createdAt      DateTime @default(now())
}

model EngineError {
  id        String   @id @default(cuid())
  runId     String?
  message   String
  stack     String?
  createdAt DateTime @default(now())
}
```

`OptimizationRun` e `Override` são *append-only*: a camada de dados expõe apenas `create`
e `findMany` para essas tabelas (Artigo VII). Exceção única: `decision` e `decidedAt`,
gravados uma vez via operação dedicada que rejeita segunda escrita.

## 4. Função objetivo

Score global normalizado em 0–100:

```
J = 100 × (0.40·A + 0.30·O + 0.15·P + 0.10·S + 0.05·C)
```

| Símbolo | Métrica | Fórmula |
|---|---|---|
| `A` | Taxa de alocação | equipes alocadas ÷ total de equipes |
| `O` | Ocupação ponderada | Σ pessoas alocadas ÷ Σ capacidade das salas utilizadas |
| `P` | Satisfação de proximidade | pares `TEAM_PROXIMITY` atendidos ÷ total de pares |
| `S` | Satisfação de restrições flexíveis | restrições SOFT atendidas ÷ total ativas |
| `C` | Compacidade por setor | `1 − (média de andares distintos por setor − 1) ÷ 8` |

Convenções: se um denominador é zero, a métrica vale `1` (não penaliza o que não existe).
`A` domina os pesos porque alocar uma equipe a mais quase sempre vale mais que refinar a
ocupação das já alocadas. Pesos ficam em `EngineParams` e são gravados na auditoria — mudar
peso muda a versão do motor.

**Score local** de uma candidata `(equipe t, sala r)`, usado na fase gulosa:

```
score(t, r) = 100·fit(t,r)
            + 15·(r.floor === t.preferredFloor ? 1 : 0)
            + 20·proximityBonus(t, r)          // vizinhos já alocados no mesmo andar / adjacente
            − 25·specialtyWaste(t, r)          // usar LAB/AUDITORIUM sem necessidade
            − 10·|r.floor − centroideDoSetor(t)| / 8

fit(t,r) = t.size / r.capacity                 // ∈ (0, 1]
```

`fit` sozinho já resolve o exemplo do enunciado: equipe de 12 em sala de 15 obtém 0,80;
na sala de 80, 0,15. `specialtyWaste` impede que um laboratório vire sala de reunião só
porque o encaixe de capacidade era bom.

## 5. Algoritmo

**Fase 0 — Pré-processamento.** Para cada equipe, calcular o conjunto viável de salas
aplicando todos os avaliadores `HARD`. Guardar o tamanho do conjunto (usado na ordenação e
no diagnóstico). Equipes com conjunto vazio já são conhecidas como infactíveis.

**Fase 1 — Ordenação.** `priority` asc → `|candidatas|` asc (mais restrita primeiro) →
`size` desc → `id` asc. O último critério garante determinismo (Artigo II).

**Fase 2 — Construção gulosa.** Para cada equipe na ordem, avaliar todas as candidatas
ainda viáveis no estado corrente (capacidade remanescente no turno, conflitos, separação
de setores), escolher a de maior `score(t, r)` e registrar as alternativas avaliadas com
seus scores — é isso que alimenta a explicabilidade (RF-10). Empate resolvido por
`room.id` ascendente.

**Fase 3 — Refinamento (busca local).** A partir da solução gulosa, aplicar movimentos até
esgotar `timeBudgetMs` (padrão 2.000 ms) ou `maxIterations` (padrão 5.000), ou até 500
iterações sem melhoria:

- `RELOCATE` — mover uma equipe para outra sala viável;
- `SWAP` — trocar as salas de duas equipes;
- `INSERT` — tentar encaixar uma equipe não alocada deslocando outra.

Aceita-se o movimento apenas se `J` aumentar (hill climbing estrito). A ordem dos
movimentos vem do PRNG semeado. Movimentos que gerariam violação rígida sequer são
enumerados (Artigo III). Alocações "pinadas" pelo usuário (RF-17) são congeladas.

**Fase 4 — Diagnóstico.** Para cada equipe não alocada, determinar o motivo:

```
NO_ROOM_WITH_SUFFICIENT_CAPACITY
NO_ROOM_WITH_REQUIRED_RESOURCES
NO_ACCESSIBLE_ROOM
FLOOR_RESTRICTION_TOO_NARROW
BLOCKED_BY_SECTOR_RESERVATION
BLOCKED_BY_SECTOR_SEPARATION
ALL_CANDIDATES_OCCUPIED_IN_SHIFT
```

O motivo é o **primeiro filtro que zerou o conjunto viável**, aplicando os filtros na ordem
acima. Encaminhamento (RF-13): reexecutar a checagem de viabilidade da equipe desativando
uma restrição por vez; reportar quais desativações produziriam candidatas e quantas. Se
nenhuma resolver, reportar o maior `capacity` disponível e sugerir divisão
(`sugestão: dividir em ⌈size / maiorCapacidade⌉ subequipes`).

**Baseline (RF-09).** `firstFit`: percorre equipes na ordem de cadastro e escolhe a
primeira sala disponível com `capacity >= size`, ignorando restrições flexíveis. Representa
a alocação manual atual. Roda no mesmo motor, com `params.strategy = "FIRST_FIT"`, para
que ambas as soluções sejam medidas pela mesma função `J`.

## 6. Contratos de API

Todas as respostas de erro seguem `{ error: { code, message, details? } }`.

| Método | Rota | Descrição |
|---|---|---|
| `GET/POST` | `/api/rooms` | listar / criar salas |
| `PATCH/DELETE` | `/api/rooms/[id]` | editar / inativar |
| `GET/POST` | `/api/sectors` | setores |
| `GET/POST` | `/api/teams` | equipes (filtro `?sectorId=`) |
| `PATCH/DELETE` | `/api/teams/[id]` | |
| `GET/POST` | `/api/constraints` | restrições |
| `PATCH` | `/api/constraints/[id]` | ativar/desativar |
| `POST` | `/api/optimize` | executa o motor, persiste `OptimizationRun`, devolve `AllocationResult` |
| `POST` | `/api/optimize/baseline` | executa `FIRST_FIT`, persiste run marcado como baseline |
| `GET` | `/api/runs` | histórico paginado (`?userId=&from=&to=`) |
| `GET` | `/api/runs/[id]` | detalhe + sobrescritas |
| `POST` | `/api/runs/[id]/decision` | `{ decision: "ACCEPTED" \| "REJECTED" }` — idempotente, rejeita segunda escrita |
| `POST` | `/api/runs/[id]/overrides` | `{ teamId, toRoomId, justification }` — revalida e marca violação |
| `GET` | `/api/comparison?baselineRunId=&optimizedRunId=` | indicadores lado a lado |
| `GET` | `/api/metrics` | agregados de observabilidade (RF-25, RF-26) |

### `POST /api/optimize`

Request:
```json
{ "seed": 42, "timeBudgetMs": 2000, "weights": { "A": 0.4, "O": 0.3, "P": 0.15, "S": 0.1, "C": 0.05 },
  "pinnedAllocations": [{ "teamId": "t-12", "roomId": "r-704" }] }
```

Response (`AllocationResult`):
```json
{
  "runId": "clx...",
  "engineVersion": "allocation-engine-v1",
  "score": 84.2,
  "metrics": { "A": 0.94, "O": 0.87, "P": 0.80, "S": 0.92, "C": 0.75,
               "occupancyRate": 0.84, "idleSeats": 580,
               "hardViolations": 0, "softViolations": 3 },
  "durationMs": 1834,
  "allocations": [
    {
      "teamId": "t-12", "teamName": "Desenvolvimento A", "teamSize": 42,
      "roomId": "r-704", "roomCode": "704", "floor": 7, "capacity": 45, "shift": "FULL_DAY",
      "occupancy": 0.933,
      "explanation": {
        "summary": "Melhor equilíbrio entre ocupação (93%) e proximidade com Desenvolvimento B.",
        "checks": [
          { "constraint": "MIN_CAPACITY", "status": "PASS", "detail": "42 ≤ 45" },
          { "constraint": "REQUIRE_RESOURCE", "status": "PASS", "detail": "PROJECTOR, VIDEOCONF presentes" },
          { "constraint": "ALLOWED_FLOORS", "status": "PASS", "detail": "andar 7 ∈ {7,8,9}" },
          { "constraint": "TEAM_PROXIMITY", "status": "PASS", "detail": "Desenvolvimento B no andar 7" }
        ],
        "alternativesEvaluated": 5,
        "topAlternatives": [
          { "roomCode": "802", "capacity": 50, "score": 71.2, "reason": "ocupação 84%, andar distante do setor" },
          { "roomCode": "706", "capacity": 60, "score": 62.0, "reason": "28 assentos ociosos" },
          { "roomCode": "901", "capacity": 45, "score": 58.4, "reason": "quebra proximidade com Desenvolvimento B" }
        ],
        "decidingFactor": "fit"
      }
    }
  ],
  "unallocated": [
    {
      "teamId": "t-40", "teamName": "Delta", "sectorId": "s-ops", "size": 92,
      "reasonCode": "NO_ROOM_WITH_SUFFICIENT_CAPACITY",
      "reason": "Nenhuma sala do prédio comporta 92 pessoas.",
      "unmetConstraint": "MIN_CAPACITY",
      "cause": "Maior capacidade disponível: 80 (Auditório 101).",
      "suggestion": "Dividir a equipe em 2 subequipes de até 80 pessoas, ou avaliar uso do auditório em dois turnos."
    }
  ],
  "hardViolations": []
}
```

## 7. Telas

| Rota | Perfil | Conteúdo |
|---|---|---|
| `/dashboard` | CG | cards (RF-18), gráfico por andar, mapa dos 9 andares (RF-19, RF-20) |
| `/salas` | CG | CRUD de salas com filtros por andar, tipo e recursos |
| `/equipes` | CS | CRUD de equipes do setor + headcount |
| `/restricoes` | CG/CS | lista com toggle ativo/inativo e formulário por tipo |
| `/alocacao` | CG | botão **Gerar Alocação Otimizada**, tabela de resultados, painel lateral de explicabilidade, ação de sobrescrever, pinagem |
| `/comparacao` | CG | tabela antes × depois com variação percentual |
| `/excecoes` | CG | equipes não alocadas com motivo e encaminhamento |
| `/auditoria` | CG | histórico de execuções, filtros, detalhe com parâmetros e hash |
| `/monitoramento` | CG | métricas do motor + série das últimas 20 execuções |

O mapa de andares é uma grade CSS: 9 linhas (andares) × N células (salas), cor por faixa de
ocupação, tooltip com código, capacidade e equipe alocada. Não usar biblioteca de mapas.

## 8. Dados de seed

`prisma/seed.ts` gera, com PRNG semeado (seed fixa `20260101` — o seed também precisa ser
determinístico para os testes comparativos):

- 9 andares, ~110 salas (capacidades 4–80, mistura de tipos e recursos, ~35% acessíveis,
  3 salas reservadas a setores, 5 indisponíveis);
- 8 setores com headcount somando ~7.000;
- ~85 equipes com tamanhos 4–92 (inclui deliberadamente a Equipe Delta de 92 pessoas, sem
  solução, para demonstrar RF-12);
- ~12 restrições ativas cobrindo todos os `kind` de 3.4.

## 9. Riscos e mitigações

| Risco | Mitigação |
|---|---|
| Refinamento estoura o orçamento de tempo (AC-06) | `timeBudgetMs` verificado a cada iteração; a fase gulosa sozinha já produz solução válida |
| Hill climbing preso em ótimo local | Aceitável para MVP; documentado como limitação conhecida na demonstração |
| Teste metamórfico de relaxamento falha por natureza heurística | Tolerância ε explícita e justificada (ver `03-test-strategy.md` §4) |
| Escopo maior que a semana | Ordem de corte definida em `04-tasks.md`: E2E, série temporal e pinagem são os primeiros a cair |
