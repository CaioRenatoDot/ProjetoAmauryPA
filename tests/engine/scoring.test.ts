import { describe, expect, it } from "vitest";
import { slotKey } from "../../src/engine/constraints";
import {
  buildScoringContext,
  computeMetrics,
  decidingFactor,
  fit,
  localScore,
  objective,
  proximityBonus,
  scoreSolution,
  sectorCentroid,
  specialtyWaste,
  type Assignment,
} from "../../src/engine/scoring";
import { WEIGHTS } from "../../src/engine/weights";
import {
  SCORE_TERMS,
  type AllocationInput,
  type AllocationState,
  type Constraint,
  type Room,
  type Sector,
  type Team,
} from "../../src/engine/types";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const setores: Sector[] = [
  { id: "s-tec", name: "Tecnologia", headcount: 1450 },
  { id: "s-com", name: "Comercial", headcount: 1320 },
];

function sala(over: Partial<Room> = {}): Room {
  return {
    id: "r-704",
    code: "704",
    floor: 7,
    capacity: 45,
    type: "MEETING",
    resources: ["PROJECTOR", "VIDEOCONF"],
    accessible: true,
    available: true,
    reservedForSectorId: null,
    ...over,
  };
}

function equipe(over: Partial<Team> = {}): Team {
  return {
    id: "t-dev-a",
    sectorId: "s-tec",
    name: "Desenvolvimento A",
    size: 42,
    shift: "FULL_DAY",
    requiredResources: ["PROJECTOR", "VIDEOCONF"],
    requiresAccessibility: false,
    preferredFloor: 7,
    priority: 1,
    ...over,
  };
}

function estado(alocadas: { team: Team; room: Room }[] = []): AllocationState {
  const teamsById = new Map<string, Team>();
  const occupiedSlots = new Map<string, string>();
  const floorsBySector = new Map<string, Set<number>>();
  const floorByTeam = new Map<string, number>();
  for (const { team, room } of alocadas) {
    teamsById.set(team.id, team);
    const turnos = team.shift === "FULL_DAY" ? ["MORNING", "AFTERNOON"] : [team.shift];
    for (const t of turnos) occupiedSlots.set(slotKey(room.id, t as "MORNING"), team.id);
    const a = floorsBySector.get(team.sectorId) ?? new Set<number>();
    a.add(room.floor);
    floorsBySector.set(team.sectorId, a);
    floorByTeam.set(team.id, room.floor);
  }
  return {
    teamsById,
    sectorsById: new Map(setores.map((s) => [s.id, s])),
    occupiedSlots,
    floorsBySector,
    floorByTeam,
  };
}

function entrada(over: Partial<AllocationInput> = {}): AllocationInput {
  return { rooms: [], sectors: setores, teams: [], constraints: [], ...over };
}

const semProximidade = buildScoringContext([]);

// ---------------------------------------------------------------------------
// Termos do score local — valores calculados à mão
// ---------------------------------------------------------------------------

describe("termos do score local (D-08)", () => {
  it("fit é tamanho sobre capacidade", () => {
    expect(fit(equipe({ size: 12 }), sala({ capacity: 15 }))).toBeCloseTo(0.8, 10);
    expect(fit(equipe({ size: 12 }), sala({ capacity: 80 }))).toBeCloseTo(0.15, 10);
  });

  it("proximityBonus: 1 no mesmo andar, 0,5 no adjacente, 0 longe", () => {
    const devB = equipe({ id: "t-dev-b", name: "Desenvolvimento B" });
    const ctx = buildScoringContext([
      {
        id: "c-10",
        kind: "TEAM_PROXIMITY",
        severity: "SOFT",
        active: true,
        params: { teamIds: ["t-dev-a", "t-dev-b"] },
      },
    ]);
    const st = (andar: number) => estado([{ team: devB, room: sala({ floor: andar }) }]);
    expect(proximityBonus(equipe(), sala({ floor: 7 }), st(7), ctx)).toBe(1);
    expect(proximityBonus(equipe(), sala({ floor: 7 }), st(8), ctx)).toBe(0.5);
    expect(proximityBonus(equipe(), sala({ floor: 7 }), st(3), ctx)).toBe(0);
  });

  it("proximityBonus é a MÉDIA sobre as parceiras alocadas", () => {
    const b = equipe({ id: "t-b", name: "B" });
    const c = equipe({ id: "t-c", name: "C" });
    const ctx = buildScoringContext([
      {
        id: "c-1",
        kind: "TEAM_PROXIMITY",
        severity: "SOFT",
        active: true,
        params: { teamIds: ["t-dev-a", "t-b"] },
      },
      {
        id: "c-2",
        kind: "TEAM_PROXIMITY",
        severity: "SOFT",
        active: true,
        params: { teamIds: ["t-dev-a", "t-c"] },
      },
    ]);
    // B no mesmo andar (1,0) e C a dois andares (0) ⇒ média 0,5.
    const st = estado([
      { team: b, room: sala({ id: "r-1", floor: 7 }) },
      { team: c, room: sala({ id: "r-2", floor: 5 }) },
    ]);
    expect(proximityBonus(equipe(), sala({ floor: 7 }), st, ctx)).toBe(0.5);
  });

  it("proximityBonus é 0 sem parceiras alocadas — não é penalidade, é ausência de bônus", () => {
    expect(proximityBonus(equipe(), sala(), estado(), semProximidade)).toBe(0);
  });

  it("specialtyWaste marca LAB e AUDITORIUM usados sem a especialidade", () => {
    const semLab = equipe({ requiredResources: ["PROJECTOR"] });
    const comLab = equipe({ requiredResources: ["LAB_BENCH"] });
    expect(specialtyWaste(semLab, sala({ type: "LAB" }))).toBe(1);
    expect(specialtyWaste(comLab, sala({ type: "LAB" }))).toBe(0);
    expect(specialtyWaste(semLab, sala({ type: "AUDITORIUM" }))).toBe(1);
    expect(
      specialtyWaste(equipe({ requiredResources: ["SOUND_SYSTEM"] }), sala({ type: "AUDITORIUM" })),
    ).toBe(0);
    expect(specialtyWaste(semLab, sala({ type: "MEETING" }))).toBe(0);
  });

  it("sectorCentroid é null quando o setor ainda não tem equipe alocada", () => {
    expect(sectorCentroid(equipe(), estado())).toBeNull();
  });

  it("sectorCentroid é a média dos andares do próprio setor", () => {
    const irma = equipe({ id: "t-irma", sectorId: "s-tec" });
    const outra = equipe({ id: "t-outra", sectorId: "s-com" });
    const st = estado([
      { team: irma, room: sala({ id: "r-1", floor: 7 }) },
      { team: outra, room: sala({ id: "r-2", floor: 1 }) },
    ]);
    // Só a equipe de s-tec entra na conta; a de s-com é ignorada.
    expect(sectorCentroid(equipe(), st)).toBe(7);
  });
});

// ---------------------------------------------------------------------------
// Exemplo trabalhado à mão — os cinco termos e o decidingFactor
// ---------------------------------------------------------------------------

describe("score local completo — exemplo conferido à mão", () => {
  const devB = equipe({ id: "t-dev-b", name: "Desenvolvimento B" });
  const irmaNo9 = equipe({ id: "t-irma", name: "Plataforma", sectorId: "s-tec" });

  const ctx = buildScoringContext([
    {
      id: "c-10",
      kind: "TEAM_PROXIMITY",
      severity: "SOFT",
      active: true,
      params: { teamIds: ["t-dev-a", "t-dev-b"] },
    },
  ]);

  // Desenvolvimento B no andar 7; a irmã de setor no 9 ⇒ centroide de s-tec = 8.
  const st = estado([
    { team: devB, room: sala({ id: "r-b", floor: 7 }) },
    { team: irmaNo9, room: sala({ id: "r-i", floor: 9 }) },
  ]);

  const candidataA = sala({ id: "r-704", code: "704", floor: 7, capacity: 45, type: "MEETING" });
  const candidataB = sala({ id: "r-802", code: "802", floor: 8, capacity: 50, type: "COLLAB" });

  it("sala 704: 93,33 + 15 + 20 + 0 − 1,25 = 127,08", () => {
    const s = localScore(equipe(), candidataA, st, ctx);
    expect(s.terms.FIT).toBeCloseTo(93.3333, 3); // 100 × 42/45
    expect(s.terms.PREFERRED_FLOOR).toBe(15); // andar 7 = preferido
    expect(s.terms.PROXIMITY).toBe(20); // 20 × 1,0 (B no mesmo andar)
    expect(s.terms.SPECIALTY_WASTE).toBe(0); // MEETING não é especializada
    expect(s.terms.SECTOR_CENTROID).toBeCloseTo(-1.25, 10); // −10 × |7 − 8| / 8
    expect(s.total).toBeCloseTo(127.0833, 3);
  });

  it("sala 802: 84 + 0 + 10 + 0 + 0 = 94", () => {
    const s = localScore(equipe(), candidataB, st, ctx);
    expect(s.terms.FIT).toBe(84); // 100 × 42/50
    expect(s.terms.PREFERRED_FLOOR).toBe(0); // andar 8 ≠ 7
    expect(s.terms.PROXIMITY).toBe(10); // 20 × 0,5 (adjacente)
    expect(s.terms.SPECIALTY_WASTE).toBe(0);
    expect(s.terms.SECTOR_CENTROID).toBe(0); // |8 − 8| = 0
    expect(s.total).toBe(94);
  });

  it("decidingFactor é PREFERRED_FLOOR, não FIT", () => {
    const a = localScore(equipe(), candidataA, st, ctx);
    const b = localScore(equipe(), candidataB, st, ctx);
    // Diferenças (A − B): FIT +9,33 · PREFERRED_FLOOR +15 · PROXIMITY +10
    //                     SPECIALTY_WASTE 0 · SECTOR_CENTROID −1,25
    expect(a.terms.FIT - b.terms.FIT).toBeCloseTo(9.3333, 3);
    expect(a.terms.PREFERRED_FLOOR - b.terms.PREFERRED_FLOOR).toBe(15);
    expect(decidingFactor(a, b)).toBe("PREFERRED_FLOOR");
    // FIT é o MAIOR termo em valor absoluto nas duas candidatas — apontá-lo
    // seria verdadeiro e inútil.
    expect(Math.max(...SCORE_TERMS.map((t) => Math.abs(a.terms[t])))).toBe(a.terms.FIT);
  });
});

describe("decidingFactor", () => {
  const zero = {
    terms: { FIT: 0, PREFERRED_FLOOR: 0, PROXIMITY: 0, SPECIALTY_WASTE: 0, SECTOR_CENTROID: 0 },
    total: 0,
  };

  it("ONLY_CANDIDATE quando não houve segunda colocada", () => {
    expect(decidingFactor(zero, null)).toBe("ONLY_CANDIDATE");
  });

  it("TIE_BREAK_ID quando as duas empatam em todos os termos", () => {
    // Sem isto, a justificativa alegaria um fator que não decidiu nada.
    expect(decidingFactor(zero, zero)).toBe("TIE_BREAK_ID");
  });

  it("ignora termo em que a vencedora está PIOR", () => {
    const venc = { ...zero, terms: { ...zero.terms, FIT: 10, SECTOR_CENTROID: -5 } };
    const seg = { ...zero, terms: { ...zero.terms, FIT: 5, SECTOR_CENTROID: 0 } };
    expect(decidingFactor(venc, seg)).toBe("FIT");
  });

  it("desempata pela ordem de SCORE_TERMS", () => {
    const venc = { ...zero, terms: { ...zero.terms, FIT: 10, PROXIMITY: 10 } };
    expect(decidingFactor(venc, zero)).toBe("FIT");
  });
});

// ---------------------------------------------------------------------------
// As três métricas de ocupação — D-10
// ---------------------------------------------------------------------------

describe("as três ocupações são grandezas diferentes (D-10)", () => {
  it("num caso pequeno, O, buildingOccupancy e idleSeats dão valores distintos", () => {
    // Duas salas disponíveis (10 e 20 lugares); uma equipe de 8 pela manhã na de 10.
    //   slots ocupados: 1 (só a manhã da r-1)
    //   O                 = 8 / 10            = 0,80
    //   buildingOccupancy = 8 / ((10+20) × 2) = 0,1333
    //   idleSeats         = 10 − 8            = 2
    const r1 = sala({ id: "r-1", capacity: 10 });
    const r2 = sala({ id: "r-2", capacity: 20 });
    const t = equipe({ id: "t-1", size: 8, shift: "MORNING" });
    const m = computeMetrics(entrada({ rooms: [r1, r2], teams: [t] }), [
      { teamId: "t-1", roomId: "r-1" },
    ]);

    expect(m.O).toBeCloseTo(0.8, 10);
    expect(m.buildingOccupancy).toBeCloseTo(0.1333, 4);
    expect(m.idleSeats).toBe(2);
    // O teste só prova separação se os três forem diferentes entre si.
    expect(new Set([m.O, m.buildingOccupancy, m.idleSeats]).size).toBe(3);
  });

  it("FULL_DAY conta em dois slots, no numerador e no denominador", () => {
    const r = sala({ id: "r-1", capacity: 10 });
    const t = equipe({ id: "t-1", size: 8, shift: "FULL_DAY" });
    const m = computeMetrics(entrada({ rooms: [r], teams: [t] }), [
      { teamId: "t-1", roomId: "r-1" },
    ]);
    expect(m.O).toBeCloseTo(0.8, 10); // 16/20, não 8/20
    expect(m.buildingOccupancy).toBeCloseTo(0.8, 10); // 16/(10×2)
    expect(m.idleSeats).toBe(4); // 20 − 16
  });

  it("salas indisponíveis não entram no denominador do prédio (RN-05)", () => {
    const r1 = sala({ id: "r-1", capacity: 10 });
    const manutencao = sala({ id: "r-2", capacity: 90, available: false });
    const t = equipe({ id: "t-1", size: 8, shift: "MORNING" });
    const m = computeMetrics(entrada({ rooms: [r1, manutencao], teams: [t] }), [
      { teamId: "t-1", roomId: "r-1" },
    ]);
    expect(m.buildingOccupancy).toBeCloseTo(8 / 20, 10);
  });
});

// ---------------------------------------------------------------------------
// Denominador zero
// ---------------------------------------------------------------------------

describe("denominador zero vale 1, nunca NaN", () => {
  const r = sala({ id: "r-1", capacity: 10 });
  const t = equipe({ id: "t-1", size: 8, shift: "MORNING" });
  const umaAlocacao: Assignment[] = [{ teamId: "t-1", roomId: "r-1" }];

  it("P vale 1 sem nenhuma restrição de proximidade", () => {
    const m = computeMetrics(entrada({ rooms: [r], teams: [t] }), umaAlocacao);
    expect(m.P).toBe(1);
  });

  it("S vale 1 sem nenhuma restrição SOFT ativa", () => {
    const soHard: Constraint = {
      id: "c-1",
      kind: "MIN_CAPACITY",
      severity: "HARD",
      active: true,
      params: {},
    };
    const m = computeMetrics(
      entrada({ rooms: [r], teams: [t], constraints: [soHard] }),
      umaAlocacao,
    );
    expect(m.S).toBe(1);
    expect(m.softViolations).toBe(0);
  });

  it("C vale 1 sem nenhum setor com equipe alocada", () => {
    const m = computeMetrics(entrada({ rooms: [r], teams: [t] }), []);
    expect(m.C).toBe(1);
  });

  it("A e O valem 1 sem equipes e sem slots ocupados", () => {
    const m = computeMetrics(entrada({ rooms: [r] }), []);
    expect(m.A).toBe(1);
    expect(m.O).toBe(1);
  });

  it("entrada completamente vazia não produz NaN em métrica nenhuma nem em J", () => {
    // Um NaN escapando daqui envenena J inteiro e quebra INV-08 longe da causa.
    const m = computeMetrics(entrada(), []);
    for (const [nome, valor] of Object.entries(m)) {
      expect(Number.isFinite(valor), `${nome} = ${valor}`).toBe(true);
    }
    const j = objective(m);
    expect(Number.isFinite(j)).toBe(true);
    expect(j).toBeCloseTo(100, 10);
  });

  it("restrição SOFT inativa não conta no denominador de S", () => {
    const inativa: Constraint = {
      id: "c-1",
      kind: "MAX_OCCUPANCY_RATIO",
      severity: "SOFT",
      active: false,
      params: { ratio: 0.1 },
    };
    const m = computeMetrics(
      entrada({ rooms: [r], teams: [t], constraints: [inativa] }),
      umaAlocacao,
    );
    expect(m.S).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// J: um caminho só
// ---------------------------------------------------------------------------

describe("J tem um único caminho de cálculo (AC-05, D-22)", () => {
  const rooms = [
    sala({ id: "r-1", capacity: 10, floor: 1 }),
    sala({ id: "r-2", capacity: 20, floor: 2 }),
  ];
  const teams = [
    equipe({ id: "t-1", size: 8, shift: "MORNING", sectorId: "s-tec" }),
    equipe({ id: "t-2", size: 18, shift: "MORNING", sectorId: "s-com" }),
  ];
  const input = entrada({ rooms, teams });
  const solucao: Assignment[] = [
    { teamId: "t-1", roomId: "r-1" },
    { teamId: "t-2", roomId: "r-2" },
  ];

  it("a mesma solução em ordens diferentes produz J idêntico", () => {
    // O first-fit percorre as equipes na ordem de cadastro e o portfólio na
    // ordem da Fase 1: se J dependesse da ordem do array, a comparação de AC-05
    // estaria medindo a ordenação, não a qualidade.
    const direta = scoreSolution(input, solucao);
    const invertida = scoreSolution(input, [...solucao].reverse());
    expect(invertida.score).toBe(direta.score);
    expect(invertida.metrics).toEqual(direta.metrics);
  });

  it("objective não recebe estratégia: é função pura das métricas", () => {
    const m = computeMetrics(input, solucao);
    expect(objective(m)).toBe(objective(m));
    expect(objective(m)).toBe(objective(structuredClone(m)));
    // Assinatura de duas posições — métricas e pesos. Não há terceira via.
    expect(objective.length).toBeLessThanOrEqual(2);
  });

  it("scoreSolution devolve exatamente objective(computeMetrics(...))", () => {
    const m = computeMetrics(input, solucao);
    expect(scoreSolution(input, solucao)).toEqual({ metrics: m, score: objective(m) });
  });

  it("J fica em [0, 100] e usa os pesos da constante", () => {
    const { metrics, score } = scoreSolution(input, solucao);
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
    const esperado =
      100 *
      (WEIGHTS.A * metrics.A +
        WEIGHTS.O * metrics.O +
        WEIGHTS.P * metrics.P +
        WEIGHTS.S * metrics.S +
        WEIGHTS.C * metrics.C);
    expect(score).toBeCloseTo(esperado, 10);
  });

  it("solução vazia pontua abaixo de solução completa", () => {
    expect(scoreSolution(input, []).score).toBeLessThan(scoreSolution(input, solucao).score);
  });
});

describe("pesos (D-15)", () => {
  it("somam 1 e são os da especificação", () => {
    expect(WEIGHTS).toEqual({ A: 0.4, O: 0.3, P: 0.15, S: 0.1, C: 0.05 });
    expect(WEIGHTS.A + WEIGHTS.O + WEIGHTS.P + WEIGHTS.S + WEIGHTS.C).toBeCloseTo(1, 10);
  });

  it("J vale 100 quando todas as métricas valem 1", () => {
    const perfeito = {
      A: 1,
      O: 1,
      P: 1,
      S: 1,
      C: 1,
      buildingOccupancy: 1,
      idleSeats: 0,
      hardViolations: 0,
      softViolations: 0,
    };
    expect(objective(perfeito)).toBeCloseTo(100, 10);
  });
});
