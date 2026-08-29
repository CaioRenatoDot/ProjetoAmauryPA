import { describe, expect, it } from "vitest";
import { greedyConstruct, orderTeams, staticFeasibility } from "../../src/engine/greedy";
import { allocationSchema } from "../../src/engine/schema";
import type {
  AllocationInput,
  Constraint,
  EngineParams,
  Room,
  Sector,
  Team,
} from "../../src/engine/types";

const setores: Sector[] = [
  { id: "s-tec", name: "Tecnologia", headcount: 100 },
  { id: "s-com", name: "Comercial", headcount: 100 },
  { id: "s-jur", name: "Jurídico", headcount: 100 },
];

function sala(over: Partial<Room> & { id: string }): Room {
  return {
    code: over.id.replace("r-", ""),
    floor: 1,
    capacity: 20,
    type: "MEETING",
    resources: [],
    accessible: true,
    available: true,
    reservedForSectorId: null,
    ...over,
  };
}

function equipe(over: Partial<Team> & { id: string }): Team {
  return {
    sectorId: "s-tec",
    name: over.id,
    size: 10,
    shift: "FULL_DAY",
    requiredResources: [],
    requiresAccessibility: false,
    preferredFloor: null,
    priority: 3,
    ...over,
  };
}

function entrada(over: Partial<AllocationInput> = {}): AllocationInput {
  return { rooms: [], sectors: setores, teams: [], constraints: [], ...over };
}

function params(over: Partial<EngineParams> = {}): EngineParams {
  return {
    seed: 42,
    now: 0,
    clock: () => 0,
    strategy: "PORTFOLIO",
    K: 1,
    maxIterations: 200_000,
    timeBudgetMs: 2000,
    pinnedAllocations: [],
    ...over,
  };
}

const estadoVazio = {
  teamsById: new Map<string, Team>(),
  sectorsById: new Map(setores.map((s) => [s.id, s])),
  occupiedSlots: new Map<string, string>(),
  floorsBySector: new Map<string, Set<number>>(),
  floorByTeam: new Map<string, number>(),
};

// ---------------------------------------------------------------------------

describe("Fase 0 — viabilidade estática", () => {
  it("reporta o PRIMEIRO filtro que zerou o conjunto", () => {
    // Existem salas grandes, mas nenhuma acessível: o motivo é acessibilidade,
    // não capacidade.
    const rooms = [
      sala({ id: "r-1", capacity: 5, accessible: true }),
      sala({ id: "r-2", capacity: 50, accessible: false }),
    ];
    const t = equipe({ id: "t-1", size: 30, requiresAccessibility: true });
    const c: Constraint = {
      id: "c-1",
      kind: "REQUIRE_ACCESSIBILITY",
      severity: "HARD",
      active: true,
      params: { teamId: "t-1" },
    };
    const r = staticFeasibility(t, entrada({ rooms, teams: [t], constraints: [c] }), estadoVazio);
    expect(r.candidates).toHaveLength(0);
    expect(r.eliminatedBy).toBe("REQUIRE_ACCESSIBILITY");
  });

  it("capacidade é filtro implícito, sem precisar de linha de restrição", () => {
    const rooms = [sala({ id: "r-1", capacity: 5 })];
    const t = equipe({ id: "t-1", size: 30 });
    const r = staticFeasibility(t, entrada({ rooms, teams: [t] }), estadoVazio);
    expect(r.eliminatedBy).toBe("MIN_CAPACITY");
  });

  it("sala indisponível nunca é candidata (RN-05)", () => {
    const rooms = [sala({ id: "r-1", capacity: 50, available: false })];
    const t = equipe({ id: "t-1", size: 10 });
    expect(
      staticFeasibility(t, entrada({ rooms, teams: [t] }), estadoVazio).candidates,
    ).toHaveLength(0);
  });

  it("não pré-computa restrição dinâmica (D-07)", () => {
    // SECTOR_SEPARATION depende do estado; na Fase 0 a sala continua candidata.
    const rooms = [sala({ id: "r-1", capacity: 50 })];
    const t = equipe({ id: "t-1", sectorId: "s-jur" });
    const c: Constraint = {
      id: "c-9",
      kind: "SECTOR_SEPARATION",
      severity: "HARD",
      active: true,
      params: { sectorIds: ["s-jur", "s-com"] },
    };
    const r = staticFeasibility(t, entrada({ rooms, teams: [t], constraints: [c] }), estadoVazio);
    expect(r.candidates).toHaveLength(1);
  });
});

describe("Fase 1 — ordenação determinística (Artigo II)", () => {
  it("prioridade, depois menos candidatas, depois maior, depois id", () => {
    const teams = [
      equipe({ id: "t-d", priority: 2, size: 10 }),
      equipe({ id: "t-a", priority: 1, size: 10 }),
      equipe({ id: "t-c", priority: 1, size: 30 }),
      equipe({ id: "t-b", priority: 1, size: 10 }),
    ];
    const via = new Map(teams.map((t) => [t.id, { candidates: [], eliminatedBy: null }]));
    expect(orderTeams(teams, via).map((t) => t.id)).toEqual(["t-c", "t-a", "t-b", "t-d"]);
  });

  it("a ordem não depende da ordem do array de entrada", () => {
    const teams = [
      equipe({ id: "t-a", priority: 1 }),
      equipe({ id: "t-b", priority: 1 }),
      equipe({ id: "t-c", priority: 1 }),
    ];
    const via = new Map(teams.map((t) => [t.id, { candidates: [], eliminatedBy: null }]));
    const direta = orderTeams(teams, via).map((t) => t.id);
    const invertida = orderTeams([...teams].reverse(), via).map((t) => t.id);
    expect(invertida).toEqual(direta);
  });

  it("equipe mais restrita passa na frente", () => {
    const a = equipe({ id: "t-a", priority: 1 });
    const b = equipe({ id: "t-b", priority: 1 });
    const via = new Map([
      ["t-a", { candidates: [sala({ id: "r-1" }), sala({ id: "r-2" })], eliminatedBy: null }],
      ["t-b", { candidates: [sala({ id: "r-1" })], eliminatedBy: null }],
    ]);
    expect(orderTeams([a, b], via).map((t) => t.id)).toEqual(["t-b", "t-a"]);
  });
});

describe("Fase 2 — slot exclusivo (D-01)", () => {
  it("MORNING e AFTERNOON dividem a sala; a segunda da manhã fica de fora", () => {
    const rooms = [sala({ id: "r-1", capacity: 50 })];
    const teams = [
      equipe({ id: "t-m1", shift: "MORNING", priority: 1 }),
      equipe({ id: "t-t1", shift: "AFTERNOON", priority: 1 }),
      equipe({ id: "t-m2", shift: "MORNING", priority: 2 }),
    ];
    const c = greedyConstruct(entrada({ rooms, teams }), params());
    expect(c.allocations.map((a) => a.teamId).sort()).toEqual(["t-m1", "t-t1"]);
    expect(c.unallocated.map((u) => u.teamId)).toEqual(["t-m2"]);
    expect(c.unallocated[0]?.state).toBe("EXHAUSTED_DURING_CONSTRUCTION");
    expect(c.unallocated[0]?.dynamicBlocks.get("NO_TIME_CONFLICT")).toBe(1);
  });

  it("capacidade sobrando não autoriza dividir o slot", () => {
    // Sala de 50; duas equipes de 10 pela manhã. A segunda NÃO entra.
    const rooms = [sala({ id: "r-1", capacity: 50 })];
    const teams = [
      equipe({ id: "t-a", shift: "MORNING", size: 10 }),
      equipe({ id: "t-b", shift: "MORNING", size: 10 }),
    ];
    const c = greedyConstruct(entrada({ rooms, teams }), params());
    expect(c.allocations).toHaveLength(1);
  });

  it("FULL_DAY ocupa os dois slots da sala", () => {
    const rooms = [sala({ id: "r-1", capacity: 50 })];
    const teams = [
      equipe({ id: "t-f", shift: "FULL_DAY", priority: 1 }),
      equipe({ id: "t-m", shift: "MORNING", priority: 2 }),
    ];
    const c = greedyConstruct(entrada({ rooms, teams }), params());
    expect(c.allocations).toHaveLength(1);
    expect(c.allocations[0]?.slots).toHaveLength(2);
  });
});

describe("justificativa produzida pela construção", () => {
  const rooms = [
    sala({ id: "r-1", capacity: 12, floor: 3 }),
    sala({ id: "r-2", capacity: 40, floor: 5 }),
    sala({ id: "r-3", capacity: 60, floor: 6 }),
    sala({ id: "r-4", capacity: 80, floor: 7 }),
  ];
  const t = equipe({ id: "t-1", size: 10, preferredFloor: 3 });
  const c = greedyConstruct(entrada({ rooms, teams: [t] }), params());

  it("toda alocação valida contra o schema (AC-03)", () => {
    for (const a of c.allocations) expect(allocationSchema.safeParse(a).success).toBe(true);
  });

  it("alternativesEvaluated conta a escolhida (D-16) e topAlternatives tem no máximo 3", () => {
    const e = c.allocations[0]?.explanation;
    expect(e?.alternativesEvaluated).toBe(4);
    expect(e?.topAlternatives).toHaveLength(3);
  });

  it("topAlternatives sai ordenada por score decrescente", () => {
    const scores = c.allocations[0]?.explanation.topAlternatives.map((a) => a.score) ?? [];
    expect([...scores].sort((x, y) => y - x)).toEqual(scores);
  });

  it("sala única produz ONLY_CANDIDATE e topAlternatives vazio", () => {
    const so = greedyConstruct(
      entrada({ rooms: [sala({ id: "r-1", capacity: 12 })], teams: [equipe({ id: "t-1" })] }),
      params(),
    );
    const e = so.allocations[0]?.explanation;
    expect(e?.decidingFactor).toBe("ONLY_CANDIDATE");
    expect(e?.alternativesEvaluated).toBe(1);
    expect(e?.topAlternatives).toEqual([]);
  });

  it("a frase-resumo cita a restrição flexível sacrificada (D-27, RF-11)", () => {
    // MAX_OCCUPANCY_RATIO apertada: a única sala viável a descumpre.
    const apertada: Constraint = {
      id: "c-12",
      kind: "MAX_OCCUPANCY_RATIO",
      severity: "SOFT",
      active: true,
      params: { ratio: 0.5 },
    };
    const r = greedyConstruct(
      entrada({
        rooms: [sala({ id: "r-1", capacity: 12 })],
        teams: [equipe({ id: "t-1", size: 11 })],
        constraints: [apertada],
      }),
      params(),
    );
    const e = r.allocations[0]?.explanation;
    expect(e?.checks.some((c) => c.status === "NOT_MET")).toBe(true);
    expect(e?.summary).toContain("Em troca, abriu mão de");
    expect(e?.summary).toContain("MAX_OCCUPANCY_RATIO");
  });
});

describe("pinagem (RF-17, AC-10)", () => {
  // A sala r-boa vence por score: mesmo andar preferido e melhor aproveitamento.
  const rooms = [
    sala({ id: "r-boa", capacity: 12, floor: 3 }),
    sala({ id: "r-ruim", capacity: 80, floor: 9 }),
  ];
  const t = equipe({ id: "t-1", size: 10, preferredFloor: 3 });

  it("sem pinagem, o guloso escolhe a sala boa", () => {
    const c = greedyConstruct(entrada({ rooms, teams: [t] }), params());
    expect(c.allocations[0]?.roomId).toBe("r-boa");
  });

  it("pinar a sala PIOR sobrevive: o guloso não a troca pela que preferiria", () => {
    // Pinar o que ele escolheria de qualquer jeito não provaria nada.
    const c = greedyConstruct(
      entrada({ rooms, teams: [t] }),
      params({ pinnedAllocations: [{ teamId: "t-1", roomId: "r-ruim" }] }),
    );
    expect(c.allocations).toHaveLength(1);
    expect(c.allocations[0]?.roomId).toBe("r-ruim");
    expect(c.allocations[0]?.explanation.decidingFactor).toBe("PINNED");
    expect(c.allocations[0]?.explanation.summary).toContain("fixada pelo Coordenador Geral");
  });

  it("a alocação pinada valida contra o schema como qualquer outra", () => {
    const c = greedyConstruct(
      entrada({ rooms, teams: [t] }),
      params({ pinnedAllocations: [{ teamId: "t-1", roomId: "r-ruim" }] }),
    );
    expect(allocationSchema.safeParse(c.allocations[0]).success).toBe(true);
  });

  it("a pinagem desloca as demais equipes, e não o contrário", () => {
    const outra = equipe({ id: "t-2", size: 10, preferredFloor: 9, priority: 1 });
    const c = greedyConstruct(
      entrada({ rooms, teams: [t, outra] }),
      params({ pinnedAllocations: [{ teamId: "t-1", roomId: "r-ruim" }] }),
    );
    // t-2 preferiria r-ruim (andar 9), mas ela está pinada para t-1.
    expect(c.allocations.find((a) => a.teamId === "t-1")?.roomId).toBe("r-ruim");
    expect(c.allocations.find((a) => a.teamId === "t-2")?.roomId).toBe("r-boa");
  });

  it("pinagem que viola restrição rígida falha alto, em vez de gerar violação", () => {
    // Silenciar aqui produziria hardViolations não vazio e quebraria INV-02.
    const pequena = [sala({ id: "r-p", capacity: 3 })];
    expect(() =>
      greedyConstruct(
        entrada({ rooms: pequena, teams: [equipe({ id: "t-1", size: 10 })] }),
        params({ pinnedAllocations: [{ teamId: "t-1", roomId: "r-p" }] }),
      ),
    ).toThrow(/Pinagem inviável/);
  });

  it("pinagem apontando para entidade inexistente falha alto", () => {
    expect(() =>
      greedyConstruct(
        entrada({ rooms, teams: [t] }),
        params({ pinnedAllocations: [{ teamId: "t-1", roomId: "r-fantasma" }] }),
      ),
    ).toThrow(/não existe/);
  });
});

describe("nenhuma equipe some (Artigo IV, INV-03)", () => {
  it("toda equipe está em allocations ou em unallocated, nunca nas duas", () => {
    const rooms = [
      sala({ id: "r-1", capacity: 12 }),
      sala({ id: "r-2", capacity: 12 }),
      sala({ id: "r-3", capacity: 4 }),
    ];
    const teams = [
      equipe({ id: "t-1", size: 10 }),
      equipe({ id: "t-2", size: 10 }),
      equipe({ id: "t-3", size: 10 }),
      equipe({ id: "t-4", size: 99 }),
    ];
    const c = greedyConstruct(entrada({ rooms, teams }), params());
    const alocadas = new Set(c.allocations.map((a) => a.teamId));
    const naoAlocadas = new Set(c.unallocated.map((u) => u.teamId));
    expect(alocadas.size + naoAlocadas.size).toBe(teams.length);
    for (const t of teams) {
      expect(alocadas.has(t.id) !== naoAlocadas.has(t.id)).toBe(true);
    }
  });
});

describe("determinismo (Artigo II)", () => {
  const rooms = Array.from({ length: 6 }, (_, i) =>
    sala({ id: `r-${i}`, capacity: 10 + i * 5, floor: (i % 9) + 1 }),
  );
  const teams = Array.from({ length: 8 }, (_, i) =>
    equipe({ id: `t-${i}`, size: 5 + i * 3, priority: (i % 5) + 1 }),
  );

  it("duas execuções idênticas produzem a mesma saída", () => {
    const a = greedyConstruct(entrada({ rooms, teams }), params());
    const b = greedyConstruct(entrada({ rooms, teams }), params());
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it("embaralhar a ordem dos arrays de entrada não muda a saída", () => {
    const a = greedyConstruct(entrada({ rooms, teams }), params());
    const b = greedyConstruct(
      entrada({ rooms: [...rooms].reverse(), teams: [...teams].reverse() }),
      params(),
    );
    expect(b.assignments).toEqual(a.assignments);
  });
});

describe("maxIterations é o limite com efeito sobre a saída (D-02)", () => {
  it("com teto baixo, a construção para e aloca menos", () => {
    const rooms = Array.from({ length: 10 }, (_, i) => sala({ id: `r-${i}`, capacity: 50 }));
    const teams = Array.from({ length: 10 }, (_, i) => equipe({ id: `t-${i}` }));
    const cheio = greedyConstruct(entrada({ rooms, teams }), params());
    const truncado = greedyConstruct(entrada({ rooms, teams }), params({ maxIterations: 5 }));
    expect(truncado.iterations).toBeLessThanOrEqual(5);
    expect(truncado.allocations.length).toBeLessThan(cheio.allocations.length);
  });
});
