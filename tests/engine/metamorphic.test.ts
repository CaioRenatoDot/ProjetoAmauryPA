import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { allocate } from "../../src/engine/index";
import type { AllocationInput, Constraint, Room, Team } from "../../src/engine/types";
import { corpusFixo, paramsCom, TAMANHO_CORPUS, TEST_PARAMS } from "./arbitrary";

// Nível 2 — T-022.
//
// MR-01, MR-02, MR-04, MR-05 e a segunda cláusula de MR-06 são assertivas
// ESTATÍSTICAS sobre o corpus fixo (D-04): a monotonicidade não é propriedade de
// uma heurística gulosa, e escrevê-las como desigualdade estrita seria escrever
// um teste que falha por construção. MR-03 e MR-07 permanecem estritas — são
// propriedades do motor, não da heurística, e falha nelas é bug.

const LIMIAR = 0.9;
const EPSILON_EQUIPES = 1;
const EPSILON_J = 1.0;

const corpus = corpusFixo();

interface Conformidade {
  readonly conformes: number;
  readonly total: number;
  readonly taxa: number;
  readonly desvios: readonly number[];
}

/**
 * Avalia uma relação sobre o corpus e imprime a taxa de conformidade.
 *
 * A impressão não é ruído de log: a taxa é o indicador de degradação publicado
 * no CI e no README (D-04). Uma relação que cai de 100% para 91% ainda passa no
 * build, e é justamente essa queda que precisa ficar visível antes de virar 89%.
 */
function conformidade(
  nome: string,
  resultados: readonly { ok: boolean; desvio: number }[],
): Conformidade {
  const conformes = resultados.filter((x) => x.ok).length;
  const taxa = conformes / resultados.length;
  const desvios = resultados.filter((x) => !x.ok).map((x) => x.desvio);
  const pior = desvios.length > 0 ? Math.max(...desvios) : 0;
  console.log(
    `[conformidade] ${nome}: ${(taxa * 100).toFixed(1)}% ` +
      `(${conformes}/${resultados.length}) · pior desvio ${pior}`,
  );
  return { conformes, total: resultados.length, taxa, desvios };
}

function esperaEstatistica(c: Conformidade, epsilon: number): void {
  expect(c.taxa).toBeGreaterThanOrEqual(LIMIAR);
  for (const d of c.desvios) expect(d).toBeLessThanOrEqual(epsilon);
}

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

describe("corpus fixo (D-04)", () => {
  it("tem 30 cenários e é idêntico a cada execução", () => {
    expect(corpus).toHaveLength(TAMANHO_CORPUS);
    expect(hash(corpusFixo())).toBe(hash(corpus));
  });
});

describe("MR-01 — acrescentar sala não reduz alocação", () => {
  it("vale em ≥ 90% do corpus, desvio ≤ 1 equipe", () => {
    const r = corpus.map(({ input }) => {
      const antes = allocate(input, TEST_PARAMS);
      const nova: Room = {
        id: "r-extra",
        code: "999",
        floor: 5,
        capacity: 40,
        type: "MEETING",
        resources: [],
        accessible: true,
        available: true,
        reservedForSectorId: null,
      };
      const depois = allocate({ ...input, rooms: [...input.rooms, nova] }, TEST_PARAMS);
      const delta = depois.allocations.length - antes.allocations.length;
      return { ok: delta >= 0, desvio: Math.abs(Math.min(delta, 0)) };
    });
    esperaEstatistica(conformidade("MR-01 adição de sala", r), EPSILON_EQUIPES);
  });
});

describe("MR-02 — relaxar restrição não piora (D-05)", () => {
  it("teamsAllocated e O em ≥ 90% do corpus", () => {
    // A comparação de J saiu desta relação: desativar uma SOFT muda o
    // denominador de S e de P, e J(T(S)) passaria a ser valor de outra função.
    const comRestricao = corpus.filter(({ input }) =>
      input.constraints.some(
        (c) => c.active && c.severity === "HARD" && c.kind !== "ROOM_RESERVED",
      ),
    );
    const r = comRestricao.map(({ input }) => {
      const antes = allocate(input, TEST_PARAMS);
      const alvo = input.constraints.find(
        (c) => c.active && c.severity === "HARD" && c.kind !== "ROOM_RESERVED",
      );
      const relaxado: AllocationInput = {
        ...input,
        constraints: input.constraints.map((c) =>
          c.id === alvo?.id ? ({ ...c, active: false } as Constraint) : c,
        ),
      };
      const depois = allocate(relaxado, TEST_PARAMS);
      const delta = depois.allocations.length - antes.allocations.length;
      return { ok: delta >= 0, desvio: Math.abs(Math.min(delta, 0)) };
    });
    esperaEstatistica(conformidade("MR-02 relaxamento", r), EPSILON_EQUIPES);
  });
});

describe("MR-03 — invariância a rótulos e permutação (ESTRITA)", () => {
  // A relação que mais importa agora: a ordenação mudou duas vezes (agrupamento
  // de proximidade e D-28). É esta que detecta dependência da ordem de entrada.
  it("renomear equipes e salas não muda J nem as atribuições", () => {
    for (const { input } of corpus) {
      const antes = allocate(input, TEST_PARAMS);
      const renomeado: AllocationInput = {
        ...input,
        rooms: input.rooms.map((r) => ({ ...r, code: `X${r.code}` })),
        teams: input.teams.map((t) => ({ ...t, name: `${t.name} — renomeada` })),
      };
      const depois = allocate(renomeado, TEST_PARAMS);
      expect(depois.score).toBe(antes.score);
      expect(depois.allocations.map((a) => `${a.teamId}:${a.roomId}`)).toEqual(
        antes.allocations.map((a) => `${a.teamId}:${a.roomId}`),
      );
    }
  });

  it("embaralhar a ordem dos arrays de entrada não muda J nem as atribuições", () => {
    for (const { input } of corpus) {
      const antes = allocate(input, TEST_PARAMS);
      const embaralhado: AllocationInput = {
        ...input,
        rooms: [...input.rooms].reverse(),
        teams: [...input.teams].reverse(),
        constraints: [...input.constraints].reverse(),
      };
      const depois = allocate(embaralhado, TEST_PARAMS);
      // Estrita: allocate() normaliza a entrada por id antes de decidir, então a
      // saída é função do CONJUNTO e não da sequência. Esta asserção falhou na
      // primeira execução e revelou que o first-fit vazava a ordem do array para
      // o resultado final.
      expect(depois.score).toBe(antes.score);
      expect(depois.allocations.map((a) => `${a.teamId}:${a.roomId}`).sort()).toEqual(
        antes.allocations.map((a) => `${a.teamId}:${a.roomId}`).sort(),
      );
    }
  });

  it("a ordenação padrão é imune a permutação, isolada do first-fit", () => {
    for (const { input } of corpus) {
      const p = paramsCom({ K: 2 });
      const antes = allocate(input, p);
      const embaralhado: AllocationInput = {
        ...input,
        rooms: [...input.rooms].reverse(),
        teams: [...input.teams].reverse(),
      };
      const depois = allocate(embaralhado, p);
      const chave = (r: typeof antes) =>
        [...r.allocations.map((a) => `${a.teamId}:${a.roomId}`)].sort().join("|");
      // Ou a vencedora é o first-fit (ordem-dependente por desenho), ou as
      // atribuições precisam ser idênticas.
      if (antes.winningStart !== 0 && depois.winningStart !== 0) {
        expect(chave(depois)).toBe(chave(antes));
      }
    }
  });
});

describe("MR-04 — escalar capacidades não reduz alocação", () => {
  it("vale em ≥ 90% do corpus, desvio ≤ 1 equipe", () => {
    const r = corpus.map(({ input }) => {
      const antes = allocate(input, TEST_PARAMS);
      const escalado: AllocationInput = {
        ...input,
        rooms: input.rooms.map((x) => ({ ...x, capacity: Math.floor(x.capacity * 1.5) })),
      };
      const depois = allocate(escalado, TEST_PARAMS);
      const delta = depois.allocations.length - antes.allocations.length;
      return { ok: delta >= 0, desvio: Math.abs(Math.min(delta, 0)) };
    });
    esperaEstatistica(conformidade("MR-04 escala de capacidade", r), EPSILON_EQUIPES);
  });
});

describe("MR-05 — remover equipe não prejudica as demais", () => {
  it("vale em ≥ 90% do corpus, desvio ≤ 1 equipe", () => {
    const r = corpus
      .map(({ input }) => {
        const antes = allocate(input, TEST_PARAMS);
        const removida = antes.allocations[0]?.teamId;
        if (removida === undefined) return null;
        const menor: AllocationInput = {
          ...input,
          teams: input.teams.filter((t) => t.id !== removida),
          constraints: input.constraints.filter(
            (c) => c.kind !== "TEAM_PROXIMITY" || !c.params.teamIds.includes(removida),
          ),
        };
        const depois = allocate(menor, TEST_PARAMS);
        const delta = depois.allocations.length - (antes.allocations.length - 1);
        return { ok: delta >= 0, desvio: Math.abs(Math.min(delta, 0)) };
      })
      .filter((x): x is { ok: boolean; desvio: number } => x !== null);
    esperaEstatistica(conformidade("MR-05 remoção de equipe", r), EPSILON_EQUIPES);
  });
});

describe("MR-06 — equipe impossível é sempre reportada", () => {
  it("ESTRITA: aparece em unallocated com o motivo de capacidade", () => {
    for (const { input } of corpus) {
      const maior = Math.max(...input.rooms.map((r) => r.capacity));
      const impossivel: Team = {
        id: "t-impossivel",
        sectorId: "s-1",
        name: "Delta",
        size: maior + 50,
        shift: "FULL_DAY",
        requiredResources: [],
        requiresAccessibility: false,
        preferredFloor: null,
        priority: 3,
      };
      const r = allocate({ ...input, teams: [...input.teams, impossivel] }, TEST_PARAMS);
      const u = r.unallocated.find((x) => x.teamId === "t-impossivel");
      expect(u?.reasonCode).toBe("NO_ROOM_WITH_SUFFICIENT_CAPACITY");
      expect(u?.state).toBe("INFEASIBLE_FROM_START");
    }
  });

  it("estatística: as demais equipes não são prejudicadas", () => {
    const r = corpus.map(({ input }) => {
      const antes = allocate(input, TEST_PARAMS);
      const maior = Math.max(...input.rooms.map((x) => x.capacity));
      const impossivel: Team = {
        id: "t-impossivel",
        sectorId: "s-1",
        name: "Delta",
        size: maior + 50,
        shift: "FULL_DAY",
        requiredResources: [],
        requiresAccessibility: false,
        preferredFloor: null,
        priority: 3,
      };
      const depois = allocate({ ...input, teams: [...input.teams, impossivel] }, TEST_PARAMS);
      const delta = depois.allocations.length - antes.allocations.length;
      return { ok: delta >= 0, desvio: Math.abs(Math.min(delta, 0)) };
    });
    esperaEstatistica(conformidade("MR-06 equipe impossível", r), EPSILON_EQUIPES);
  });
});

describe("MR-07 — determinismo sob repetição (ESTRITA, AC-07)", () => {
  it("10 execuções produzem hash idêntico e budgetExceeded falso", () => {
    for (const { input } of corpus.slice(0, 10)) {
      const base = hash(allocate(input, TEST_PARAMS));
      for (let i = 0; i < 9; i++) {
        const r = allocate(input, TEST_PARAMS);
        expect(hash(r)).toBe(base);
        expect(r.budgetExceeded).toBe(false);
      }
    }
  });

  it("J é estável dentro da tolerância de ε entre execuções idênticas", () => {
    for (const { input } of corpus) {
      const a = allocate(input, TEST_PARAMS);
      const b = allocate(input, TEST_PARAMS);
      expect(Math.abs(a.score - b.score)).toBeLessThanOrEqual(EPSILON_J);
      expect(a.score).toBe(b.score);
    }
  });
});
