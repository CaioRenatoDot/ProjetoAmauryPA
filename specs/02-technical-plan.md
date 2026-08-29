# Plano Técnico — SIGEC

Versão: 1.1 · Deriva de `01-specification.md` · Governado por `00-constitution.md` ·
Decisões registradas em `05-decisoes-arquiteturais.md`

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
Incrementar a cada mudança de comportamento do algoritmo ou dos pesos. Os pesos vivem em
`src/engine/weights.ts` e são versionados junto com essa constante (D-15).

## 2. Estrutura de pastas

```
src/
  engine/                    # Artigo I — zero I/O, zero imports de app/
    types.ts                 # AllocationInput, AllocationResult, Explanation...
    constraints.ts           # avaliadores estáticos e dinâmicos, HARD e SOFT
    scoring.ts               # função objetivo e métricas
    weights.ts               # pesos de J — constante versionada (D-15)
    greedy.ts                # uma construção gulosa
    portfolio.ts             # K construções, escolhe a de maior J (D-03)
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
  seed.ts                    # 9 andares, 110 salas, 8 setores, 85 equipes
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
  params          Json                // pesos, seed, maxIterations, timeBudgetMs, K, now
  strategy        String              // PORTFOLIO | FIRST_FIT
  isBaseline      Boolean  @default(false)
  status          String              // SUCCESS | PARTIAL | FAILED
  teamsAnalyzed   Int
  roomsAnalyzed   Int
  teamsAllocated  Int
  teamsUnallocated Int
  hardViolationCount Int              // esperado 0
  softViolations  Int
  occupancy       Float               // métrica O (slots ocupados) — ver §4
  buildingOccupancy Float             // ocupação do prédio — ver §4
  idleSeats       Int
  score           Float               // J
  durationMs      Int                 // medido NA ROTA, não no motor (D-02)
  budgetExceeded  Boolean  @default(false)
  result          Json                // AllocationResult completo
  overrides       Override[]
  decisions       RunDecision[]
}

model RunDecision {
  id             String   @id @default(cuid())
  runId          String
  run            OptimizationRun @relation(fields: [runId], references: [id])
  decision       String              // ACCEPTED | REJECTED
  userId         String
  justification  String?
  createdAt      DateTime @default(now())

  @@unique([runId])                  // uma decisão por run; a segunda tentativa vira 409
}

model CurrentAllocation {
  id         String   @id @default("current")   // linha única
  runId      String
  updatedAt  DateTime @updatedAt
  updatedBy  String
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

`OptimizationRun`, `Override` e `RunDecision` são *append-only*: a camada de dados expõe
apenas `create` e `findMany` para essas tabelas (Artigo VII). **Sem exceção** — foi por isso
que `decision`/`decidedAt` saíram do run e viraram tabela própria (D-09).

`CurrentAllocation` é a única tabela mutável do domínio de execução. Ela é um **ponteiro**
para o run vigente, não um registro histórico: a sequência de qual run esteve vigente e
quando é reconstruível a partir de `RunDecision`. Só é escrita quando uma decisão
`ACCEPTED` é gravada.

## 4. Função objetivo

Score global normalizado em 0–100:

```
J = 100 × (0.40·A + 0.30·O + 0.15·P + 0.10·S + 0.05·C)
```

| Símbolo | Métrica | Fórmula |
|---|---|---|
| `A` | Taxa de alocação | equipes alocadas ÷ total de equipes |
| `O` | Aproveitamento dos slots em uso | Σ pessoas nos slots ocupados ÷ Σ capacidade dos slots ocupados |
| `P` | Satisfação de proximidade | pares `TEAM_PROXIMITY` atendidos ÷ total de pares |
| `S` | Satisfação de restrições flexíveis | restrições SOFT atendidas ÷ total ativas |
| `C` | Compacidade por setor | `1 − (média de andares distintos por setor − 1) ÷ 8` |

Convenções: se um denominador é zero, a métrica vale `1` (não penaliza o que não existe).
`A` domina os pesos porque alocar uma equipe a mais quase sempre vale mais que refinar a
ocupação das já alocadas.

**Os pesos não são parâmetro de requisição.** Vivem em `engine/weights.ts` como constante,
são versionados junto com `ENGINE_VERSION` e gravados na auditoria a cada execução. O schema
Zod de entrada do motor valida **soma = 1 ± 1e-6** (D-15). Runs com pesos diferentes não são
comparáveis, e comparar runs é a função da auditoria e do nível 3 de testes.

### 4.1 As três métricas de ocupação

Nomes distintos para grandezas distintas — "ocupação" sozinha é ambígua e está proibida no
código e na UI (D-10). Slot = `(sala, turno)`; uma equipe `FULL_DAY` conta em dois slots.

| Nome | Fórmula | Faixa | Onde aparece |
|---|---|---|---|
| `O` | Σ pessoas nos slots **ocupados** ÷ Σ capacidade dos slots **ocupados** | (0, 1] | componente de `J`; AC-05 |
| `buildingOccupancy` | Σ pessoas-slot ÷ (Σ capacidade das salas `available` × 2 turnos) | [0, 1] | card "ocupação do prédio" (RF-18) |
| `idleSeats` | Σ (capacidade − pessoas) sobre os slots **ocupados** | ≥ 0 | card "assentos ociosos" (RF-18) |

`O` responde "usamos bem o espaço que decidimos usar?". `buildingOccupancy` responde "quanto
do prédio está em uso?". Como `O` só olha slots ocupados, ela está sempre em (0, 1] — é isso
que mantém `J` dentro de 0–100 (INV-08). O campo `occupancyRate` do rascunho anterior deixa
de existir.

### 4.2 Score local

De uma candidata `(equipe t, slot da sala r)`, usado dentro de cada construção gulosa:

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

Os três termos restantes (D-08):

```
proximityBonus(t, r) ∈ [0, 1]
  = média, sobre os parceiros de proximidade de t JÁ alocados, de:
      1,0  se mesmo andar
      0,5  se |Δandar| = 1
      0    caso contrário
  Sem parceiros alocados ⇒ 0.

specialtyWaste(t, r) ∈ {0, 1}
  = 1 se r.type ∈ {LAB, AUDITORIUM} e t.requiredResources não intersecta os
        recursos característicos do tipo
        (LAB: LAB_BENCH, HIGH_POWER · AUDITORIUM: SOUND_SYSTEM)
  = 0 caso contrário.

centroideDoSetor(t)
  = média dos andares das equipes já alocadas do setor de t.
  Sem equipes alocadas ⇒ o termo inteiro (−10·|Δ|/8) vale 0.
```

O score local é **ordinal**: serve só para ranquear candidatas dentro de uma decisão, não é
normalizado e não é comparável entre execuções. Quem cumpre esse papel é `J`. Os três termos
acima dependem do estado parcial da solução, o que é aceitável justamente porque o score é
local — e é o que torna a ordem de construção relevante, motivando o portfólio de §5.

### 4.3 `decidingFactor` — derivado, e comparativo

"Por que esta sala venceu" é uma pergunta **comparativa**. O fator decisivo é o termo que mais
contribuiu para a **diferença** entre a vencedora e a segunda colocada:

```
contribuicao(termo) = termo(vencedora) − termo(segunda)
decidingFactor      = argmax_termo contribuicao(termo)     // diferença COM SINAL
```

A diferença é com sinal, não em valor absoluto: um termo em que a vencedora está *pior* não
explica a vitória dela. Empate na diferença é resolvido pela ordem de `SCORE_TERMS`
(`FIT`, `PREFERRED_FLOOR`, `PROXIMITY`, `SPECIALTY_WASTE`, `SECTOR_CENTROID`), o que mantém a
justificativa determinística (Artigo II).

**Por que não o maior termo em valor absoluto.** `FIT` costuma ser o maior termo em *todas*
as candidatas — ele parte de 100 e os demais são bônus de 15 ou 20. Apontá-lo como decisivo
seria verdadeiro e inútil: não diz por que **esta** sala venceu, apenas que salas costumam ter
capacidade. No exemplo trabalhado abaixo, `FIT` é o maior termo das duas candidatas e o fator
decisivo é `PREFERRED_FLOOR`.

Dois valores não são termos do score:

| Valor | Quando |
|---|---|
| `ONLY_CANDIDATE` | havia uma única sala viável; não houve comparação |
| `TIE_BREAK_ID` | as duas primeiras empataram em **todos** os termos e a escolha coube ao desempate por `room.id` |

`TIE_BREAK_ID` existe porque a alternativa era mentir. Duas salas idênticas em capacidade,
andar, tipo e recursos produzem scores idênticos — e o seed tem casos assim. Nomear um termo
qualquer nessa situação inventaria uma razão que não existiu.

**Exemplo trabalhado.** Equipe Desenvolvimento A (42 pessoas, setor Tecnologia, andar
preferido 7), com Desenvolvimento B já no andar 7 e o centroide do setor em 8:

| Termo | Sala 704 (cap. 45, andar 7) | Sala 802 (cap. 50, andar 8) | Diferença |
|---|---|---|---|
| `FIT` | 100 × 42/45 = **93,33** | 100 × 42/50 = **84,00** | +9,33 |
| `PREFERRED_FLOOR` | 15 | 0 | **+15,00** |
| `PROXIMITY` | 20 × 1,0 = 20 | 20 × 0,5 = 10 | +10,00 |
| `SPECIALTY_WASTE` | 0 | 0 | 0 |
| `SECTOR_CENTROID` | −10 × \|7−8\| / 8 = −1,25 | −10 × \|8−8\| / 8 = 0 | −1,25 |
| **total** | **127,08** | **94,00** | +33,08 |

`decidingFactor = PREFERRED_FLOOR`. Verificado em
`tests/engine/scoring.test.ts › exemplo conferido à mão`.

## 5. Algoritmo

**Fase 0 — Pré-processamento estático.** Para cada equipe, calcular o conjunto viável de
salas aplicando **apenas os avaliadores estáticos** — `MIN_CAPACITY`, `REQUIRE_RESOURCE`,
`REQUIRE_ACCESSIBILITY`, `ALLOWED_FLOORS`, `ROOM_RESERVED` e disponibilidade da sala.
Guardar o tamanho do conjunto (usado na ordenação e no diagnóstico). Equipes com conjunto
estático vazio já são conhecidas como `INFEASIBLE_FROM_START`.

Os avaliadores **dinâmicos** — `NO_TIME_CONFLICT` e `SECTOR_SEPARATION` — não entram aqui:
dependem do estado parcial da solução e são avaliados na Fase 2, no momento da seleção
(D-07). A tentativa de pré-computá-los produziria um conjunto "viável" que não corresponde a
nenhum estado real.

**Fase 1 — Ordenação.** `priority` asc → `|candidatas estáticas|` asc (mais restrita
primeiro) → `size` desc → `id` asc. O último critério garante determinismo (Artigo II).

**Agrupamento de proximidade.** Depois de ordenar, as equipes ligadas por
`TEAM_PROXIMITY` são reagrupadas para ficarem consecutivas na fila, por componente conexa,
preservando a ordem base entre os grupos e dentro de cada grupo. O objetivo é permitir que
`proximityBonus` — que só age com a parceira já alocada (D-08) — seja exercido.

É ajuste de **heurística de ordenação**, não da função objetivo: `J` não muda. A medição
sobre o seed está em D-29, e ela mostra que o agrupamento não melhorou o resultado — o peso
de `PROXIMITY` (20) não compete com `FIT` (até 100).

**Normalização da entrada.** `allocate()` ordena salas, setores, equipes e restrições por
`id` ascendente antes de qualquer decisão. Sem isso a saída dependeria da ORDEM DO ARRAY:
a construção `k = 0` é o first-fit, que percorre na ordem de chegada (RF-09), e quando ela
vence o portfólio essa dependência vaza para o resultado. MR-03 detectou o problema, com `A`
saltando de 0,44 para 0,56 só por inverter os arrays. “Ordem de cadastro” passa a significar
**ordem de `id` ascendente**.

**Fase 2 — Construção gulosa.** Para cada equipe na ordem, enumerar os slots candidatos
— salas do conjunto estático cujos slots exigidos pelo turno da equipe estejam **livres** e
que não violem `SECTOR_SEPARATION` no estado corrente —, escolher o de maior `score(t, r)` e
registrar todas as candidatas pontuadas com seus scores: é isso que alimenta a
explicabilidade (RF-10). Empate resolvido por `room.id` ascendente.

Alocações pinadas (RF-17) são aplicadas antes de tudo e nunca reavaliadas (AC-10).

**Fase 3 — Portfólio multi-start.** Em vez de refinar uma solução por busca local, o motor
executa `K` construções gulosas **independentes** e devolve a de maior `J` (D-03):

| `k` | Ordenação usada |
|---|---|
| 0 | `FIRST_FIT` — ordem de cadastro, primeira sala com `capacity >= size` (é o baseline do RF-09) |
| 1 | Ordenação padrão da Fase 1 |
| 2 … K−1 | Ordenação padrão perturbada: `floor(n/10)` trocas de pares escolhidas pelo PRNG semeado |

Padrão `K = 5`; perfil de testes `TEST_PARAMS` usa `K = 3`. Empate em `J` resolvido pelo
menor `k`, o que mantém o determinismo.

**Regra de dominância na seleção** (D-22). O vencedor não é o `argmax J` sobre todas as
candidatas, e sim sobre as que não regridem em número de equipes alocadas:

```
elegíveis = { c ∈ candidatas : teamsAllocated(c) >= teamsAllocated(first-fit) }
vencedor  = argmax_{c ∈ elegíveis} J(c)          // empate: menor k
```

O first-fit satisfaz a condição trivialmente, logo **o conjunto elegível nunca é vazio**. Se
nenhuma outra candidata qualificar, o first-fit vence e o resultado registra
`selectionNote: 'DOMINANCE_GUARD_ACTIVE'` — sinal de que a diversificação não produziu nada
melhor naquele cenário, e um dado de qualidade a observar.

`J` continua sendo a única função objetivo: a regra atua **apenas na seleção do vencedor**,
não na avaliação das soluções. Com ela, `J(vencedor) ≥ J(first-fit)` e
`teamsAllocated(vencedor) ≥ teamsAllocated(first-fit)` valem ambas **por construção** — é o
que sustenta AC-05 e INV-11.

A garantia é **interna a um portfólio**: o vencedor nunca é pior que o first-fit calculado
sobre a mesma entrada. Ela não torna o motor monotônico entre entradas diferentes, e por isso
MR-01, MR-04 e MR-05 continuam sendo assertivas estatísticas (D-04).

Parada (Artigo II, D-02): `maxIterations` (padrão 200.000) limita o total de avaliações de
candidatas `(equipe, slot)` somadas às `K` construções e é o **único limite com efeito sobre
a saída**. `timeBudgetMs` (padrão 2.000) é válvula de segurança consultada **entre**
construções, via `params.clock`; se disparar, o motor devolve a melhor construção
**completa** obtida até ali e marca `budgetExceeded: true`. Sob o relógio constante dos
testes ela nunca dispara.

O que se perdeu ao abandonar a busca local: capacidade de escapar de ótimos locais por
movimentos finos. O que se ganhou: explicações que continuam verdadeiras (nenhuma alocação é
movida após ser justificada — Artigo V), determinismo trivial e uma suíte de testes que roda
em segundos. A limitação está registrada no README.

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

Antes do código de motivo, o diagnóstico classifica o **estado de infactibilidade** (D-07):

- `INFEASIBLE_FROM_START` — conjunto estático vazio já na Fase 0. O motivo é o **primeiro
  filtro estático que zerou o conjunto**, aplicando os filtros na ordem acima. Os seis
  primeiros códigos pertencem a este estado.
- `EXHAUSTED_DURING_CONSTRUCTION` — conjunto estático não vazio, mas todos os slots foram
  bloqueados dinamicamente. Os códigos possíveis são `ALL_CANDIDATES_OCCUPIED_IN_SHIFT` e
  `BLOCKED_BY_SECTOR_SEPARATION`, conforme o bloqueio predominante.

Um código de motivo estático nunca aparece com `EXHAUSTED_DURING_CONSTRUCTION`, e
vice-versa — a coerência entre estado e código é verificada por INV-06.

Encaminhamento (RF-13): reexecutar a checagem de viabilidade da equipe desativando uma
restrição por vez; reportar quais desativações produziriam candidatas e quantas. Se nenhuma
resolver, reportar o maior `capacity` disponível e sugerir divisão
(`sugestão: dividir em ⌈size / maiorCapacidade⌉ subequipes`).

**Baseline (RF-09).** `firstFit`: percorre equipes na ordem de cadastro e escolhe a
primeira sala disponível com `capacity >= size` e slots livres, ignorando restrições
flexíveis. Representa a alocação manual atual. Roda no mesmo motor, com
`params.strategy = "FIRST_FIT"` (`K = 1`), para que ambas as soluções sejam medidas pela
mesma função `J` — e é também a construção `k = 0` do portfólio.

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
| `POST` | `/api/runs/[id]/decision` | `{ decision: "ACCEPTED" \| "REJECTED", justification? }` — cria `RunDecision`; segunda escrita retorna 409; `ACCEPTED` atualiza `CurrentAllocation` |
| `POST` | `/api/runs/[id]/overrides` | `{ teamId, toRoomId, justification }` — revalida e marca violação |
| `POST` | `/api/allocations/validate` | `{ teamId, roomId }` — revalidação em tempo real do RF-15; devolve `checks[]` e `hardViolations[]` sem persistir nada |
| `GET` | `/api/comparison?baselineRunId=&optimizedRunId=` | indicadores lado a lado — **o mesmo conjunto de métricas para os dois runs** (AC-12) |
| `GET` | `/api/metrics` | agregados de observabilidade (RF-25, RF-26); **exclui runs com `isBaseline = true`** (AC-13) |

### `EngineParams` — contrato completo

| Campo | Tipo | Padrão | Observação |
|---|---|---|---|
| `seed` | int | 42 | alimenta o PRNG de `engine/random.ts` |
| `now` | int (epoch ms) | — | única fonte de tempo de negócio no motor (Artigo I) |
| `clock` | `() => number` | `() => params.now` | relógio injetado; o padrão é constante e nunca dispara o orçamento |
| `strategy` | `'PORTFOLIO' \| 'FIRST_FIT'` | `'PORTFOLIO'` | |
| `K` | int | 5 (`TEST_PARAMS`: 3) | número de construções do portfólio |
| `maxIterations` | int | 200.000 | **único limite com efeito sobre a saída** |
| `timeBudgetMs` | int | 2.000 | válvula de segurança; dispara `budgetExceeded` |
| `pinnedAllocations` | `{teamId, roomId}[]` | `[]` | nunca reavaliadas (AC-10) |

Os **pesos não entram aqui**: são constante de `engine/weights.ts` (D-15). São gravados na
auditoria a cada execução para que runs antigos permaneçam interpretáveis.

### `POST /api/optimize`

Request:
```json
{ "seed": 42, "K": 5, "maxIterations": 200000, "timeBudgetMs": 2000,
  "pinnedAllocations": [{ "teamId": "t-12", "roomId": "r-704" }] }
```

A rota preenche `now`, injeta o relógio real, mede a duração e persiste o `OptimizationRun`.

Response (`AllocationResult`):
```json
{
  "runId": "clx...",
  "engineVersion": "allocation-engine-v1",
  "strategy": "PORTFOLIO",
  "winningStart": 1,
  "selectionNote": null,
  "budgetExceeded": false,
  "score": 84.2,
  "metrics": { "A": 0.94, "O": 0.87, "P": 0.80, "S": 0.92, "C": 0.75,
               "buildingOccupancy": 0.61, "idleSeats": 580,
               "hardViolations": 0, "softViolations": 3 },
  "durationMs": 1834,
  "allocations": [
    {
      "teamId": "t-12", "teamName": "Desenvolvimento A", "teamSize": 42,
      "roomId": "r-704", "roomCode": "704", "floor": 7, "capacity": 45, "shift": "FULL_DAY",
      "occupancy": 0.933,
      "explanation": {
        "summary": "Melhor ocupação disponível (93%); em troca, abriu mão da proximidade com Desenvolvimento B.",
        "checks": [
          { "constraint": "MIN_CAPACITY", "severity": "HARD", "status": "PASS", "detail": "42 ≤ 45" },
          { "constraint": "REQUIRE_RESOURCE", "severity": "HARD", "status": "PASS", "detail": "PROJECTOR, VIDEOCONF presentes" },
          { "constraint": "ALLOWED_FLOORS", "severity": "HARD", "status": "PASS", "detail": "andar 7 ∈ {7,8,9}" },
          { "constraint": "TEAM_PROXIMITY", "severity": "SOFT", "status": "NOT_MET", "detail": "Desenvolvimento B no andar 3; diferença de 4 andares" }
        ],
        "alternativesEvaluated": 5,
        "topAlternatives": [
          { "roomCode": "802", "capacity": 50, "score": 71.2, "reason": "ocupação 84%, andar distante do setor" },
          { "roomCode": "706", "capacity": 60, "score": 62.0, "reason": "28 assentos ociosos" },
          { "roomCode": "901", "capacity": 45, "score": 58.4, "reason": "quebra proximidade com Desenvolvimento B" }
        ],
        "decidingFactor": "PREFERRED_FLOOR"
      }
    }
  ],
  "unallocated": [
    {
      "teamId": "t-40", "teamName": "Delta", "sectorId": "s-ops", "size": 92,
      "state": "INFEASIBLE_FROM_START",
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
| `/excecoes` | CG | equipes não alocadas, agrupadas pelos dois estados de infactibilidade (RF-12), com motivo, causa e encaminhamento |
| `/auditoria` | CG | histórico de execuções, filtros, detalhe com parâmetros e hash |
| `/monitoramento` | CG | métricas do motor + série das últimas 20 execuções |

O mapa de andares é uma grade CSS: 9 linhas (andares) × N células (salas), cor por faixa de
ocupação, tooltip com código, capacidade e equipe alocada. Não usar biblioteca de mapas.

## 8. Dados de seed

`prisma/seed.ts` gera, com PRNG semeado (seed fixa `20260101` — o seed também precisa ser
determinístico para os testes comparativos):

- 9 andares, **110 salas** (capacidades 4–80, mistura de tipos e recursos, ~35% acessíveis,
  3 salas reservadas a um setor cada, 5 indisponíveis) ⇒ 210 slots alocáveis;
- 8 setores com headcount somando ~7.000 — dado de **contexto**, não denominador (D-11);
- **85 equipes** com tamanhos 4–92, somando ~3.000 pessoas — a população que disputa espaços
  compartilhados. Inclui deliberadamente a Equipe Delta de 92 pessoas, sem solução, para
  demonstrar RF-12;
- **12 restrições** ativas cobrindo todos os `kind` de 3.4, incluindo ao menos um caso que
  produza `EXHAUSTED_DURING_CONSTRUCTION`, para que a tela de exceções mostre os dois estados.

Benchmark de desempenho usa dimensões próprias: **120 salas e 100 equipes** (AC-06).

## 9. Riscos e mitigações

| Risco | Mitigação |
|---|---|
| Portfólio estoura o orçamento de tempo (AC-06) | `timeBudgetMs` verificado entre construções; qualquer construção isolada já é solução válida, e o resultado devolvido é sempre completo |
| Guloso preso em solução mediocre | `K` construções diversificadas em vez de uma; limitação documentada no README — não garantimos otimalidade |
| Relação metamórfica monotônica falha por natureza heurística | Assertivas estatísticas sobre corpus fixo, com limiar de 90% e ε versionados (`03-test-strategy.md` §4) |
| Suíte lenta demais para rodar a cada push | Perfil `TEST_PARAMS` com `K = 3`; meta de 90 s para `test:unit`; se estourar, reduz-se o corpus e nunca as asserções |
| `budgetExceeded` produz run não reprodutível | Flag persistido e exibido na auditoria; nos testes o relógio é constante e o flag é sempre falso |
| Escopo maior que a semana | Ordem de corte definida em `04-tasks.md`: E2E, interface de pinagem, série temporal e redução de `K` são os primeiros a cair |
