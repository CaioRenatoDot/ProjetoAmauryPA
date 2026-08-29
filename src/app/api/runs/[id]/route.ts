import { NextResponse } from "next/server";
import { erro } from "@/lib/http";
import { prisma } from "@/lib/prisma";

/** Detalhe da execução com parâmetros, hash, decisão e sobrescritas (RF-23, RF-24). */
export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await ctx.params;
  const run = await prisma.optimizationRun.findUnique({
    where: { id },
    include: { overrides: true, decisions: true },
  });
  if (run === null) return erro("RUN_NAO_ENCONTRADO", `Execução ${id} não existe.`, 404);
  return NextResponse.json({ run });
}
