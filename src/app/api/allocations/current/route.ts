import { NextResponse } from "next/server";
import { allocationResultSchema } from "@/engine/schema";
import { prisma } from "@/lib/prisma";

/**
 * Alocação vigente (D-13): o run aceito mais as sobrescritas aplicadas sobre ele.
 *
 * É daqui que o dashboard, as exceções e a comparação leem. Antes de existir
 * `CurrentAllocation`, "o estado corrente" não tinha onde morar e cada tela
 * inventaria o seu.
 *
 * Devolve `null` quando nada foi aceito ainda — e a tela mostra o vazio, não um
 * número inventado (Artigo IV).
 */
export async function GET(): Promise<NextResponse> {
  const atual = await prisma.currentAllocation.findUnique({ where: { id: "current" } });
  if (atual === null) return NextResponse.json({ run: null, resultado: null, overrides: [] });

  const run = await prisma.optimizationRun.findUnique({
    where: { id: atual.runId },
    include: { overrides: true, decisions: true },
  });
  if (run === null) return NextResponse.json({ run: null, resultado: null, overrides: [] });

  const { result, ...semResultado } = run;
  return NextResponse.json({
    run: semResultado,
    resultado: allocationResultSchema.parse(JSON.parse(result)),
    overrides: run.overrides,
    atualizadoEm: atual.updatedAt,
  });
}
