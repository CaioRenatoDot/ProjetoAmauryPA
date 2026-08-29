import { describe, expect, it } from "vitest";
import { allocate } from "../../src/engine/index";
import { staticFeasibility } from "../../src/engine/greedy";
import { runPortfolio } from "../../src/engine/portfolio";
import { allocationResultSchema } from "../../src/engine/schema";
import { REASON_CODES_BY_STATE, SLOTS_BY_SHIFT } from "../../src/engine/types";
import { amostra, paramsCom, TEST_PARAMS } from "./arbitrary";
import type { AllocationInput, AllocationState } from "../../src/engine/types";

function estadoVazio(input: AllocationInput): AllocationState {
  return {
    teamsById: new Map(input.teams.map((t) => [t.id, t])),
    sectorsById: new Map(input.sectors.map((s) => [s.id, s])),
    occupiedSlots: new Map(),
    floorsBySector: new Map(),
    floorByTeam: new Map(),
  };
}

// Nível 1 da estratégia de testes — T-021.
//
// 200 cenários gerados. Invariantes valem SEMPRE, em toda saída válida: aqui não
// há tolerância nem limiar. Falha em qualquer uma é bug, não degradação — essa é
// a diferença entre este arquivo e `metamorphic.test.ts`.

const CENARIOS = amostra(200, 20260101);
const resultados = CENARIOS.map((c) => ({ cenario: c, r: allocate(c.input, TEST_PARAMS) }));

describe("INV-01 — capacidade nunca excedida (AC-01)", () => {
  it("vale nos 200 cenários", () => {
    for (const { cenario, r } of resultados) {
      const salas = new Map(cenario.input.rooms.map((x) => [x.id, x]));
      for (const a of r.allocations) {
        expect(a.teamSize).toBeLessThanOrEqual(salas.get(a.roomId)?.capacity ?? -1);
      }
    }
  });
});

describe("INV-02 — nenhuma violação rígida (AC-02)", () => {
  it("hardViolations é sempre vazio", () => {
    for (const { r } of resultados) {
      expect(r.hardViolations).toEqual([]);
      expect(r.metrics.hardViolations).toBe(0);
    }
  });
});

describe("INV-03 — nenhuma equipe some (AC-04)", () => {
  it("toda equipe está em exatamente um dos dois lados", () => {
    for (const { cenario, r } of resultados) {
      const alocadas = new Set(r.allocations.map((a) => a.teamId));
      const fora = new Set(r.unallocated.map((u) => u.teamId));
      expect(alocadas.size + fora.size).toBe(cenario.input.teams.length);
      for (const t of cenario.input.teams) {
        expect(alocadas.has(t.id) !== fora.has(t.id)).toBe(true);
      }
    }
  });
});

describe("INV-04 — sala indisponível ou de outro setor (RN-05, RN-06)", () => {
  it("nunca aparece em allocations", () => {
    for (const { cenario, r } of resultados) {
      const salas = new Map(cenario.input.rooms.map((x) => [x.id, x]));
      for (const a of r.allocations) {
        const sala = salas.get(a.roomId);
        expect(sala?.available).toBe(true);
        if (sala != null && sala.reservedForSectorId !== null) {
          expect(sala.reservedForSectorId).toBe(a.sectorId);
        }
      }
    }
  });
});

describe("INV-05 — toda alocação tem justificativa (AC-03)", () => {
  it("alternativesEvaluated ≥ 1 e topAlternatives entre 0 e 3", () => {
    for (const { r } of resultados) {
      for (const a of r.allocations) {
        expect(a.explanation.alternativesEvaluated).toBeGreaterThanOrEqual(1);
        expect(a.explanation.topAlternatives.length).toBeLessThanOrEqual(3);
        expect(a.explanation.summary.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("INV-06 — exceção completa e coerente (AC-04, D-07)", () => {
  it("state e reasonCode coerentes, suggestion não vazia", () => {
    for (const { r } of resultados) {
      for (const u of r.unallocated) {
        expect(REASON_CODES_BY_STATE[u.state]).toContain(u.reasonCode);
        expect(u.suggestion.length).toBeGreaterThan(0);
        expect(u.cause.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("INV-07 — um slot, uma equipe (D-01, RN-02, RN-03)", () => {
  it("nenhum slot é dividido, e FULL_DAY toma os dois", () => {
    for (const { cenario, r } of resultados) {
      const equipes = new Map(cenario.input.teams.map((t) => [t.id, t]));
      const ocupados = new Map<string, string>();
      for (const a of r.allocations) {
        const turno = equipes.get(a.teamId)?.shift ?? "FULL_DAY";
        expect(a.slots).toHaveLength(SLOTS_BY_SHIFT[turno].length);
        for (const s of a.slots) {
          const chave = `${s.roomId}::${s.shift}`;
          expect(ocupados.has(chave)).toBe(false);
          ocupados.set(chave, a.teamId);
        }
      }
    }
  });
});

describe("INV-08 — J e métricas na faixa (RF-08)", () => {
  it("0 ≤ J ≤ 100 e cada componente em [0,1]", () => {
    for (const { r } of resultados) {
      expect(Number.isFinite(r.score)).toBe(true);
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(100);
      for (const k of ["A", "O", "P", "S", "C", "buildingOccupancy"] as const) {
        expect(r.metrics[k]).toBeGreaterThanOrEqual(0);
        expect(r.metrics[k]).toBeLessThanOrEqual(1);
      }
      expect(r.metrics.idleSeats).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("INV-09 — alocação pinada nunca muda de sala (AC-10)", () => {
  it("o par pinado sai intacto, mesmo sendo a pior escolha", () => {
    let testados = 0;
    for (const { cenario, r: semPin } of resultados.slice(0, 60)) {
      const alvo = semPin.allocations[0];
      if (alvo === undefined) continue;
      const equipe = cenario.input.teams.find((t) => t.id === alvo.teamId);
      if (equipe === undefined) continue;
      // A alternativa vem de `staticFeasibility`, não de uma reimplementação dos
      // filtros aqui: a primeira versão deste teste copiava as regras à mão,
      // esquecia ALLOWED_FLOORS e escolhia sala inviável. Duplicar a lógica do
      // motor no teste é como escrever o gabarito com a mesma caneta da prova.
      const viaveis = staticFeasibility(equipe, cenario.input, estadoVazio(cenario.input));
      // Uma sala DIFERENTE da escolhida: pinar a preferida não provaria nada.
      const outra = viaveis.candidates.find((x) => x.id !== alvo.roomId);
      if (outra === undefined) continue;
      testados++;
      const r = allocate(
        cenario.input,
        paramsCom({ pinnedAllocations: [{ teamId: alvo.teamId, roomId: outra.id }] }),
      );
      const pinada = r.allocations.find((a) => a.teamId === alvo.teamId);
      expect(pinada?.roomId).toBe(outra.id);
      expect(pinada?.explanation.decidingFactor).toBe("PINNED");
    }
    expect(testados).toBeGreaterThan(5);
  });
});

describe("INV-10 — summary coerente com decidingFactor (AC-11)", () => {
  it("frase não vazia e restrição sacrificada citada quando existe", () => {
    for (const { r } of resultados) {
      for (const a of r.allocations) {
        expect(a.explanation.summary.trim().length).toBeGreaterThan(0);
        const sacrificadas = a.explanation.checks.filter((c) => c.status === "NOT_MET");
        if (sacrificadas.length > 0) {
          expect(a.explanation.summary).toContain("Em troca, abriu mão de");
          for (const c of sacrificadas) expect(a.explanation.summary).toContain(c.constraint);
        }
      }
    }
  });
});

describe("INV-11 — dominância sobre o first-fit (AC-05, D-22)", () => {
  it("o vencedor nunca aloca menos que a construção k=0 do mesmo portfólio", () => {
    for (const cenario of CENARIOS.slice(0, 80)) {
      const p = runPortfolio(cenario.input, TEST_PARAMS);
      const firstFit = p.candidates[0];
      expect(p.winner.teamsAllocated).toBeGreaterThanOrEqual(firstFit?.teamsAllocated ?? 0);
      expect(p.winner.score).toBeGreaterThanOrEqual((firstFit?.score ?? 0) - 1e-9);
    }
  });
});

describe("INV-12 — NOT_MET coerente com softViolations (D-27)", () => {
  it("nenhum NOT_MET em HARD, e todo NOT_MET está contado", () => {
    for (const { cenario, r } of resultados) {
      const soft = new Set(
        cenario.input.constraints
          .filter((c) => c.active && c.severity === "SOFT")
          .map((c) => c.kind),
      );
      const naoAtendidas = new Set<string>();
      for (const a of r.allocations) {
        for (const c of a.explanation.checks) {
          if (c.status !== "NOT_MET") continue;
          expect(c.severity).toBe("SOFT");
          expect(soft.has(c.constraint)).toBe(true);
          naoAtendidas.add(c.constraint);
        }
      }
      // Consistência de CONJUNTO, não de contagem: um par de proximidade não
      // atendido aparece nas duas justificativas e seria contado duas vezes.
      if (naoAtendidas.size > 0) expect(r.metrics.softViolations).toBeGreaterThan(0);
    }
  });
});

describe("INV-13 — recursos e acessibilidade respeitados (D-28)", () => {
  it("derivado dos CAMPOS da equipe, não das linhas de Constraint", () => {
    for (const { cenario, r } of resultados) {
      const salas = new Map(cenario.input.rooms.map((x) => [x.id, x]));
      const equipes = new Map(cenario.input.teams.map((t) => [t.id, t]));
      for (const a of r.allocations) {
        const t = equipes.get(a.teamId);
        const s = salas.get(a.roomId);
        if (t === undefined || s === undefined) continue;
        for (const q of t.requiredResources) expect(s.resources).toContain(q);
        if (t.requiresAccessibility) expect(s.accessible).toBe(true);
      }
    }
  });
});

describe("saída sempre válida contra o schema", () => {
  it("os 200 resultados passam na validação", () => {
    for (const { r } of resultados) expect(allocationResultSchema.safeParse(r).success).toBe(true);
  });
});
