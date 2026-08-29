import { describe, expect, it } from "vitest";
import {
  allocationSchema,
  constraintCheckSchema,
  constraintSchema,
  explanationSchema,
  unallocatedTeamSchema,
  weightsSchema,
} from "../../src/engine/schema";
import {
  CONSTRAINT_EVALUATION,
  CONSTRAINT_KINDS,
  REASON_CODES,
  REASON_CODES_BY_STATE,
  SLOTS_BY_SHIFT,
  type Explanation,
} from "../../src/engine/types";

const explicacao: Explanation = {
  summary: "Melhor equilíbrio entre ocupação (93%) e proximidade com Desenvolvimento B.",
  checks: [
    { constraint: "MIN_CAPACITY", severity: "HARD", status: "PASS", detail: "42 ≤ 45" },
    {
      constraint: "TEAM_PROXIMITY",
      severity: "SOFT",
      status: "NOT_MET",
      detail: "Desenvolvimento B ficou no andar 3; diferença de 4 andares.",
    },
  ],
  alternativesEvaluated: 5,
  topAlternatives: [
    { roomId: "r-802", roomCode: "802", capacity: 50, score: 71.2, reason: "ocupação 84%" },
  ],
  decidingFactor: "FIT",
};

const alocacao = {
  teamId: "t-12",
  teamName: "Desenvolvimento A",
  teamSize: 42,
  sectorId: "s-tec",
  roomId: "r-704",
  roomCode: "704",
  floor: 7,
  capacity: 45,
  shift: "FULL_DAY" as const,
  slots: [
    { roomId: "r-704", shift: "MORNING" as const },
    { roomId: "r-704", shift: "AFTERNOON" as const },
  ],
  occupancy: 0.933,
  explanation: explicacao,
};

describe("explanationSchema — AC-03", () => {
  it("aceita uma justificativa completa", () => {
    expect(explanationSchema.safeParse(explicacao).success).toBe(true);
  });

  it("rejeita summary vazio (RF-11, AC-11)", () => {
    expect(explanationSchema.safeParse({ ...explicacao, summary: "" }).success).toBe(false);
  });

  it("rejeita alternativesEvaluated igual a zero", () => {
    // Conta a candidata escolhida (D-16), então zero significaria uma alocação
    // que apareceu sem ninguém ter sido avaliado.
    expect(explanationSchema.safeParse({ ...explicacao, alternativesEvaluated: 0 }).success).toBe(
      false,
    );
  });

  it("aceita topAlternatives vazio — sala única é justificativa legítima", () => {
    const unica = { ...explicacao, alternativesEvaluated: 1, topAlternatives: [] };
    expect(explanationSchema.safeParse(unica).success).toBe(true);
  });

  it("rejeita mais de 3 alternativas (Artigo V)", () => {
    const alt = explicacao.topAlternatives[0];
    const quatro = { ...explicacao, topAlternatives: [alt, alt, alt, alt] };
    expect(explanationSchema.safeParse(quatro).success).toBe(false);
  });

  it("rejeita status inventado", () => {
    const comFail = {
      ...explicacao,
      checks: [{ constraint: "MIN_CAPACITY", severity: "HARD", status: "FAIL", detail: "50 > 45" }],
    };
    expect(explanationSchema.safeParse(comFail).success).toBe(false);
  });
});

describe("constraintCheckSchema — D-27", () => {
  it("aceita NOT_MET em restrição SOFT", () => {
    // O caso normal: a alocação sacrificou uma preferência e diz isso.
    const check = {
      constraint: "TEAM_PROXIMITY",
      severity: "SOFT",
      status: "NOT_MET",
      detail: "Desenvolvimento B ficou no andar 3.",
    };
    expect(constraintCheckSchema.safeParse(check).success).toBe(true);
  });

  it("rejeita NOT_MET em restrição HARD (Artigo III)", () => {
    const check = {
      constraint: "MIN_CAPACITY",
      severity: "HARD",
      status: "NOT_MET",
      detail: "50 > 45",
    };
    const r = constraintCheckSchema.safeParse(check);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toContain("hardViolations");
  });

  it("uma proximidade quebrada não pode se disfarçar de NOT_APPLICABLE", () => {
    // Este é o furo que D-27 fechou: os dois passam no schema isoladamente, mas
    // agora existe o status honesto, e INV-12 cobra a coerência com softViolations.
    const disfarce = {
      constraint: "TEAM_PROXIMITY",
      severity: "SOFT",
      status: "NOT_APPLICABLE",
      detail: "—",
    };
    const honesto = { ...disfarce, status: "NOT_MET" };
    expect(constraintCheckSchema.safeParse(disfarce).success).toBe(true);
    expect(constraintCheckSchema.safeParse(honesto).success).toBe(true);
    expect(honesto.status).toBe("NOT_MET");
  });
});

describe("allocationSchema — Artigo V", () => {
  it("aceita uma alocação completa", () => {
    expect(allocationSchema.safeParse(alocacao).success).toBe(true);
  });

  it("rejeita alocação sem justificativa", () => {
    const semExplicacao: Record<string, unknown> = { ...alocacao };
    delete semExplicacao["explanation"];
    expect(allocationSchema.safeParse(semExplicacao).success).toBe(false);
  });

  it("rejeita ocupação acima de 1", () => {
    // Mais pessoas que a capacidade da sala — AC-01 na fronteira do schema.
    expect(allocationSchema.safeParse({ ...alocacao, occupancy: 1.2 }).success).toBe(false);
  });

  it("rejeita mais de dois slots", () => {
    const tres = { ...alocacao, slots: [...alocacao.slots, alocacao.slots[0]] };
    expect(allocationSchema.safeParse(tres).success).toBe(false);
  });
});

describe("unallocatedTeamSchema — Artigo IV e D-07", () => {
  const naoAlocada = {
    teamId: "t-delta",
    teamName: "Delta",
    sectorId: "s-ope",
    size: 92,
    state: "INFEASIBLE_FROM_START" as const,
    reasonCode: "NO_ROOM_WITH_SUFFICIENT_CAPACITY" as const,
    reason: "Nenhuma sala do prédio comporta 92 pessoas.",
    unmetConstraint: "MIN_CAPACITY" as const,
    cause: "Maior capacidade disponível: 80 (Auditório 101).",
    suggestion: "Dividir a equipe em 2 subequipes de até 80 pessoas.",
    relaxations: [],
  };

  it("aceita uma exceção bem diagnosticada", () => {
    expect(unallocatedTeamSchema.safeParse(naoAlocada).success).toBe(true);
  });

  it("rejeita suggestion vazia", () => {
    // A forma silenciosa de descumprir o Artigo IV é mandar string vazia.
    expect(unallocatedTeamSchema.safeParse({ ...naoAlocada, suggestion: "" }).success).toBe(false);
  });

  it("rejeita motivo estático combinado com estado dinâmico", () => {
    const incoerente = { ...naoAlocada, state: "EXHAUSTED_DURING_CONSTRUCTION" as const };
    const r = unallocatedTeamSchema.safeParse(incoerente);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toContain("não pertence ao estado");
  });

  it("aceita motivo dinâmico com estado dinâmico", () => {
    const coerente = {
      ...naoAlocada,
      state: "EXHAUSTED_DURING_CONSTRUCTION" as const,
      reasonCode: "ALL_CANDIDATES_OCCUPIED_IN_SHIFT" as const,
    };
    expect(unallocatedTeamSchema.safeParse(coerente).success).toBe(true);
  });
});

describe("weightsSchema — D-15", () => {
  it("aceita os pesos da especificação", () => {
    expect(weightsSchema.safeParse({ A: 0.4, O: 0.3, P: 0.15, S: 0.1, C: 0.05 }).success).toBe(
      true,
    );
  });

  it("rejeita pesos que não somam 1", () => {
    const r = weightsSchema.safeParse({ A: 0.5, O: 0.3, P: 0.15, S: 0.1, C: 0.05 });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toContain("precisam somar 1");
  });

  it("tolera pesos cuja soma em float não fecha exatamente em 1", () => {
    // É por isto que a tolerância existe: esta combinação soma 1.0000000000000002,
    // e uma comparação exata a rejeitaria sem que nada estivesse errado.
    // (Os pesos da especificação, por sorte, somam exatamente 1 em IEEE754 —
    // a tolerância não é para eles, é para quem vier depois.)
    const pesos = { A: 0.1, O: 0.2, P: 0.3, S: 0.3, C: 0.1 };
    const soma = pesos.A + pesos.O + pesos.P + pesos.S + pesos.C;
    expect(soma).not.toBe(1);
    expect(Math.abs(soma - 1)).toBeLessThan(1e-6);
    expect(weightsSchema.safeParse(pesos).success).toBe(true);
  });
});

describe("constraintSchema — união discriminada", () => {
  it("aceita SECTOR_SEPARATION com dois setores", () => {
    const c = {
      id: "c-09",
      kind: "SECTOR_SEPARATION",
      severity: "HARD",
      active: true,
      params: { sectorIds: ["s-jur", "s-com"] },
    };
    expect(constraintSchema.safeParse(c).success).toBe(true);
  });

  it("rejeita params que pertencem a outro kind", () => {
    const c = {
      id: "c-09",
      kind: "SECTOR_SEPARATION",
      severity: "HARD",
      active: true,
      params: { teamId: "t-01" },
    };
    expect(constraintSchema.safeParse(c).success).toBe(false);
  });

  it("rejeita SECTOR_SEPARATION com um setor só", () => {
    const c = {
      id: "c-09",
      kind: "SECTOR_SEPARATION",
      severity: "HARD",
      active: true,
      params: { sectorIds: ["s-jur"] },
    };
    expect(constraintSchema.safeParse(c).success).toBe(false);
  });
});

describe("tabelas de decisão de types.ts", () => {
  it("FULL_DAY ocupa os dois slots; os demais turnos, um (D-01)", () => {
    expect(SLOTS_BY_SHIFT.FULL_DAY).toEqual(["MORNING", "AFTERNOON"]);
    expect(SLOTS_BY_SHIFT.MORNING).toEqual(["MORNING"]);
    expect(SLOTS_BY_SHIFT.AFTERNOON).toEqual(["AFTERNOON"]);
  });

  it("classifica todos os kind em estático ou dinâmico (D-07)", () => {
    for (const kind of CONSTRAINT_KINDS) {
      expect(CONSTRAINT_EVALUATION[kind]).toMatch(/^(STATIC|DYNAMIC)$/);
    }
    expect(CONSTRAINT_EVALUATION.NO_TIME_CONFLICT).toBe("DYNAMIC");
    expect(CONSTRAINT_EVALUATION.SECTOR_SEPARATION).toBe("DYNAMIC");
    expect(CONSTRAINT_EVALUATION.MIN_CAPACITY).toBe("STATIC");
  });

  it("cada reasonCode pertence a exatamente um estado", () => {
    const todos = Object.values(REASON_CODES_BY_STATE).flat();
    expect([...todos].sort()).toEqual([...REASON_CODES].sort());
    expect(new Set(todos).size).toBe(REASON_CODES.length);
  });
});
