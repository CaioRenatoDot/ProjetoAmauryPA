import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as optimize } from "../../src/app/api/optimize/route";
import { POST as baseline } from "../../src/app/api/optimize/baseline/route";
import { POST as decision } from "../../src/app/api/runs/[id]/decision/route";
import { POST as overrides } from "../../src/app/api/runs/[id]/overrides/route";
import { POST as validate } from "../../src/app/api/allocations/validate/route";
import { GET as comparison } from "../../src/app/api/comparison/route";
import { GET as metrics } from "../../src/app/api/metrics/route";
import { GET as runDetail } from "../../src/app/api/runs/[id]/route";
import { carregarEntrada } from "../../src/lib/execucao";
import { inputHash } from "../../src/lib/mappers";
import { prisma } from "../../src/lib/prisma";

// T-038 — integração sobre os dados REAIS do seed.
//
// As rotas são chamadas como funções, sem subir servidor: um route handler do
// App Router é `(Request) => Response`, e testá-lo direto elimina a porta, o
// tempo de boot e a flakiness que vêm junto.

afterAll(async () => void (await prisma.$disconnect()));

const CG = { "X-User-Id": "u-cg", "X-User-Role": "CG" };

function post(url: string, corpo: unknown, headers: Record<string, string> = CG): Request {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(corpo),
  });
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

interface RespostaOtimizacao {
  runId: string;
  durationMs: number;
  inputHash: string;
  score: number;
  winningStart: number;
  allocations: { teamId: string; roomId: string; roomCode: string }[];
  unallocated: { teamId: string; reasonCode: string }[];
  metrics: { A: number; O: number; buildingOccupancy: number; idleSeats: number };
  hardViolations: unknown[];
  budgetExceeded: boolean;
  engineVersion: string;
}

let run: RespostaOtimizacao;

beforeAll(async () => {
  const r = await optimize(post("http://x/api/optimize", { seed: 42, K: 5 }));
  expect(r.status).toBe(200);
  run = (await r.json()) as RespostaOtimizacao;
});

describe("POST /api/optimize — AC-08", () => {
  it("cria exatamente um OptimizationRun com versão, hash e pesos", async () => {
    const persistido = await prisma.optimizationRun.findUnique({ where: { id: run.runId } });
    expect(persistido).not.toBeNull();
    expect(persistido?.engineVersion).toBe(run.engineVersion);
    expect(persistido?.inputHash).toBe(run.inputHash);
    expect(persistido?.strategy).toBe("PORTFOLIO");
    expect(persistido?.isBaseline).toBe(false);
    const params = JSON.parse(persistido?.params ?? "{}") as { weights?: Record<string, number> };
    expect(params.weights).toEqual({ A: 0.4, O: 0.3, P: 0.15, S: 0.1, C: 0.05 });
  });

  it("a ROTA mede a duração; o motor não a devolve (D-02)", async () => {
    expect(run.durationMs).toBeGreaterThanOrEqual(0);
    const persistido = await prisma.optimizationRun.findUnique({ where: { id: run.runId } });
    expect(persistido?.durationMs).toBe(run.durationMs);
  });

  it("o motor continua sem ler relógio: budgetExceeded falso e resultado reprodutível", async () => {
    // O motor recebe `clock` injetado e só o consulta na válvula de segurança.
    // Duas chamadas sobre os mesmos dados produzem a mesma alocação — o que
    // varia entre elas é só a duração medida FORA.
    expect(run.budgetExceeded).toBe(false);
    const outra = (await (
      await optimize(post("http://x/api/optimize", { seed: 42, K: 5 }))
    ).json()) as RespostaOtimizacao;
    expect(outra.score).toBe(run.score);
    expect(outra.allocations.map((a) => `${a.teamId}:${a.roomId}`)).toEqual(
      run.allocations.map((a) => `${a.teamId}:${a.roomId}`),
    );
    expect(outra.runId).not.toBe(run.runId);
  });

  it("o inputHash é estável entre duas chamadas sobre os mesmos dados", async () => {
    const a = inputHash(await carregarEntrada());
    const b = inputHash(await carregarEntrada());
    expect(b).toBe(a);
    expect(run.inputHash).toBe(a);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("o inputHash MUDA quando o dado muda, e volta quando ele volta", async () => {
    // Um hash que não reage ao dado não serve para provar que dois runs
    // partiram da mesma realidade (RF-24).
    const antes = inputHash(await carregarEntrada());
    const equipe = await prisma.team.findUniqueOrThrow({ where: { id: "t-dev-a" } });
    await prisma.team.update({ where: { id: "t-dev-a" }, data: { size: equipe.size + 4 } });
    expect(inputHash(await carregarEntrada())).not.toBe(antes);
    await prisma.team.update({ where: { id: "t-dev-a" }, data: { size: equipe.size } });
    expect(inputHash(await carregarEntrada())).toBe(antes);
  });

  it("nenhuma violação rígida na saída (Artigo III)", () => {
    expect(run.hardViolations).toEqual([]);
  });
});

describe("POST /api/runs/[id]/decision — AC-08", () => {
  it("a primeira decisão é registrada e move CurrentAllocation", async () => {
    const r = await decision(post("http://x", { decision: "ACCEPTED" }), ctx(run.runId));
    expect(r.status).toBe(201);
    const atual = await prisma.currentAllocation.findUnique({ where: { id: "current" } });
    expect(atual?.runId).toBe(run.runId);
  });

  it("a segunda decisão no mesmo run retorna 409", async () => {
    const r = await decision(post("http://x", { decision: "REJECTED" }), ctx(run.runId));
    expect(r.status).toBe(409);
    const corpo = (await r.json()) as { error: { code: string } };
    expect(corpo.error.code).toBe("DECISAO_JA_REGISTRADA");
  });

  it("decisão em run inexistente retorna 404", async () => {
    const r = await decision(post("http://x", { decision: "ACCEPTED" }), ctx("nao-existe"));
    expect(r.status).toBe(404);
  });
});

describe("POST /api/runs/[id]/overrides — AC-09, Artigo VI", () => {
  it("grava origem, destino, autor e justificativa", async () => {
    const alvo = run.allocations[0];
    if (alvo === undefined) throw new Error("cenário sem alocações");
    const destino = run.allocations[1];
    if (destino === undefined) throw new Error("cenário com uma alocação só");

    const r = await overrides(
      post("http://x", {
        teamId: alvo.teamId,
        toRoomId: destino.roomId,
        justification: "Pedido do diretor para aproximar do jurídico.",
      }),
      ctx(run.runId),
    );
    expect(r.status).toBe(201);
    const corpo = (await r.json()) as {
      override: { fromRoomId: string; toRoomId: string; userId: string; justification: string };
    };
    expect(corpo.override.fromRoomId).toBe(alvo.roomId);
    expect(corpo.override.toRoomId).toBe(destino.roomId);
    expect(corpo.override.userId).toBe("u-cg");
    expect(corpo.override.justification).toContain("diretor");
  });

  it("sobrescrita sem justificativa retorna 400", async () => {
    const alvo = run.allocations[0];
    const r = await overrides(
      post("http://x", { teamId: alvo?.teamId, toRoomId: alvo?.roomId, justification: "" }),
      ctx(run.runId),
    );
    expect(r.status).toBe(400);
  });

  it("VIOLANDO restrição rígida: marca, avisa e CONCLUI (Artigo VI)", async () => {
    // O caso central. Bloquear aqui trocaria a decisão humana pela da máquina —
    // o sistema recomenda, o Coordenador Geral decide.
    const alvo = run.allocations.find((a) => a.teamId === "t-dev-a") ?? run.allocations[0];
    if (alvo === undefined) throw new Error("cenário sem alocações");
    const equipe = await prisma.team.findUniqueOrThrow({ where: { id: alvo.teamId } });
    // Uma sala menor que a equipe: viola MIN_CAPACITY, que é HARD.
    const pequena = await prisma.room.findFirstOrThrow({
      where: { capacity: { lt: equipe.size }, available: true },
      orderBy: { capacity: "asc" },
    });

    const r = await overrides(
      post("http://x", {
        teamId: alvo.teamId,
        toRoomId: pequena.id,
        justification: "Decisão do CG: sala menor aceita por conveniência logística.",
      }),
      ctx(run.runId),
    );

    // Concluiu: 201, não 4xx.
    expect(r.status).toBe(201);
    const corpo = (await r.json()) as {
      override: { overridesHardConstraint: boolean; id: string };
      warning: string | null;
      hardViolations: { constraint: string }[];
    };
    expect(corpo.override.overridesHardConstraint).toBe(true);
    expect(corpo.warning).toContain("viola restrição rígida");
    expect(corpo.hardViolations.map((v) => v.constraint)).toContain("MIN_CAPACITY");

    const persistido = await prisma.override.findUniqueOrThrow({
      where: { id: corpo.override.id },
    });
    expect(persistido.overridesHardConstraint).toBe(true);
  });
});

describe("POST /api/allocations/validate — RF-15", () => {
  it("revalida sem persistir nada", async () => {
    const antes = await Promise.all([
      prisma.optimizationRun.count(),
      prisma.override.count(),
      prisma.runDecision.count(),
    ]);
    const alvo = run.allocations[0];
    const r = await validate(
      post("http://x", { teamId: alvo?.teamId, roomId: alvo?.roomId, runId: run.runId }),
    );
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as { checks: unknown[]; violaRestricaoRigida: boolean };
    expect(corpo.checks.length).toBeGreaterThan(0);
    const depois = await Promise.all([
      prisma.optimizationRun.count(),
      prisma.override.count(),
      prisma.runDecision.count(),
    ]);
    expect(depois).toEqual(antes);
  });
});

describe("GET /api/comparison — AC-12", () => {
  it("devolve o mesmo conjunto de métricas para os dois runs", async () => {
    const b = (await (await baseline(post("http://x", {}))).json()) as RespostaOtimizacao;
    const r = await comparison(
      new Request(`http://x/api/comparison?baselineRunId=${b.runId}&optimizedRunId=${run.runId}`),
    );
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as {
      metricas: { campo: string; baseline: number; otimizado: number }[];
      mesmaVersaoDoMotor: boolean;
    };
    expect(corpo.mesmaVersaoDoMotor).toBe(true);
    for (const m of corpo.metricas) {
      expect(typeof m.baseline).toBe("number");
      expect(typeof m.otimizado).toBe("number");
    }
    expect(corpo.metricas.map((m) => m.campo)).toContain("score");
  });
});

describe("GET /api/metrics — AC-13", () => {
  it("exclui runs de baseline dos agregados", async () => {
    const antes = (await (await metrics()).json()) as { execucoes: number };
    await baseline(post("http://x", {}));
    const depois = (await (await metrics()).json()) as { execucoes: number };
    expect(depois.execucoes).toBe(antes.execucoes);
  });

  it("reflete as execuções do portfólio e as intervenções manuais", async () => {
    const m = (await (await metrics()).json()) as {
      execucoes: number;
      intervencoesManuais: number;
      violacoesRigidas: number;
      serie: unknown[];
    };
    expect(m.execucoes).toBeGreaterThan(0);
    expect(m.intervencoesManuais).toBeGreaterThan(0);
    expect(m.violacoesRigidas).toBe(0);
    expect(m.serie.length).toBeLessThanOrEqual(20);
  });
});

describe("GET /api/runs/[id] — RF-23, RF-24", () => {
  it("traz parâmetros, hash, decisão e sobrescritas", async () => {
    const r = await runDetail(new Request("http://x"), ctx(run.runId));
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as {
      run: { inputHash: string; overrides: unknown[]; decisions: unknown[] };
    };
    expect(corpo.run.inputHash).toBe(run.inputHash);
    expect(corpo.run.overrides.length).toBeGreaterThan(0);
    expect(corpo.run.decisions).toHaveLength(1);
  });
});
