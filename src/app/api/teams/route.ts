import { NextResponse } from "next/server";
import { z } from "zod";
import { erro } from "@/lib/http";
import { prisma } from "@/lib/prisma";

export async function GET(req: Request): Promise<NextResponse> {
  const sectorId = new URL(req.url).searchParams.get("sectorId");
  const teams = await prisma.team.findMany({
    where: sectorId !== null ? { sectorId } : {},
    orderBy: { name: "asc" },
  });
  return NextResponse.json({ teams });
}

// Passo 2 do roteiro de demonstração: o CS altera o tamanho de uma equipe.
const patchSchema = z.object({
  id: z.string().min(1),
  size: z.int().positive(),
});

export async function PATCH(req: Request): Promise<NextResponse> {
  const parsed = patchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return erro("CORPO_INVALIDO", "Informe id e size positivo.", 400, parsed.error.issues);
  }
  const existe = await prisma.team.findUnique({ where: { id: parsed.data.id } });
  if (existe === null) return erro("EQUIPE_NAO_ENCONTRADA", "Equipe não existe.", 404);

  const team = await prisma.team.update({
    where: { id: parsed.data.id },
    data: { size: parsed.data.size },
  });
  return NextResponse.json({ team });
}
