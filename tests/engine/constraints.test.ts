import { describe, expect, it } from "vitest";
import {
  allowedFloors,
  evaluate,
  isBlocking,
  isStatic,
  maxOccupancyRatio,
  minCapacity,
  noTimeConflict,
  requireAccessibility,
  requireResource,
  roomAvailable,
  roomReserved,
  sectorSeparation,
  slotKey,
  teamProximity,
  toConstraintCheck,
} from "../../src/engine/constraints";
import { constraintCheckSchema } from "../../src/engine/schema";
import {
  CONSTRAINT_EVALUATION,
  CONSTRAINT_KINDS,
  type AllocationState,
  type Constraint,
  type ConstraintKind,
  type Room,
  type Sector,
  type Team,
} from "../../src/engine/types";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const setores: Sector[] = [
  { id: "s-jur", name: "Jurídico", headcount: 240 },
  { id: "s-com", name: "Comercial", headcount: 1320 },
  { id: "s-tec", name: "Tecnologia", headcount: 1450 },
  { id: "s-ped", name: "P&D", headcount: 500 },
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
    requiredResources: [],
    requiresAccessibility: false,
    preferredFloor: 7,
    priority: 1,
    ...over,
  };
}

function estado(
  equipes: Team[] = [],
  alocadas: { team: Team; room: Room }[] = [],
): AllocationState {
  const teamsById = new Map(equipes.map((t) => [t.id, t]));
  const occupiedSlots = new Map<string, string>();
  const floorsBySector = new Map<string, Set<number>>();
  const floorByTeam = new Map<string, number>();

  for (const { team, room } of alocadas) {
    teamsById.set(team.id, team);
    const turnos = team.shift === "FULL_DAY" ? ["MORNING", "AFTERNOON"] : [team.shift];
    for (const t of turnos) {
      occupiedSlots.set(slotKey(room.id, t as "MORNING" | "AFTERNOON"), team.id);
    }
    const andares = floorsBySector.get(team.sectorId) ?? new Set<number>();
    andares.add(room.floor);
    floorsBySector.set(team.sectorId, andares);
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

const vazio = estado();

// ---------------------------------------------------------------------------
// Avaliadores estáticos
// ---------------------------------------------------------------------------

describe("minCapacity", () => {
  it("aprova e mostra a conta", () => {
    const r = minCapacity(equipe({ size: 42 }), sala({ capacity: 45 }));
    expect(r).toMatchObject({ applicable: true, satisfied: true, detail: "42 ≤ 45" });
  });

  it("reprova e mostra a conta", () => {
    expect(minCapacity(equipe({ size: 50 }), sala({ capacity: 45 })).detail).toBe("50 > 45");
  });

  it("aceita a equipe que ocupa a sala exatamente", () => {
    expect(minCapacity(equipe({ size: 45 }), sala({ capacity: 45 })).satisfied).toBe(true);
  });
});

describe("roomAvailable", () => {
  it("reprova sala em manutenção (RN-05)", () => {
    const r = roomAvailable(equipe(), sala({ available: false }));
    expect(r.satisfied).toBe(false);
    expect(r.detail).toContain("indisponível");
  });
});

describe("requireResource", () => {
  const c: Constraint = {
    id: "c-04",
    kind: "REQUIRE_RESOURCE",
    severity: "HARD",
    active: true,
    params: { teamId: "t-dev-a" },
  };

  it("aprova listando os recursos exigidos", () => {
    const t = equipe({ requiredResources: ["PROJECTOR", "VIDEOCONF"] });
    expect(requireResource(t, sala(), vazio, c).detail).toBe(
      "PROJECTOR, VIDEOCONF presentes na sala 704",
    );
  });

  it("reprova nomeando o que falta, não o que existe", () => {
    const t = equipe({ requiredResources: ["PROJECTOR", "LAB_BENCH", "HIGH_POWER"] });
    expect(requireResource(t, sala(), vazio, c).detail).toBe(
      "sala 704 não tem: LAB_BENCH, HIGH_POWER",
    );
  });

  it("não se aplica a outra equipe", () => {
    const t = equipe({ id: "t-outra", requiredResources: ["LAB_BENCH"] });
    expect(requireResource(t, sala(), vazio, c).applicable).toBe(false);
  });
});

describe("requireAccessibility", () => {
  const c: Constraint = {
    id: "c-06",
    kind: "REQUIRE_ACCESSIBILITY",
    severity: "HARD",
    active: true,
    params: { teamId: "t-inclusao" },
  };
  const t = equipe({ id: "t-inclusao", name: "Inclusão", requiresAccessibility: true });

  it("aprova sala acessível", () => {
    expect(requireAccessibility(t, sala({ accessible: true }), vazio, c).detail).toBe(
      "sala 704 é acessível",
    );
  });

  it("reprova sala não acessível", () => {
    const r = requireAccessibility(t, sala({ accessible: false }), vazio, c);
    expect(r).toMatchObject({ satisfied: false, detail: "sala 704 não é acessível" });
  });

  it("não se aplica quando a equipe não exige acessibilidade", () => {
    const semExigencia = equipe({ id: "t-inclusao", requiresAccessibility: false });
    expect(
      requireAccessibility(semExigencia, sala({ accessible: false }), vazio, c).applicable,
    ).toBe(false);
  });
});

describe("allowedFloors", () => {
  const c: Constraint = {
    id: "c-07",
    kind: "ALLOWED_FLOORS",
    severity: "HARD",
    active: true,
    params: { teamId: "t-dev-a", floors: [7, 8, 9] },
  };

  it("aprova mostrando o conjunto permitido", () => {
    expect(allowedFloors(equipe(), sala({ floor: 7 }), vazio, c).detail).toBe(
      "andar 7 ∈ {7, 8, 9}",
    );
  });

  it("reprova mostrando o conjunto permitido", () => {
    expect(allowedFloors(equipe(), sala({ floor: 4 }), vazio, c).detail).toBe(
      "andar 4 ∉ {7, 8, 9}",
    );
  });
});

describe("roomReserved", () => {
  it("aprova equipe do setor dono da sala", () => {
    const t = equipe({ sectorId: "s-ped", name: "Instrumentação" });
    const r = roomReserved(t, sala({ code: "305", reservedForSectorId: "s-ped" }), vazio);
    expect(r.satisfied).toBe(true);
    expect(r.detail).toContain("reservada a P&D");
  });

  it("reprova nomeando os dois setores (RN-06)", () => {
    const t = equipe({ sectorId: "s-com", name: "Grandes Contas" });
    const r = roomReserved(t, sala({ code: "305", reservedForSectorId: "s-ped" }), vazio);
    expect(r.satisfied).toBe(false);
    expect(r.detail).toBe("sala 305 é reservada a P&D; Grandes Contas é de Comercial");
  });

  it("não se aplica a sala sem reserva", () => {
    expect(roomReserved(equipe(), sala({ reservedForSectorId: null }), vazio).applicable).toBe(
      false,
    );
  });
});

describe("maxOccupancyRatio", () => {
  const c: Constraint = {
    id: "c-12",
    kind: "MAX_OCCUPANCY_RATIO",
    severity: "SOFT",
    active: true,
    params: { ratio: 0.95 },
  };

  it("aprova mostrando percentual e limite", () => {
    expect(maxOccupancyRatio(equipe({ size: 42 }), sala({ capacity: 45 }), vazio, c).detail).toBe(
      "42/45 = 93% ≤ 95%",
    );
  });

  it("reprova mostrando percentual e limite", () => {
    const r = maxOccupancyRatio(equipe({ size: 44 }), sala({ capacity: 45 }), vazio, c);
    expect(r).toMatchObject({ satisfied: false, detail: "44/45 = 98% > 95%" });
  });
});

// ---------------------------------------------------------------------------
// Avaliadores dinâmicos
// ---------------------------------------------------------------------------

describe("noTimeConflict — D-01", () => {
  it("aprova sala com os dois slots livres para FULL_DAY", () => {
    const r = noTimeConflict(equipe({ shift: "FULL_DAY" }), sala(), vazio);
    expect(r.satisfied).toBe(true);
    expect(r.detail).toBe("slot(s) de manhã e tarde da sala 704 livres");
  });

  it("MORNING e AFTERNOON convivem na mesma sala (RN-02)", () => {
    const manha = equipe({ id: "t-m", name: "Manhã", shift: "MORNING" });
    const tarde = equipe({ id: "t-t", name: "Tarde", shift: "AFTERNOON" });
    const st = estado([manha, tarde], [{ team: manha, room: sala() }]);
    expect(noTimeConflict(tarde, sala(), st).satisfied).toBe(true);
  });

  it("bloqueia segunda equipe no mesmo turno mesmo com capacidade sobrando", () => {
    // O ponto de D-01: sala de 45 com uma equipe de 10 não recebe outra de 10.
    const primeira = equipe({ id: "t-1", name: "Alfa", size: 10, shift: "MORNING" });
    const segunda = equipe({ id: "t-2", name: "Beta", size: 10, shift: "MORNING" });
    const st = estado([primeira, segunda], [{ team: primeira, room: sala({ capacity: 45 }) }]);
    const r = noTimeConflict(segunda, sala({ capacity: 45 }), st);
    expect(r.satisfied).toBe(false);
    expect(r.detail).toBe("sala 704: manhã ocupada por Alfa");
  });

  it("FULL_DAY é bloqueada por uma equipe da manhã", () => {
    const manha = equipe({ id: "t-m", name: "Alfa", shift: "MORNING" });
    const diaTodo = equipe({ id: "t-f", name: "Beta", shift: "FULL_DAY" });
    const st = estado([manha, diaTodo], [{ team: manha, room: sala() }]);
    expect(noTimeConflict(diaTodo, sala(), st).detail).toContain("manhã ocupada por Alfa");
  });
});

describe("sectorSeparation — simetria", () => {
  const c: Constraint = {
    id: "c-09",
    kind: "SECTOR_SEPARATION",
    severity: "HARD",
    active: true,
    params: { sectorIds: ["s-jur", "s-com"] },
  };

  const contencioso = equipe({ id: "t-jur", name: "Contencioso", sectorId: "s-jur" });
  const grandesContas = equipe({ id: "t-com", name: "Grandes Contas", sectorId: "s-com" });
  const andar6 = sala({ id: "r-602", code: "602", floor: 6 });

  it("Jurídico no andar 6 bloqueia Comercial", () => {
    const st = estado([contencioso, grandesContas], [{ team: contencioso, room: andar6 }]);
    const r = sectorSeparation(grandesContas, sala({ id: "r-604", code: "604", floor: 6 }), st, c);
    expect(r.satisfied).toBe(false);
    expect(r.detail).toContain("andar 6 já tem Jurídico (Contencioso)");
  });

  it("Comercial no andar 6 bloqueia Jurídico — o veredito é o mesmo", () => {
    // A ordem dos setores em params.sectorIds não pode importar. Assimetria aqui
    // viraria dependência de ordem de entrada, que MR-03 caçaria só na T-022,
    // num cenário de 85 equipes.
    const st = estado([contencioso, grandesContas], [{ team: grandesContas, room: andar6 }]);
    const r = sectorSeparation(contencioso, sala({ id: "r-604", code: "604", floor: 6 }), st, c);
    expect(r.satisfied).toBe(false);
    expect(r.detail).toContain("andar 6 já tem Comercial (Grandes Contas)");
  });

  it("simetria vale para os dois sentidos e as duas ordens de params", () => {
    const invertida: Constraint = { ...c, params: { sectorIds: ["s-com", "s-jur"] } };
    const outra = sala({ id: "r-604", code: "604", floor: 6 });

    const jurPrimeiro = estado([contencioso, grandesContas], [{ team: contencioso, room: andar6 }]);
    const comPrimeiro = estado(
      [contencioso, grandesContas],
      [{ team: grandesContas, room: andar6 }],
    );

    for (const restricao of [c, invertida]) {
      expect(sectorSeparation(grandesContas, outra, jurPrimeiro, restricao).satisfied).toBe(false);
      expect(sectorSeparation(contencioso, outra, comPrimeiro, restricao).satisfied).toBe(false);
    }
  });

  it("libera andar onde o outro setor não está", () => {
    const st = estado([contencioso, grandesContas], [{ team: contencioso, room: andar6 }]);
    const r = sectorSeparation(grandesContas, sala({ floor: 3 }), st, c);
    expect(r.satisfied).toBe(true);
    expect(r.detail).toBe("andar 3 não tem equipes de Jurídico");
  });

  it("o mesmo setor pode compartilhar andar consigo mesmo", () => {
    const outroJur = equipe({ id: "t-jur2", name: "Auditoria", sectorId: "s-jur" });
    const st = estado([contencioso, outroJur], [{ team: contencioso, room: andar6 }]);
    expect(sectorSeparation(outroJur, sala({ floor: 6 }), st, c).satisfied).toBe(true);
  });

  it("não se aplica a setor fora do par", () => {
    const st = estado([contencioso], [{ team: contencioso, room: andar6 }]);
    const tec = equipe({ sectorId: "s-tec" });
    expect(sectorSeparation(tec, sala({ floor: 6 }), st, c).applicable).toBe(false);
  });
});

describe("teamProximity — SOFT, D-27", () => {
  const c: Constraint = {
    id: "c-10",
    kind: "TEAM_PROXIMITY",
    severity: "SOFT",
    active: true,
    params: { teamIds: ["t-dev-a", "t-dev-b"] },
  };
  const devB = equipe({ id: "t-dev-b", name: "Desenvolvimento B" });

  it("aprova mesmo andar", () => {
    const st = estado([devB], [{ team: devB, room: sala({ floor: 7 }) }]);
    expect(teamProximity(equipe(), sala({ floor: 7 }), st, c).detail).toBe(
      "Desenvolvimento B no andar 7 (mesmo andar)",
    );
  });

  it("aprova andar adjacente", () => {
    const st = estado([devB], [{ team: devB, room: sala({ floor: 8 }) }]);
    expect(teamProximity(equipe(), sala({ floor: 7 }), st, c).detail).toBe(
      "Desenvolvimento B no andar 8 (andar adjacente)",
    );
  });

  it("reprova com a distância explícita, não com 'não atendida'", () => {
    const st = estado([devB], [{ team: devB, room: sala({ floor: 3 }) }]);
    const r = teamProximity(equipe(), sala({ floor: 7 }), st, c);
    expect(r.satisfied).toBe(false);
    expect(r.detail).toBe("Desenvolvimento B está no andar 3; diferença de 4 andares");
  });

  it("é simétrica entre as duas equipes do par", () => {
    const devA = equipe();
    const st = estado([devA, devB], [{ team: devA, room: sala({ floor: 7 }) }]);
    const r = teamProximity(devB, sala({ floor: 3 }), st, c);
    expect(r.satisfied).toBe(false);
    expect(r.detail).toContain("Desenvolvimento A está no andar 7");
  });

  it("não se aplica enquanto a parceira não foi alocada", () => {
    const st = estado([devB]);
    const r = teamProximity(equipe(), sala(), st, c);
    expect(r.applicable).toBe(false);
    expect(r.detail).toBe("Desenvolvimento B ainda não foi alocada");
  });
});

// ---------------------------------------------------------------------------
// Cobertura, tradução e classificação
// ---------------------------------------------------------------------------

// Uma restrição por kind. O tipo `Record<ConstraintKind, Constraint>` faz este
// próprio fixture falhar a compilação se alguém acrescentar um kind e esquecer
// de representá-lo aqui.
const UMA_DE_CADA: { [K in ConstraintKind]: Extract<Constraint, { kind: K }> } = {
  MIN_CAPACITY: { id: "x1", kind: "MIN_CAPACITY", severity: "HARD", active: true, params: {} },
  NO_TIME_CONFLICT: {
    id: "x2",
    kind: "NO_TIME_CONFLICT",
    severity: "HARD",
    active: true,
    params: {},
  },
  ROOM_RESERVED: { id: "x3", kind: "ROOM_RESERVED", severity: "HARD", active: true, params: {} },
  REQUIRE_RESOURCE: {
    id: "x4",
    kind: "REQUIRE_RESOURCE",
    severity: "HARD",
    active: true,
    params: { teamId: "t-dev-a" },
  },
  REQUIRE_ACCESSIBILITY: {
    id: "x5",
    kind: "REQUIRE_ACCESSIBILITY",
    severity: "HARD",
    active: true,
    params: { teamId: "t-dev-a" },
  },
  ALLOWED_FLOORS: {
    id: "x6",
    kind: "ALLOWED_FLOORS",
    severity: "HARD",
    active: true,
    params: { teamId: "t-dev-a", floors: [7] },
  },
  SECTOR_SEPARATION: {
    id: "x7",
    kind: "SECTOR_SEPARATION",
    severity: "HARD",
    active: true,
    params: { sectorIds: ["s-jur", "s-com"] },
  },
  TEAM_PROXIMITY: {
    id: "x8",
    kind: "TEAM_PROXIMITY",
    severity: "SOFT",
    active: true,
    params: { teamIds: ["t-dev-a", "t-dev-b"] },
  },
  MAX_OCCUPANCY_RATIO: {
    id: "x9",
    kind: "MAX_OCCUPANCY_RATIO",
    severity: "SOFT",
    active: true,
    params: { ratio: 0.95 },
  },
};

describe("cobertura dos avaliadores", () => {
  it("todo kind do enum tem avaliador registrado", () => {
    // O modo de falha que este teste evita é o pior possível: um kind sem
    // avaliador seria tratado como restrição inexistente, e o motor produziria
    // alocações que PARECEM válidas.
    for (const kind of CONSTRAINT_KINDS) {
      const constraint = UMA_DE_CADA[kind];
      expect(constraint.kind).toBe(kind);
      const r = evaluate(constraint, equipe(), sala(), vazio);
      expect(r).toHaveProperty("applicable");
      expect(r).toHaveProperty("satisfied");
      expect(typeof r.detail).toBe("string");
    }
  });

  it("todo avaliador produz detail não vazio", () => {
    // `detail` vazio passaria pelo tipo e morreria na validação do schema, longe
    // da causa. Aqui a falha aponta o avaliador.
    for (const kind of CONSTRAINT_KINDS) {
      expect(evaluate(UMA_DE_CADA[kind], equipe(), sala(), vazio).detail.length).toBeGreaterThan(0);
    }
  });

  it("todo kind está classificado como estático ou dinâmico (D-07)", () => {
    const dinamicos = CONSTRAINT_KINDS.filter((k) => !isStatic(k));
    expect([...dinamicos].sort()).toEqual([
      "NO_TIME_CONFLICT",
      "SECTOR_SEPARATION",
      "TEAM_PROXIMITY",
    ]);
    for (const kind of CONSTRAINT_KINDS) {
      expect(CONSTRAINT_EVALUATION[kind]).toBeDefined();
    }
  });
});

describe("toConstraintCheck — a regra de D-27 num lugar só", () => {
  it("HARD insatisfeita não vira check: a sala foi filtrada", () => {
    const hard = UMA_DE_CADA.MIN_CAPACITY;
    const r = minCapacity(equipe({ size: 50 }), sala({ capacity: 45 }));
    expect(toConstraintCheck(hard, r)).toBeNull();
    expect(isBlocking(hard, r)).toBe(true);
  });

  it("SOFT insatisfeita vira NOT_MET e passa no schema", () => {
    const soft = UMA_DE_CADA.MAX_OCCUPANCY_RATIO;
    const r = maxOccupancyRatio(equipe({ size: 44 }), sala({ capacity: 45 }), vazio, soft);
    const check = toConstraintCheck(soft, r);
    expect(check).toMatchObject({ status: "NOT_MET", severity: "SOFT" });
    expect(constraintCheckSchema.safeParse(check).success).toBe(true);
    expect(isBlocking(soft, r)).toBe(false);
  });

  it("satisfeita vira PASS; não aplicável vira NOT_APPLICABLE", () => {
    const hard = UMA_DE_CADA.MIN_CAPACITY;
    const ok = toConstraintCheck(hard, minCapacity(equipe(), sala()));
    expect(ok?.status).toBe("PASS");

    const naoAplicavel = toConstraintCheck(
      UMA_DE_CADA.ROOM_RESERVED,
      roomReserved(equipe(), sala({ reservedForSectorId: null }), vazio),
    );
    expect(naoAplicavel?.status).toBe("NOT_APPLICABLE");
  });

  it("todo check produzido valida contra o schema", () => {
    for (const kind of CONSTRAINT_KINDS) {
      const c = UMA_DE_CADA[kind];
      const check = toConstraintCheck(c, evaluate(c, equipe(), sala(), vazio));
      if (check !== null) expect(constraintCheckSchema.safeParse(check).success).toBe(true);
    }
  });
});
