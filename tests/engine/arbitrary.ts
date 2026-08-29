// Gerador de cenários e corpus fixo — T-020.
//
// Não é arquivo de teste: `vitest.config.ts` só coleta `*.test.ts`. É a fonte de
// dados dos níveis 1, 2 e 3 da estratégia de testes.
//
// Duas exigências moldam este arquivo:
//
// 1. Os cenários precisam ser REALISTAS o bastante para exercitar o motor —
//    escassez de sala grande, restrições ativas, turnos misturados. Um gerador
//    que só produz cenários folgados testa o caminho fácil e nada mais.
// 2. O corpus metamórfico precisa ser FIXO (D-04): mesma seed, mesmo `numRuns`,
//    mesmos 30 cenários a cada execução. Sem isso a taxa de conformidade
//    oscilaria entre builds e deixaria de ser indicador de degradação.

import fc from "fast-check";
import type {
  AllocationInput,
  Constraint,
  EngineParams,
  Room,
  RoomResource,
  RoomType,
  Sector,
  Shift,
  Team,
} from "../../src/engine/types";

/** Perfil de parâmetros da suíte (D-17): K reduzido, seed fixa, relógio constante. */
export const TEST_PARAMS: EngineParams = {
  seed: 20260101,
  now: 0,
  // Relógio constante: `budgetExceeded` nunca dispara e o determinismo é total.
  clock: () => 0,
  strategy: "PORTFOLIO",
  K: 3,
  maxIterations: 200_000,
  timeBudgetMs: 2000,
  pinnedAllocations: [],
};

export function paramsCom(over: Partial<EngineParams> = {}): EngineParams {
  return { ...TEST_PARAMS, ...over };
}

const TIPOS: readonly RoomType[] = [
  "MEETING",
  "TRAINING",
  "AUDITORIUM",
  "LAB",
  "PROJECT",
  "COLLAB",
];
const RECURSOS: readonly RoomResource[] = [
  "PROJECTOR",
  "VIDEOCONF",
  "WHITEBOARD",
  "LAB_BENCH",
  "HIGH_POWER",
  "SOUND_SYSTEM",
];
const TURNOS: readonly Shift[] = ["MORNING", "AFTERNOON", "FULL_DAY"];

const SETORES: readonly Sector[] = [
  { id: "s-1", name: "Alfa", headcount: 100 },
  { id: "s-2", name: "Beta", headcount: 100 },
  { id: "s-3", name: "Gama", headcount: 100 },
];

const salaArb = (i: number) =>
  fc.record({
    id: fc.constant(`r-${String(i).padStart(2, "0")}`),
    code: fc.constant(String(100 + i)),
    floor: fc.integer({ min: 1, max: 9 }),
    capacity: fc.integer({ min: 4, max: 60 }),
    type: fc.constantFrom(...TIPOS),
    resources: fc.uniqueArray(fc.constantFrom(...RECURSOS), { maxLength: 4 }),
    accessible: fc.boolean(),
    // Poucas indisponíveis: muitas tornariam quase todo cenário infactível e o
    // gerador passaria a testar sempre o mesmo caminho.
    available: fc.oneof(
      { arbitrary: fc.constant(true), weight: 9 },
      { arbitrary: fc.constant(false), weight: 1 },
    ),
    reservedForSectorId: fc.oneof(
      { arbitrary: fc.constant(null), weight: 6 },
      { arbitrary: fc.constantFrom("s-1", "s-2", "s-3"), weight: 1 },
    ),
  });

const equipeArb = (i: number) =>
  fc.record({
    id: fc.constant(`t-${String(i).padStart(2, "0")}`),
    sectorId: fc.constantFrom("s-1", "s-2", "s-3"),
    name: fc.constant(`Equipe ${i}`),
    size: fc.integer({ min: 2, max: 55 }),
    shift: fc.constantFrom(...TURNOS),
    requiredResources: fc.uniqueArray(fc.constantFrom(...RECURSOS), { maxLength: 2 }),
    requiresAccessibility: fc.oneof(
      { arbitrary: fc.constant(false), weight: 4 },
      { arbitrary: fc.constant(true), weight: 1 },
    ),
    preferredFloor: fc.option(fc.integer({ min: 1, max: 9 }), { nil: null }),
    priority: fc.integer({ min: 1, max: 5 }),
  });

/**
 * Restrições geradas sobre ids que sabidamente existem no cenário. Gerar
 * restrições apontando para equipes inexistentes produziria cenários em que
 * metade das regras é inerte — e a suíte mediria o motor no vazio.
 */
function restricoesArb(equipes: readonly Team[]) {
  const ids = equipes.map((t) => t.id);
  const dois = ids.length >= 2;
  return fc.record({
    separacao: fc.boolean(),
    proximidade: dois ? fc.boolean() : fc.constant(false),
    andares: dois ? fc.boolean() : fc.constant(false),
    ratio: fc.constantFrom(0.6, 0.8, 0.95),
  });
}

export interface Cenario {
  readonly input: AllocationInput;
}

export function arbitraryScenario(): fc.Arbitrary<Cenario> {
  return fc
    .tuple(
      fc.integer({ min: 3, max: 14 }),
      fc.integer({ min: 2, max: 18 }),
      fc.nat({ max: 1_000_000 }),
    )
    .chain(([nSalas, nEquipes]) =>
      fc
        .tuple(
          fc.tuple(...Array.from({ length: nSalas }, (_, i) => salaArb(i))),
          fc.tuple(...Array.from({ length: nEquipes }, (_, i) => equipeArb(i))),
        )
        .chain(([salas, equipes]) =>
          restricoesArb(equipes as Team[]).map((flags) => {
            const teams = equipes as Team[];
            const rooms = salas as Room[];
            const constraints: Constraint[] = [
              {
                id: "c-ratio",
                kind: "MAX_OCCUPANCY_RATIO",
                severity: "SOFT",
                active: true,
                params: { ratio: flags.ratio },
              },
              {
                id: "c-reserved",
                kind: "ROOM_RESERVED",
                severity: "HARD",
                active: true,
                params: {},
              },
            ];
            if (flags.separacao) {
              constraints.push({
                id: "c-sep",
                kind: "SECTOR_SEPARATION",
                severity: "HARD",
                active: true,
                params: { sectorIds: ["s-1", "s-2"] },
              });
            }
            const a = teams[0];
            const b = teams[1];
            if (flags.proximidade && a !== undefined && b !== undefined) {
              constraints.push({
                id: "c-prox",
                kind: "TEAM_PROXIMITY",
                severity: "SOFT",
                active: true,
                params: { teamIds: [a.id, b.id] },
              });
            }
            if (flags.andares && a !== undefined) {
              constraints.push({
                id: "c-floors",
                kind: "ALLOWED_FLOORS",
                severity: "HARD",
                active: true,
                params: { teamId: a.id, floors: [1, 2, 3, 4, 5] },
              });
            }
            return { input: { rooms, sectors: SETORES, teams, constraints } };
          }),
        ),
    );
}

/**
 * Corpus FIXO de 30 cenários (D-04).
 *
 * `fc.sample` com seed e `numRuns` fixos devolve sempre os mesmos cenários. É o
 * que permite comparar a taxa de conformidade entre builds: um corpus que muda a
 * cada execução transforma o indicador em ruído.
 */
export const SEED_CORPUS = 20260101;
export const TAMANHO_CORPUS = 30;

let cache: Cenario[] | null = null;

export function corpusFixo(): readonly Cenario[] {
  cache ??= fc.sample(arbitraryScenario(), { numRuns: TAMANHO_CORPUS, seed: SEED_CORPUS });
  return cache;
}

/** Amostra determinística de tamanho arbitrário, para os níveis 1 e 3. */
export function amostra(n: number, seed: number): readonly Cenario[] {
  return fc.sample(arbitraryScenario(), { numRuns: n, seed });
}
