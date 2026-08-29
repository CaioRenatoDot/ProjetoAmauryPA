import { allocate } from "@/engine/index";
import { WEIGHTS } from "@/engine/weights";
import type { AllocationInput, AllocationResult, EngineParams, Strategy } from "@/engine/types";
import { inputHash, toAllocationInput } from "@/lib/mappers";
import { prisma } from "@/lib/prisma";

// Execução do motor pela camada de aplicação — T-032/T-033.
//
// Aqui vive tudo o que o motor NÃO pode fazer (Artigo I e D-02): ler relógio,
// medir duração, falar com o banco. O motor continua recebendo `params.clock`
// injetado e devolvendo um resultado sem `durationMs` nem `runId`.

export interface PedidoOtimizacao {
  readonly seed?: number;
  readonly K?: number;
  readonly maxIterations?: number;
  readonly timeBudgetMs?: number;
  readonly pinnedAllocations?: readonly { teamId: string; roomId: string }[];
  readonly userId: string;
  readonly userRole: string;
}

export async function carregarEntrada(): Promise<AllocationInput> {
  const [rooms, sectors, teams, constraints] = await Promise.all([
    prisma.room.findMany({ orderBy: { id: "asc" } }),
    prisma.sector.findMany({ orderBy: { id: "asc" } }),
    prisma.team.findMany({ orderBy: { id: "asc" } }),
    prisma.constraint.findMany({ orderBy: { id: "asc" } }),
  ]);
  return toAllocationInput({ rooms, sectors, teams, constraints });
}

/** `PARTIAL` quando há equipe fora; é o estado honesto, não uma falha (D-20). */
function statusDe(resultado: AllocationResult): "SUCCESS" | "PARTIAL" {
  return resultado.unallocated.length === 0 ? "SUCCESS" : "PARTIAL";
}

export interface RunPersistido {
  readonly runId: string;
  readonly durationMs: number;
  readonly resultado: AllocationResult;
  readonly inputHash: string;
}

export async function executarEPersistir(
  pedido: PedidoOtimizacao,
  strategy: Strategy,
): Promise<RunPersistido> {
  const input = await carregarEntrada();
  const hash = inputHash(input);

  const params: EngineParams = {
    seed: pedido.seed ?? 42,
    // `now` e `clock` são o ÚNICO ponto em que o tempo entra no motor, e entram
    // por parâmetro. O motor não chama Date.now() em lugar nenhum (Artigo I).
    now: Date.now(),
    clock: () => performance.now(),
    strategy,
    K: strategy === "FIRST_FIT" ? 1 : (pedido.K ?? 5),
    maxIterations: pedido.maxIterations ?? 200_000,
    timeBudgetMs: pedido.timeBudgetMs ?? 2000,
    pinnedAllocations: pedido.pinnedAllocations ?? [],
  };

  // A DURAÇÃO É MEDIDA AQUI (D-02). O motor não se cronometra: se medisse,
  // precisaria ler o relógio e a saída deixaria de ser função só da entrada.
  const inicio = performance.now();
  let resultado: AllocationResult;
  try {
    resultado = allocate(input, params);
  } catch (erro) {
    await prisma.engineError.create({
      data: {
        message: erro instanceof Error ? erro.message : String(erro),
        stack: erro instanceof Error ? (erro.stack ?? null) : null,
      },
    });
    throw erro;
  }
  const durationMs = Math.round(performance.now() - inicio);

  const run = await prisma.optimizationRun.create({
    data: {
      userId: pedido.userId,
      userRole: pedido.userRole,
      engineVersion: resultado.engineVersion,
      inputHash: hash,
      // Os pesos vão para a auditoria mesmo sendo constante (D-15): sem eles,
      // um run antigo deixaria de ser interpretável depois de uma mudança de
      // ENGINE_VERSION.
      params: JSON.stringify({
        seed: params.seed,
        K: params.K,
        maxIterations: params.maxIterations,
        timeBudgetMs: params.timeBudgetMs,
        now: params.now,
        pinnedAllocations: params.pinnedAllocations,
        weights: WEIGHTS,
      }),
      strategy,
      isBaseline: strategy === "FIRST_FIT",
      status: statusDe(resultado),
      teamsAnalyzed: input.teams.length,
      roomsAnalyzed: input.rooms.length,
      teamsAllocated: resultado.allocations.length,
      teamsUnallocated: resultado.unallocated.length,
      hardViolationCount: resultado.hardViolations.length,
      softViolations: resultado.metrics.softViolations,
      occupancy: resultado.metrics.O,
      buildingOccupancy: resultado.metrics.buildingOccupancy,
      idleSeats: resultado.metrics.idleSeats,
      score: resultado.score,
      durationMs,
      budgetExceeded: resultado.budgetExceeded,
      result: JSON.stringify(resultado),
    },
  });

  return { runId: run.id, durationMs, resultado, inputHash: hash };
}
