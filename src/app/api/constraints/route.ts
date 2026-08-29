import { NextResponse } from "next/server";
import { z } from "zod";
import { constraintSchema } from "@/engine/schema";
import { erro } from "@/lib/http";
import { prisma } from "@/lib/prisma";

export async function GET(): Promise<NextResponse> {
  const constraints = await prisma.constraint.findMany({ orderBy: { id: "asc" } });
  return NextResponse.json({ constraints });
}

/** Passo 3 do roteiro: cadastrar TEAM_PROXIMITY e SECTOR_SEPARATION. */
export async function POST(req: Request): Promise<NextResponse> {
  const bruto: unknown = await req.json().catch(() => ({}));
  // Valida contra o MESMO schema que o motor usa: uma restrição que o banco
  // aceitasse e o motor rejeitasse quebraria a execução seguinte, longe da causa.
  const parsed = constraintSchema.safeParse(bruto);
  if (!parsed.success) {
    return erro("CORPO_INVALIDO", "Restrição inválida.", 400, parsed.error.issues);
  }
  const c = parsed.data;
  const constraint = await prisma.constraint.create({
    data: {
      id: c.id,
      kind: c.kind,
      severity: c.severity,
      active: c.active,
      params: JSON.stringify(c.params),
    },
  });
  return NextResponse.json({ constraint }, { status: 201 });
}

const patchSchema = z.object({ id: z.string().min(1), active: z.boolean() });

/** Ativar/desativar sem excluir (RF-04) — e é assim que se desliga uma exigência derivada (D-28). */
export async function PATCH(req: Request): Promise<NextResponse> {
  const parsed = patchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return erro("CORPO_INVALIDO", "Informe id e active.", 400, parsed.error.issues);
  }
  const existe = await prisma.constraint.findUnique({ where: { id: parsed.data.id } });
  if (existe === null) return erro("RESTRICAO_NAO_ENCONTRADA", "Restrição não existe.", 404);
  const constraint = await prisma.constraint.update({
    where: { id: parsed.data.id },
    data: { active: parsed.data.active },
  });
  return NextResponse.json({ constraint });
}
