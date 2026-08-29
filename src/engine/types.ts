// Tipos do domínio do motor de alocação — T-010.
//
// FRONTEIRA (Artigo I). Nada aqui deriva do Prisma. Os enums que também existem
// no banco são declarados de novo, de propósito: a duplicação é o que permite os
// 200 cenários de invariante da T-021 rodarem sem tocar em SQLite, e o que impede
// que uma coluna renomeada numa migração quebre o motor. A conversão entre os dois
// lados acontece em um único lugar, `lib/mappers.ts` (T-031).
//
// Os enums são tuplas `as const` porque servem a dois consumidores: a união
// literal de TypeScript aqui, e o `z.enum` de `schema.ts`. Uma fonte, dois usos —
// acrescentar um valor em um lugar só deixa de ser possível.

// ---------------------------------------------------------------------------
// Enums do domínio
// ---------------------------------------------------------------------------

export const ROOM_TYPES = [
  "MEETING",
  "TRAINING",
  "AUDITORIUM",
  "LAB",
  "PROJECT",
  "COLLAB",
] as const;
export type RoomType = (typeof ROOM_TYPES)[number];

export const ROOM_RESOURCES = [
  "PROJECTOR",
  "VIDEOCONF",
  "WHITEBOARD",
  "LAB_BENCH",
  "HIGH_POWER",
  "SOUND_SYSTEM",
] as const;
export type RoomResource = (typeof ROOM_RESOURCES)[number];

/** Turno de uma equipe. `FULL_DAY` não é um slot: ocupa os dois (D-01). */
export const SHIFTS = ["MORNING", "AFTERNOON", "FULL_DAY"] as const;
export type Shift = (typeof SHIFTS)[number];

/** Turnos que existem como slot físico. Só estes dois. */
export const SLOT_SHIFTS = ["MORNING", "AFTERNOON"] as const;
export type SlotShift = (typeof SLOT_SHIFTS)[number];

export const CONSTRAINT_KINDS = [
  "MIN_CAPACITY",
  "NO_TIME_CONFLICT",
  "REQUIRE_RESOURCE",
  "REQUIRE_ACCESSIBILITY",
  "ALLOWED_FLOORS",
  "ROOM_RESERVED",
  "SECTOR_SEPARATION",
  "TEAM_PROXIMITY",
  "MAX_OCCUPANCY_RATIO",
] as const;
export type ConstraintKind = (typeof CONSTRAINT_KINDS)[number];

export const SEVERITIES = ["HARD", "SOFT"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const STRATEGIES = ["PORTFOLIO", "FIRST_FIT"] as const;
export type Strategy = (typeof STRATEGIES)[number];

export const INFEASIBILITY_STATES = [
  "INFEASIBLE_FROM_START",
  "EXHAUSTED_DURING_CONSTRUCTION",
] as const;
export type InfeasibilityState = (typeof INFEASIBILITY_STATES)[number];

export const REASON_CODES = [
  "NO_ROOM_WITH_SUFFICIENT_CAPACITY",
  "NO_ROOM_WITH_REQUIRED_RESOURCES",
  "NO_ACCESSIBLE_ROOM",
  "FLOOR_RESTRICTION_TOO_NARROW",
  "BLOCKED_BY_SECTOR_RESERVATION",
  "BLOCKED_BY_SECTOR_SEPARATION",
  "ALL_CANDIDATES_OCCUPIED_IN_SHIFT",
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

/**
 * Os cinco termos do score local (plano §4.2). A ORDEM importa: é o desempate do
 * `decidingFactor`. Sem ela, dois termos empatados na diferença produziriam
 * justificativas diferentes entre execuções, quebrando o Artigo II.
 */
export const SCORE_TERMS = [
  "FIT",
  "PREFERRED_FLOOR",
  "PROXIMITY",
  "SPECIALTY_WASTE",
  "SECTOR_CENTROID",
] as const;
export type ScoreTerm = (typeof SCORE_TERMS)[number];

/**
 * O que decidiu a escolha desta sala (RF-11, AC-11).
 *
 * É uma resposta COMPARATIVA: o termo que mais contribuiu para a diferença entre
 * a vencedora e a segunda colocada. Não é o maior termo em valor absoluto — esse
 * é quase sempre `FIT`, em todas as candidatas, e apontá-lo seria verdadeiro e
 * inútil: não explica por que ESTA sala venceu, só que salas costumam ter
 * capacidade.
 *
 * Três valores não são termos do score:
 * - `ONLY_CANDIDATE` — havia uma única sala viável; não houve comparação.
 * - `TIE_BREAK_ID` — as duas primeiras empataram em TODOS os termos e a escolha
 *   coube ao desempate por `room.id` (Artigo II). Dizer `FIT` nesse caso seria
 *   inventar uma razão que não existiu.
 * - `PINNED` — o Coordenador Geral fixou a sala (RF-17) e o motor não reavaliou.
 *   Atribuir um fator de score aqui seria creditar ao motor uma decisão humana.
 */
export const DECIDING_FACTORS = [
  ...SCORE_TERMS,
  "ONLY_CANDIDATE",
  "TIE_BREAK_ID",
  "PINNED",
] as const;
export type DecidingFactor = (typeof DECIDING_FACTORS)[number];

export const SELECTION_NOTES = ["DOMINANCE_GUARD_ACTIVE"] as const;
export type SelectionNote = (typeof SELECTION_NOTES)[number];

// ---------------------------------------------------------------------------
// Tabelas de decisão derivadas da especificação
// ---------------------------------------------------------------------------

/** Quais slots uma equipe ocupa, por turno. Esta é a definição de D-01 em código. */
export const SLOTS_BY_SHIFT: Readonly<Record<Shift, readonly SlotShift[]>> = {
  MORNING: ["MORNING"],
  AFTERNOON: ["AFTERNOON"],
  FULL_DAY: ["MORNING", "AFTERNOON"],
};

/**
 * Estático × dinâmico (D-07). Um avaliador ESTÁTICO depende só do par
 * `(equipe, sala)` e é pré-computado na Fase 0; um DINÂMICO depende de onde as
 * outras equipes já foram alocadas e só pode ser avaliado durante a construção.
 * A tentativa de pré-computar um dinâmico produz um conjunto "viável" que não
 * corresponde a nenhum estado real.
 */
export const CONSTRAINT_EVALUATION: Readonly<Record<ConstraintKind, "STATIC" | "DYNAMIC">> = {
  MIN_CAPACITY: "STATIC",
  REQUIRE_RESOURCE: "STATIC",
  REQUIRE_ACCESSIBILITY: "STATIC",
  ALLOWED_FLOORS: "STATIC",
  ROOM_RESERVED: "STATIC",
  MAX_OCCUPANCY_RATIO: "STATIC",
  NO_TIME_CONFLICT: "DYNAMIC",
  SECTOR_SEPARATION: "DYNAMIC",
  TEAM_PROXIMITY: "DYNAMIC",
};

/**
 * Quais motivos pertencem a cada estado de infactibilidade. Um código estático
 * jamais aparece com `EXHAUSTED_DURING_CONSTRUCTION`, e vice-versa — é essa
 * coerência que INV-06 verifica.
 *
 * A ordem dentro de `INFEASIBLE_FROM_START` é significativa: o diagnóstico
 * reporta o PRIMEIRO filtro que zerou o conjunto viável (plano §5, Fase 4).
 */
export const REASON_CODES_BY_STATE: Readonly<Record<InfeasibilityState, readonly ReasonCode[]>> = {
  INFEASIBLE_FROM_START: [
    "NO_ROOM_WITH_SUFFICIENT_CAPACITY",
    "NO_ROOM_WITH_REQUIRED_RESOURCES",
    "NO_ACCESSIBLE_ROOM",
    "FLOOR_RESTRICTION_TOO_NARROW",
    "BLOCKED_BY_SECTOR_RESERVATION",
  ],
  EXHAUSTED_DURING_CONSTRUCTION: [
    "BLOCKED_BY_SECTOR_SEPARATION",
    "ALL_CANDIDATES_OCCUPIED_IN_SHIFT",
  ],
};

/** Recursos que justificam o tipo especializado da sala (D-08, `specialtyWaste`). */
export const SPECIALTY_RESOURCES: Readonly<Partial<Record<RoomType, readonly RoomResource[]>>> = {
  LAB: ["LAB_BENCH", "HIGH_POWER"],
  AUDITORIUM: ["SOUND_SYSTEM"],
};

// ---------------------------------------------------------------------------
// Entidades de entrada
// ---------------------------------------------------------------------------

export interface Room {
  id: string;
  code: string;
  /** 1..9 */
  floor: number;
  capacity: number;
  type: RoomType;
  resources: readonly RoomResource[];
  accessible: boolean;
  /** `false` = em manutenção; nunca é candidata (RN-05). */
  available: boolean;
  /** No máximo UM setor; `null` = disponível a todos (D-12, RN-06). */
  reservedForSectorId: string | null;
}

export interface Sector {
  id: string;
  name: string;
  /** Contexto exibido, NUNCA denominador de métrica de alocação (D-11). */
  headcount: number;
}

export interface Team {
  id: string;
  sectorId: string;
  name: string;
  size: number;
  shift: Shift;
  requiredResources: readonly RoomResource[];
  requiresAccessibility: boolean;
  preferredFloor: number | null;
  /** 1 (mais alta) .. 5 (mais baixa) */
  priority: number;
}

// Restrições como união discriminada por `kind`: cada `params` só aceita a forma
// que faz sentido para aquele tipo. Sem isso, `params` seria um saco de chaves
// opcionais e cada avaliador teria de checar de novo o que já se sabe.
interface ConstraintBase {
  id: string;
  severity: Severity;
  active: boolean;
}

export type Constraint =
  | (ConstraintBase & { kind: "MIN_CAPACITY"; params: Record<string, never> })
  | (ConstraintBase & { kind: "NO_TIME_CONFLICT"; params: Record<string, never> })
  | (ConstraintBase & { kind: "ROOM_RESERVED"; params: Record<string, never> })
  | (ConstraintBase & { kind: "REQUIRE_RESOURCE"; params: { teamId: string } })
  | (ConstraintBase & { kind: "REQUIRE_ACCESSIBILITY"; params: { teamId: string } })
  | (ConstraintBase & {
      kind: "ALLOWED_FLOORS";
      params: { teamId: string; floors: readonly number[] };
    })
  | (ConstraintBase & {
      kind: "SECTOR_SEPARATION";
      params: { sectorIds: readonly [string, string] };
    })
  | (ConstraintBase & { kind: "TEAM_PROXIMITY"; params: { teamIds: readonly [string, string] } })
  | (ConstraintBase & { kind: "MAX_OCCUPANCY_RATIO"; params: { ratio: number } });

export interface AllocationInput {
  rooms: readonly Room[];
  sectors: readonly Sector[];
  teams: readonly Team[];
  constraints: readonly Constraint[];
}

// ---------------------------------------------------------------------------
// Parâmetros de execução
// ---------------------------------------------------------------------------

export interface PinnedAllocation {
  teamId: string;
  roomId: string;
}

/**
 * Contrato completo de `EngineParams` (plano §6).
 *
 * Os PESOS de `J` não estão aqui de propósito: são constante de `engine/weights.ts`,
 * versionada junto com `ENGINE_VERSION` (D-15). Runs com pesos diferentes não são
 * comparáveis, e comparar runs é a função da auditoria.
 */
export interface EngineParams {
  /** Alimenta o PRNG de `engine/random.ts`. Nunca `Math.random()` (Artigo II). */
  seed: number;
  /** Única fonte de tempo de negócio dentro do motor. Nunca `Date.now()` (Artigo I). */
  now: number;
  /**
   * Relógio injetado, lido apenas pela válvula de `timeBudgetMs`. O padrão é
   * constante (`() => params.now`) e nunca dispara — é o usado em todos os testes,
   * e é o que mantém o determinismo do Artigo II.
   */
  clock: () => number;
  strategy: Strategy;
  /** Número de construções do portfólio (D-03). Produção 5, `TEST_PARAMS` 3. */
  K: number;
  /** ÚNICO limite com efeito sobre a saída (D-02). */
  maxIterations: number;
  /** Válvula de segurança. Se disparar, marca `budgetExceeded` (D-02). */
  timeBudgetMs: number;
  /** Nunca reavaliadas em nenhuma das K construções (AC-10). */
  pinnedAllocations: readonly PinnedAllocation[];
}

export interface Weights {
  A: number;
  O: number;
  P: number;
  S: number;
  C: number;
}

// ---------------------------------------------------------------------------
// Saída
// ---------------------------------------------------------------------------

/** A unidade de alocação do sistema: um slot recebe UMA equipe (D-01). */
export interface Slot {
  roomId: string;
  shift: SlotShift;
}

/**
 * Estado parcial da solução, lido pelos avaliadores DINÂMICOS (D-07).
 *
 * Os dois primeiros campos são índices imutáveis da entrada — estão aqui para que
 * o `detail` da justificativa possa dizer "Desenvolvimento B está no andar 3" em
 * vez de "t-13 está no andar 3". O Coordenador Geral lê esse texto.
 *
 * Os três últimos mudam a cada alocação, e é isso que torna um avaliador dinâmico.
 */
export interface AllocationState {
  readonly teamsById: ReadonlyMap<string, Team>;
  readonly sectorsById: ReadonlyMap<string, Sector>;
  /** Chave do slot → id da equipe que o ocupa. Um slot, uma equipe (D-01). */
  readonly occupiedSlots: ReadonlyMap<string, string>;
  /** Setor → andares onde ele já tem equipe. Base de `SECTOR_SEPARATION`. */
  readonly floorsBySector: ReadonlyMap<string, ReadonlySet<number>>;
  /** Equipe → andar onde foi alocada. Base de `TEAM_PROXIMITY`. */
  readonly floorByTeam: ReadonlyMap<string, number>;
}

/**
 * Veredito de um avaliador. Três estados, não dois: "não se aplica" é diferente
 * de "se aplica e está satisfeita".
 *
 * A tradução para o `status` da justificativa depende da severidade e acontece em
 * um único lugar (`toConstraintCheck`): não aplicável → `NOT_APPLICABLE`;
 * satisfeita → `PASS`; insatisfeita e SOFT → `NOT_MET`. Insatisfeita e HARD não
 * vira check nenhum — a sala é filtrada e nunca chega a ter justificativa
 * (Artigo III).
 */
export interface CheckResult {
  applicable: boolean;
  /** Sem significado quando `applicable` é `false`. */
  satisfied: boolean;
  /** Os NÚMEROS da decisão, não o enunciado da regra (RF-10). */
  detail: string;
}

export const CHECK_STATUSES = ["PASS", "NOT_MET", "NOT_APPLICABLE"] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];

/**
 * Verificação de uma restrição dentro de uma justificativa (D-27).
 *
 * - `PASS` — atendida.
 * - `NOT_MET` — **não atendida, e a alocação aconteceu assim mesmo**. Só existe
 *   para restrições `SOFT`, que são penalidade e não filtro. É o caso normal, não
 *   excepcional: `softViolations` existe no contrato justamente por isso.
 * - `NOT_APPLICABLE` — a restrição não incide sobre esta equipe ou sala.
 *
 * Não existe status para restrição rígida violada, e isso é deliberado: uma
 * alocação que viola `HARD` não pode ser produzida (Artigo III), então ela não
 * tem justificativa a dar — aparece em `hardViolations`. O schema impede
 * `NOT_MET` com severidade `HARD`.
 *
 * `severity` está aqui porque sem ele o schema não teria como validar essa regra —
 * e porque o usuário precisa distinguir "abrimos mão de uma preferência" de
 * "faltou verificar alguma coisa".
 */
export interface ConstraintCheck {
  constraint: ConstraintKind;
  severity: Severity;
  status: CheckStatus;
  detail: string;
}

export interface RejectedAlternative {
  roomId: string;
  roomCode: string;
  capacity: number;
  score: number;
  reason: string;
}

export interface Explanation {
  /** Derivada dos dados, nunca texto fixo (RF-11). Não vazia (AC-11). */
  summary: string;
  checks: readonly ConstraintCheck[];
  /** Conta TODAS as candidatas pontuadas, inclusive a escolhida ⇒ sempre ≥ 1 (D-16). */
  alternativesEvaluated: number;
  /** De 0 a 3 itens. Vazio quando só havia uma candidata viável (D-16). */
  topAlternatives: readonly RejectedAlternative[];
  decidingFactor: DecidingFactor;
}

export interface Allocation {
  teamId: string;
  teamName: string;
  teamSize: number;
  sectorId: string;
  roomId: string;
  roomCode: string;
  floor: number;
  capacity: number;
  shift: Shift;
  /** Um slot para MORNING/AFTERNOON, dois para FULL_DAY. */
  slots: readonly Slot[];
  /** `teamSize / capacity` ∈ (0, 1] */
  occupancy: number;
  /** Obrigatória. Alocação sem justificativa é dado inválido (Artigo V). */
  explanation: Explanation;
}

/** Relaxamento que tornaria a equipe alocável (RF-13). */
export interface Relaxation {
  constraintId: string;
  kind: ConstraintKind;
  /** Quantas salas compatíveis a desativação liberaria. */
  roomsUnlocked: number;
  description: string;
}

export interface UnallocatedTeam {
  teamId: string;
  teamName: string;
  sectorId: string;
  size: number;
  /** Coerente com `reasonCode` — ver `REASON_CODES_BY_STATE` (INV-06). */
  state: InfeasibilityState;
  reasonCode: ReasonCode;
  reason: string;
  unmetConstraint: ConstraintKind | null;
  cause: string;
  /** Computado, nunca genérico. Não vazio (Artigo IV, INV-06). */
  suggestion: string;
  relaxations: readonly Relaxation[];
}

/** Existe só como asserção de auditoria: deve ser sempre `[]` (Artigo III). */
export interface HardViolation {
  teamId: string;
  roomId: string;
  constraint: ConstraintKind;
  detail: string;
}

export interface Metrics {
  /** Taxa de alocação: equipes alocadas ÷ total. */
  A: number;
  /** Aproveitamento dos slots em uso ∈ (0, 1] (D-06). */
  O: number;
  P: number;
  S: number;
  C: number;
  /** Pessoas-slot ÷ (capacidade das salas disponíveis × 2 turnos) (D-10). */
  buildingOccupancy: number;
  /** Capacidade não usada DENTRO dos slots ocupados (D-10). */
  idleSeats: number;
  hardViolations: number;
  softViolations: number;
}

/**
 * O que o motor devolve.
 *
 * Repare no que NÃO está aqui: `durationMs` e `runId`. A duração é medida na rota
 * e o run é criado por ela (D-02) — o motor não se cronometra nem conhece
 * persistência. A resposta de `POST /api/optimize` é este objeto MAIS os campos
 * que a rota acrescenta.
 */
export interface AllocationResult {
  engineVersion: string;
  strategy: Strategy;
  /** Qual das K construções venceu. 0 é sempre o first-fit (D-03). */
  winningStart: number;
  /** `DOMINANCE_GUARD_ACTIVE` quando só o first-fit qualificou (D-22). */
  selectionNote: SelectionNote | null;
  /** `true` marca o resultado como NÃO reprodutível (D-02). */
  budgetExceeded: boolean;
  /** Avaliações de candidatas somadas às K construções, contra `maxIterations`. */
  iterations: number;
  /** J ∈ [0, 100] */
  score: number;
  metrics: Metrics;
  allocations: readonly Allocation[];
  unallocated: readonly UnallocatedTeam[];
  hardViolations: readonly HardViolation[];
}

/**
 * A assinatura do Artigo I. Nada entra além de `input` e `params`; nada sai além
 * de `AllocationResult`. Implementada em `engine/index.ts` (T-018).
 */
export type Allocate = (input: AllocationInput, params: EngineParams) => AllocationResult;
