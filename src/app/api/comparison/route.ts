import { NextResponse } from "next/server";
import { erro } from "@/lib/http";
import { prisma } from "@/lib/prisma";

/**
 * Indicadores lado a lado (RF-21).
 *
 * As chaves são montadas a partir de uma lista única, para os dois runs (AC-12):
 * um campo presente de um lado e ausente do outro faria a tela comparar coisas
 * diferentes sem avisar.
 */
const CAMPOS = [
  "teamsAllocated",
  "teamsUnallocated",
  "occupancy",
  "buildingOccupancy",
  "idleSeats",
  "softViolations",
  "hardViolationCount",
  "score",
  "durationMs",
] as const;

type Campo = (typeof CAMPOS)[number];

export async function GET(req: Request): Promise<NextResponse> {
  const url = new URL(req.url);
  const baselineRunId = url.searchParams.get("baselineRunId");
  const optimizedRunId = url.searchParams.get("optimizedRunId");
  if (baselineRunId === null || optimizedRunId === null) {
    return erro("PARAMETROS_FALTANDO", "Informe baselineRunId e optimizedRunId.", 400);
  }

  const [baseline, otimizado] = await Promise.all([
    prisma.optimizationRun.findUnique({ where: { id: baselineRunId }, omit: { result: true } }),
    prisma.optimizationRun.findUnique({ where: { id: optimizedRunId }, omit: { result: true } }),
  ]);
  if (baseline === null || otimizado === null) {
    return erro("RUN_NAO_ENCONTRADO", "Uma das execuções não existe.", 404);
  }

  const metricas = CAMPOS.map((campo: Campo) => {
    const b = baseline[campo];
    const o = otimizado[campo];
    // Variação percentual só faz sentido com base diferente de zero; senão
    // devolvemos null em vez de Infinity, que a tela não saberia formatar.
    const variacao = b === 0 ? null : ((o - b) / Math.abs(b)) * 100;
    return { campo, baseline: b, otimizado: o, variacaoPercentual: variacao };
  });

  return NextResponse.json({
    baselineRunId,
    optimizedRunId,
    // Alerta explícito: comparar runs de versões diferentes do motor não é
    // comparação, é coincidência.
    mesmaVersaoDoMotor: baseline.engineVersion === otimizado.engineVersion,
    mesmaEntrada: baseline.inputHash === otimizado.inputHash,
    metricas,
  });
}
