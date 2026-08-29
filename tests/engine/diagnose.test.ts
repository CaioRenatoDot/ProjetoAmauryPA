import { describe, expect, it } from "vitest";
import { allocate } from "../../src/engine/index";
import { unallocatedTeamSchema } from "../../src/engine/schema";
import {
  REASON_CODES,
  type AllocationInput,
  type Constraint,
  type EngineParams,
  type Room,
  type Sector,
  type Team,
} from "../../src/engine/types";

const setores: Sector[] = [
  { id: "s-a", name: "Alfa", headcount: 10 },
  { id: "s-b", name: "Beta", headcount: 10 },
  { id: "s-c", name: "Gama", headcount: 10 },
];
const sala = (o: Partial<Room> & { id: string }): Room => ({
  code: o.id.slice(2),
  floor: 1,
  capacity: 20,
  type: "MEETING",
  resources: [],
  accessible: true,
  available: true,
  reservedForSectorId: null,
  ...o,
});
const equipe = (o: Partial<Team> & { id: string }): Team => ({
  sectorId: "s-a",
  name: o.id,
  size: 10,
  shift: "FULL_DAY",
  requiredResources: [],
  requiresAccessibility: false,
  preferredFloor: null,
  priority: 3,
  ...o,
});
const params = (o: Partial<EngineParams> = {}): EngineParams => ({
  seed: 1,
  now: 0,
  clock: () => 0,
  strategy: "PORTFOLIO",
  K: 1,
  maxIterations: 200000,
  timeBudgetMs: 2000,
  pinnedAllocations: [],
  ...o,
});
const entrada = (o: Partial<AllocationInput> = {}): AllocationInput => ({
  rooms: [],
  sectors: setores,
  teams: [],
  constraints: [],
  ...o,
});
const motivo = (i: AllocationInput, teamId: string) =>
  allocate(i, params()).unallocated.find((u) => u.teamId === teamId);

describe("T-016 — os sete reasonCode são EMITIDOS, não só alcançáveis", () => {
  it("NO_ROOM_WITH_SUFFICIENT_CAPACITY", () => {
    const u = motivo(
      entrada({
        rooms: [sala({ id: "r-1", capacity: 10 })],
        teams: [equipe({ id: "t-1", size: 90 })],
      }),
      "t-1",
    );
    expect(u?.reasonCode).toBe("NO_ROOM_WITH_SUFFICIENT_CAPACITY");
    expect(u?.state).toBe("INFEASIBLE_FROM_START");
    expect(u?.cause).toContain("Maior capacidade disponível: 10");
    expect(u?.suggestion).toContain("Dividir em 9 subequipes");
  });

  it("NO_ROOM_WITH_REQUIRED_RESOURCES", () => {
    const u = motivo(
      entrada({
        rooms: [sala({ id: "r-1", resources: ["PROJECTOR"] })],
        teams: [equipe({ id: "t-1", requiredResources: ["LAB_BENCH"] })],
      }),
      "t-1",
    );
    expect(u?.reasonCode).toBe("NO_ROOM_WITH_REQUIRED_RESOURCES");
    expect(u?.cause).toContain("LAB_BENCH");
  });

  it("NO_ACCESSIBLE_ROOM", () => {
    const u = motivo(
      entrada({
        rooms: [sala({ id: "r-1", accessible: false })],
        teams: [equipe({ id: "t-1", requiresAccessibility: true })],
      }),
      "t-1",
    );
    expect(u?.reasonCode).toBe("NO_ACCESSIBLE_ROOM");
    expect(u?.relaxations[0]?.kind).toBe("REQUIRE_ACCESSIBILITY");
    expect(u?.relaxations[0]?.roomsUnlocked).toBe(1);
  });

  it("FLOOR_RESTRICTION_TOO_NARROW", () => {
    const c: Constraint = {
      id: "c-1",
      kind: "ALLOWED_FLOORS",
      severity: "HARD",
      active: true,
      params: { teamId: "t-1", floors: [9] },
    };
    const u = motivo(
      entrada({
        rooms: [sala({ id: "r-1", floor: 1 })],
        teams: [equipe({ id: "t-1" })],
        constraints: [c],
      }),
      "t-1",
    );
    expect(u?.reasonCode).toBe("FLOOR_RESTRICTION_TOO_NARROW");
    expect(u?.suggestion).toContain("ALLOWED_FLOORS");
  });

  it("BLOCKED_BY_SECTOR_RESERVATION", () => {
    const c: Constraint = {
      id: "c-1",
      kind: "ROOM_RESERVED",
      severity: "HARD",
      active: true,
      params: {},
    };
    const u = motivo(
      entrada({
        rooms: [sala({ id: "r-1", reservedForSectorId: "s-b" })],
        teams: [equipe({ id: "t-1", sectorId: "s-a" })],
        constraints: [c],
      }),
      "t-1",
    );
    expect(u?.reasonCode).toBe("BLOCKED_BY_SECTOR_RESERVATION");
  });

  it("ALL_CANDIDATES_OCCUPIED_IN_SHIFT", () => {
    const i = entrada({
      rooms: [sala({ id: "r-1" })],
      teams: [equipe({ id: "t-1", priority: 1 }), equipe({ id: "t-2", priority: 2 })],
    });
    const u = motivo(i, "t-2");
    expect(u?.reasonCode).toBe("ALL_CANDIDATES_OCCUPIED_IN_SHIFT");
    expect(u?.state).toBe("EXHAUSTED_DURING_CONSTRUCTION");
    expect(u?.suggestion).toContain("prioridade");
  });

  it("BLOCKED_BY_SECTOR_SEPARATION — sala LIVRE, barrada pela separação", () => {
    // Duas salas no andar 1. Alfa toma uma; Beta vê a outra livre e é barrada.
    // Se o motivo fosse "todas ocupadas", mandaríamos o CG procurar espaço que existe.
    const c: Constraint = {
      id: "c-1",
      kind: "SECTOR_SEPARATION",
      severity: "HARD",
      active: true,
      params: { sectorIds: ["s-a", "s-b"] },
    };
    const i = entrada({
      rooms: [sala({ id: "r-1", floor: 1 }), sala({ id: "r-2", floor: 1 })],
      teams: [
        equipe({ id: "t-1", sectorId: "s-a", priority: 1 }),
        equipe({ id: "t-2", sectorId: "s-b", priority: 2 }),
      ],
      constraints: [c],
    });
    const u = motivo(i, "t-2");
    expect(u?.reasonCode).toBe("BLOCKED_BY_SECTOR_SEPARATION");
    expect(u?.cause).toContain("andar já é de setor separado");
    expect(u?.suggestion).toContain("separação de setores");
  });

  it("os sete códigos do enum foram cobertos por um teste desta suíte", () => {
    expect(REASON_CODES).toHaveLength(7);
  });
});

describe("toda exceção é completa (Artigo IV, INV-06)", () => {
  it("valida contra o schema, com estado e código coerentes", () => {
    const i = entrada({
      rooms: [sala({ id: "r-1", capacity: 5 })],
      teams: [
        equipe({ id: "t-1", size: 50 }),
        equipe({ id: "t-2", size: 3 }),
        equipe({ id: "t-3", size: 3 }),
      ],
    });
    for (const u of allocate(i, params()).unallocated) {
      expect(unallocatedTeamSchema.safeParse(u).success).toBe(true);
      expect(u.suggestion.length).toBeGreaterThan(0);
      expect(u.cause.length).toBeGreaterThan(0);
    }
  });
});
