import { NextResponse } from "next/server";
import { runPortfolio } from "@/engine/portfolio";
import { computeMetrics } from "@/engine/scoring";
import type { EngineParams } from "@/engine/types";
import { carregarEntrada } from "@/lib/execucao";
import { erro } from "@/lib/http";
import { inputHash } from "@/lib/mappers";
import { prisma } from "@/lib/prisma";

/**
 * As `K` candidatas que o portfólio avaliou nesta execução (RF-21).
 *
 * Não são persistidas: são REPRODUZIDAS a partir dos parâmetros auditados. É
 * exatamente a promessa do Artigo II — mesma entrada, mesma seed, mesmo
 * resultado — sendo cobrada em produção, e não só em teste.
 *
 * `entradaInalterada` diz se o `inputHash` de hoje ainda bate com o gravado. Se
 * não bater, os dados mudaram desde a execução e a reprodução mostra outra
 * coisa: a tela precisa avisar em vez de exibir números que não correspondem
 * àquele run.
 */
export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await ctx.params;
  const run = await prisma.optimizationRun.findUnique({ where: { id }, omit: { result: true } });
  if (run === null) return erro("RUN_NAO_ENCONTRADO", `Execução ${id} não existe.`, 404);

  const salvos = JSON.parse(run.params) as {
    seed: number;
    K: number;
    maxIterations: number;
    timeBudgetMs: number;
    now: number;
    pinnedAllocations?: { teamId: string; roomId: string }[];
  };

  const input = await carregarEntrada();
  const hashAtual = inputHash(input);

  const params: EngineParams = {
    seed: salvos.seed,
    now: salvos.now,
    // Relógio constante na reprodução: o orçamento de tempo não pode alterar o
    // que se está tentando reproduzir.
    clock: () => salvos.now,
    strategy: run.strategy === "FIRST_FIT" ? "FIRST_FIT" : "PORTFOLIO",
    K: salvos.K,
    maxIterations: salvos.maxIterations,
    timeBudgetMs: salvos.timeBudgetMs,
    pinnedAllocations: salvos.pinnedAllocations ?? [],
  };

  const portfolio = runPortfolio(input, params);
  const candidatas = portfolio.candidates.map((c) => {
    const m = computeMetrics(input, c.construction.assignments);
    return {
      k: c.start,
      ordenacao:
        c.start === 0 ? "first-fit (ordem de cadastro)" : c.start === 1 ? "padrão" : "perturbada",
      teamsAllocated: c.teamsAllocated,
      teamsUnallocated: c.construction.unallocated.length,
      score: c.score,
      metrics: m,
      vencedora: c.start === portfolio.winner.start,
      elegivel: c.teamsAllocated >= (portfolio.candidates[0]?.teamsAllocated ?? 0),
    };
  });

  return NextResponse.json({
    runId: id,
    entradaInalterada: hashAtual === run.inputHash,
    selectionNote: portfolio.selectionNote,
    vencedora: portfolio.winner.start,
    candidatas,
  });
}
