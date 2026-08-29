import { describe, expect, it } from "vitest";
import { allocate } from "../../src/engine/index";
import { buildOrders, runPortfolio } from "../../src/engine/portfolio";
import { allocationResultSchema } from "../../src/engine/schema";
import { ENGINE_VERSION } from "../../src/engine/version";
import type { AllocationInput, EngineParams, Room, Sector, Team } from "../../src/engine/types";

const setores: Sector[] = [{ id: "s-a", name: "Alfa", headcount: 10 }];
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
  seed: 7,
  now: 0,
  clock: () => 0,
  strategy: "PORTFOLIO",
  K: 5,
  maxIterations: 200000,
  timeBudgetMs: 2000,
  pinnedAllocations: [],
  ...o,
});

const rooms = Array.from({ length: 12 }, (_, i) =>
  sala({ id: `r-${i}`, capacity: 8 + i * 4, floor: (i % 9) + 1 }),
);
const teams = Array.from({ length: 14 }, (_, i) =>
  equipe({
    id: `t-${String(i).padStart(2, "0")}`,
    size: 5 + i * 3,
    priority: (i % 5) + 1,
    preferredFloor: (i % 9) + 1,
  }),
);
const input: AllocationInput = { rooms, sectors: setores, teams, constraints: [] };

describe("T-017 — portfólio multi-start", () => {
  it("executa K construções, com k=0 sempre first-fit", () => {
    const p = runPortfolio(input, params({ K: 5 }));
    expect(p.candidates).toHaveLength(5);
    expect(p.candidates[0]?.start).toBe(0);
  });

  it("K=3 do TEST_PARAMS produz três construções", () => {
    expect(runPortfolio(input, params({ K: 3 })).candidates).toHaveLength(3);
  });

  it("a perturbação é leve: a maioria das equipes fica no lugar", () => {
    const ordens = buildOrders(input, params({ K: 3 }));
    const padrao = ordens[1] ?? [];
    const perturbada = ordens[2] ?? [];
    const iguais = perturbada.filter((t, i) => t.id === padrao[i]?.id).length;
    expect(iguais).toBeGreaterThan(padrao.length / 2);
    expect(perturbada.map((t) => t.id)).not.toEqual(padrao.map((t) => t.id));
  });

  it("D-22: a vencedora nunca aloca menos equipes que o first-fit (INV-11)", () => {
    for (const seed of [1, 2, 3, 7, 11, 42]) {
      const p = runPortfolio(input, params({ seed }));
      const firstFit = p.candidates[0];
      expect(p.winner.teamsAllocated).toBeGreaterThanOrEqual(firstFit?.teamsAllocated ?? 0);
      expect(p.winner.score).toBeGreaterThanOrEqual(firstFit?.score ?? 0);
    }
  });

  it("DOMINANCE_GUARD_ACTIVE só quando nenhuma outra candidata qualifica", () => {
    const p = runPortfolio(input, params());
    const firstFit = p.candidates[0];
    const elegiveis = p.candidates.filter(
      (c) => c.teamsAllocated >= (firstFit?.teamsAllocated ?? 0),
    );
    expect(p.selectionNote === "DOMINANCE_GUARD_ACTIVE").toBe(elegiveis.length === 1);
  });

  it("é determinístico: mesma seed, mesma vencedora", () => {
    const a = runPortfolio(input, params());
    const b = runPortfolio(input, params());
    expect(b.winner.start).toBe(a.winner.start);
    expect(b.winner.score).toBe(a.winner.score);
  });

  it("relógio constante nunca dispara o orçamento (D-02)", () => {
    expect(runPortfolio(input, params({ timeBudgetMs: 0 })).budgetExceeded).toBe(false);
  });

  it("relógio real que estoura o orçamento devolve construção COMPLETA", () => {
    let t = 0;
    const p = runPortfolio(input, params({ timeBudgetMs: 5, clock: () => (t += 10) }));
    expect(p.budgetExceeded).toBe(true);
    expect(p.candidates.length).toBeLessThan(5);
    // O que sobrou é uma construção inteira, não pela metade.
    expect(p.winner.construction.allocations.length).toBeGreaterThan(0);
  });
});

describe("T-019 — FIRST_FIT é o mesmo código nos dois papéis", () => {
  it("strategy FIRST_FIT roda uma única construção", () => {
    const p = runPortfolio(input, params({ strategy: "FIRST_FIT" }));
    expect(p.candidates).toHaveLength(1);
    expect(p.winner.start).toBe(0);
  });

  it("o baseline isolado é idêntico à construção k=0 do portfólio (AC-05)", () => {
    // Se fossem implementações separadas, AC-05 compararia duas coisas que só
    // por acaso se parecem.
    const baseline = runPortfolio(input, params({ strategy: "FIRST_FIT" }));
    const portfolio = runPortfolio(input, params({ strategy: "PORTFOLIO" }));
    expect(baseline.winner.construction.assignments).toEqual(
      portfolio.candidates[0]?.construction.assignments,
    );
    expect(baseline.winner.score).toBe(portfolio.candidates[0]?.score);
  });
});

describe("T-018 — allocate()", () => {
  const r = allocate(input, params());

  it("devolve resultado válido contra o schema (AC-03)", () => {
    expect(allocationResultSchema.safeParse(r).success).toBe(true);
  });

  it("não expõe duração nem runId: quem cronometra é a rota (D-02)", () => {
    expect(r).not.toHaveProperty("durationMs");
    expect(r).not.toHaveProperty("runId");
  });

  it("hardViolations é sempre vazio (Artigo III, INV-02)", () => {
    expect(r.hardViolations).toEqual([]);
    expect(r.metrics.hardViolations).toBe(0);
  });

  it("nenhuma equipe some (INV-03)", () => {
    const ids = new Set([
      ...r.allocations.map((a) => a.teamId),
      ...r.unallocated.map((u) => u.teamId),
    ]);
    expect(ids.size).toBe(teams.length);
    expect(r.allocations.length + r.unallocated.length).toBe(teams.length);
  });

  it("J em [0,100] e métricas em [0,1] (INV-08)", () => {
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(r.score).toBeLessThanOrEqual(100);
    for (const k of ["A", "O", "P", "S", "C", "buildingOccupancy"] as const) {
      expect(r.metrics[k]).toBeGreaterThanOrEqual(0);
      expect(r.metrics[k]).toBeLessThanOrEqual(1);
    }
  });

  it("INV-01 e INV-07: um slot, uma equipe, dentro da capacidade", () => {
    const ocupados = new Map<string, string>();
    const salaPorId = new Map(rooms.map((x) => [x.id, x]));
    for (const a of r.allocations) {
      expect(a.teamSize).toBeLessThanOrEqual(salaPorId.get(a.roomId)?.capacity ?? 0);
      for (const s of a.slots) {
        const chave = `${s.roomId}::${s.shift}`;
        expect(ocupados.has(chave)).toBe(false);
        ocupados.set(chave, a.teamId);
      }
    }
  });

  it("INV-13: recursos e acessibilidade respeitados (D-28)", () => {
    const salaPorId = new Map(rooms.map((x) => [x.id, x]));
    const teamPorId = new Map(teams.map((x) => [x.id, x]));
    for (const a of r.allocations) {
      const t = teamPorId.get(a.teamId);
      const s = salaPorId.get(a.roomId);
      if (!t || !s) continue;
      for (const q of t.requiredResources) expect(s.resources).toContain(q);
      if (t.requiresAccessibility) expect(s.accessible).toBe(true);
    }
  });

  it("carimba a versão do motor", () => {
    expect(r.engineVersion).toBe(ENGINE_VERSION);
  });

  it("MR-07 antecipado: 10 execuções idênticas produzem a mesma saída", () => {
    const base = JSON.stringify(allocate(input, params()));
    for (let i = 0; i < 9; i++) expect(JSON.stringify(allocate(input, params()))).toBe(base);
  });
});
