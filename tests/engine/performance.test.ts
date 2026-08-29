import { describe, expect, it } from "vitest";
import { allocate } from "../../src/engine/index";
import { intBetween, mulberry32, pick } from "../../src/engine/random";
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

// Benchmark — T-024, AC-06.
//
// Cenário FIXO de 120 salas e 100 equipes (D-19), 20 execuções, p95 < 3000 ms.
//
// Roda com `K = 5` (o padrão de produção) e relógio CONSTANTE. O relógio
// constante é essencial: com o relógio real, o `timeBudgetMs` poderia cortar
// construções e o benchmark passaria a medir o orçamento, não o algoritmo.
//
// O critério é o p95 e não o máximo, de propósito: o runner do CI é compartilhado
// e uma execução isolada lenta não é degradação do motor. É por isso que são 20
// medições, e não uma.

const EXECUCOES = 20;
const LIMITE_P95_MS = 3000;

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

/** Cenário do benchmark, gerado por PRNG semeado — idêntico a cada execução. */
function cenarioBenchmark(): AllocationInput {
  const rnd = mulberry32(20260601);
  const sectors: Sector[] = Array.from({ length: 8 }, (_, i) => ({
    id: `s-${i}`,
    name: `Setor ${i}`,
    headcount: 500,
  }));

  const rooms: Room[] = Array.from({ length: 120 }, (_, i) => ({
    id: `r-${String(i).padStart(3, "0")}`,
    code: String(100 + i),
    floor: intBetween(rnd, 1, 9),
    capacity: rnd() < 0.6 ? intBetween(rnd, 4, 24) : intBetween(rnd, 25, 80),
    type: pick(rnd, TIPOS),
    resources: RECURSOS.filter(() => rnd() < 0.35),
    accessible: rnd() < 0.35,
    available: rnd() > 0.05,
    reservedForSectorId: rnd() < 0.03 ? pick(rnd, sectors).id : null,
  }));

  const teams: Team[] = Array.from({ length: 100 }, (_, i) => ({
    id: `t-${String(i).padStart(3, "0")}`,
    sectorId: pick(rnd, sectors).id,
    name: `Equipe ${i}`,
    size: rnd() < 0.6 ? intBetween(rnd, 4, 24) : intBetween(rnd, 25, 70),
    shift: pick(rnd, TURNOS),
    requiredResources: RECURSOS.filter(() => rnd() < 0.15),
    requiresAccessibility: rnd() < 0.12,
    preferredFloor: rnd() < 0.5 ? intBetween(rnd, 1, 9) : null,
    priority: intBetween(rnd, 1, 5),
  }));

  const constraints: Constraint[] = [
    { id: "c-1", kind: "ROOM_RESERVED", severity: "HARD", active: true, params: {} },
    {
      id: "c-2",
      kind: "MAX_OCCUPANCY_RATIO",
      severity: "SOFT",
      active: true,
      params: { ratio: 0.95 },
    },
    {
      id: "c-3",
      kind: "SECTOR_SEPARATION",
      severity: "HARD",
      active: true,
      params: { sectorIds: ["s-0", "s-1"] },
    },
    {
      id: "c-4",
      kind: "TEAM_PROXIMITY",
      severity: "SOFT",
      active: true,
      params: { teamIds: ["t-000", "t-001"] },
    },
  ];

  return { rooms, sectors, teams, constraints };
}

const PARAMS_BENCHMARK: EngineParams = {
  seed: 42,
  now: 0,
  clock: () => 0,
  strategy: "PORTFOLIO",
  K: 5,
  maxIterations: 200_000,
  timeBudgetMs: 2000,
  pinnedAllocations: [],
};

function percentil(valores: readonly number[], p: number): number {
  const ordenado = [...valores].sort((a, b) => a - b);
  const indice = Math.min(ordenado.length - 1, Math.ceil((p / 100) * ordenado.length) - 1);
  return ordenado[Math.max(0, indice)] ?? 0;
}

describe("AC-06 — desempenho com 100 equipes e 120 salas", () => {
  const input = cenarioBenchmark();

  it("p95 abaixo de 3 s em 20 execuções", () => {
    // Uma execução de aquecimento fora da medição: a primeira paga o JIT e a
    // alocação inicial de memória, e incluí-la mediria o Node, não o motor.
    allocate(input, PARAMS_BENCHMARK);

    const duracoes: number[] = [];
    for (let i = 0; i < EXECUCOES; i++) {
      const inicio = performance.now();
      allocate(input, PARAMS_BENCHMARK);
      duracoes.push(performance.now() - inicio);
    }

    const p50 = percentil(duracoes, 50);
    const p95 = percentil(duracoes, 95);
    const maximo = Math.max(...duracoes);
    console.log(
      `[benchmark] 120 salas × 100 equipes, K=5, ${EXECUCOES} execuções · ` +
        `p50 ${p50.toFixed(0)} ms · p95 ${p95.toFixed(0)} ms · máx ${maximo.toFixed(0)} ms`,
    );

    expect(p95).toBeLessThan(LIMITE_P95_MS);
  });

  it("o cenário do benchmark tem as dimensões que AC-06 exige", () => {
    expect(input.rooms).toHaveLength(120);
    expect(input.teams).toHaveLength(100);
  });

  it("o benchmark não é medido com o orçamento cortando construções", () => {
    // Se `budgetExceeded` viesse true, o número mediria o timeBudgetMs.
    const r = allocate(input, PARAMS_BENCHMARK);
    expect(r.budgetExceeded).toBe(false);
    expect(r.iterations).toBeGreaterThan(0);
  });

  it("o cenário é determinístico: duas gerações produzem a mesma entrada", () => {
    expect(JSON.stringify(cenarioBenchmark())).toBe(JSON.stringify(input));
  });
});
