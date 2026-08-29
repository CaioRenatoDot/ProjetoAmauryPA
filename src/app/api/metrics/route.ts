import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

function percentil(valores: readonly number[], p: number): number {
  if (valores.length === 0) return 0;
  const ordenado = [...valores].sort((a, b) => a - b);
  const i = Math.min(ordenado.length - 1, Math.ceil((p / 100) * ordenado.length) - 1);
  return ordenado[Math.max(0, i)] ?? 0;
}

/**
 * Observabilidade do motor (RF-25, RF-26).
 *
 * Runs de baseline ficam de FORA (AC-13, D-14): incluir execuções da heurística
 * ingênua nas métricas do motor mediria a coisa errada e esconderia degradação
 * real — a taxa média cairia por causa do baseline, não do motor.
 */
export async function GET(): Promise<NextResponse> {
  const runs = await prisma.optimizationRun.findMany({
    where: { isBaseline: false },
    orderBy: { createdAt: "desc" },
    omit: { result: true },
  });

  const duracoes = runs.map((r) => r.durationMs);
  const totalEquipes = runs.reduce((a, r) => a + r.teamsAnalyzed, 0);
  const [overrides, erros] = await Promise.all([
    prisma.override.count(),
    prisma.engineError.count(),
  ]);

  return NextResponse.json({
    execucoes: runs.length,
    ultimaDuracaoMs: runs[0]?.durationMs ?? null,
    p50DuracaoMs: percentil(duracoes, 50),
    p95DuracaoMs: percentil(duracoes, 95),
    taxaMediaAlocacao:
      totalEquipes === 0 ? null : runs.reduce((a, r) => a + r.teamsAllocated, 0) / totalEquipes,
    ocupacaoMedia:
      runs.length === 0 ? null : runs.reduce((a, r) => a + r.occupancy, 0) / runs.length,
    totalConflitos: runs.reduce((a, r) => a + r.softViolations, 0),
    violacoesRigidas: runs.reduce((a, r) => a + r.hardViolationCount, 0),
    intervencoesManuais: overrides,
    erros,
    // Série das últimas 20 execuções (RF-26), do mais antigo para o mais recente.
    serie: runs
      .slice(0, 20)
      .reverse()
      .map((r) => ({
        runId: r.id,
        createdAt: r.createdAt,
        taxaAlocacao: r.teamsAnalyzed === 0 ? 0 : r.teamsAllocated / r.teamsAnalyzed,
        durationMs: r.durationMs,
        score: r.score,
      })),
  });
}
