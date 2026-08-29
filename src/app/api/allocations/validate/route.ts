import { NextResponse } from "next/server";
import { z } from "zod";
import { allocationResultSchema } from "@/engine/schema";
import { carregarEntrada } from "@/lib/execucao";
import { erro } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { estadoDoResultado, revalidar } from "@/lib/validacao";

const corpoSchema = z.object({
  teamId: z.string().min(1),
  roomId: z.string().min(1),
  runId: z.string().min(1).optional(),
});

/**
 * Revalidação em tempo real (RF-15). Não persiste NADA — nem run, nem override,
 * nem decisão. Existe para a tela poder avisar antes de o usuário confirmar.
 */
export async function POST(req: Request): Promise<NextResponse> {
  const parsed = corpoSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return erro("CORPO_INVALIDO", "Informe teamId e roomId.", 400, parsed.error.issues);
  }

  const { teamId, roomId, runId } = parsed.data;
  const vigente =
    runId !== undefined
      ? await prisma.optimizationRun.findUnique({ where: { id: runId } })
      : await (async () => {
          const atual = await prisma.currentAllocation.findUnique({ where: { id: "current" } });
          return atual === null
            ? null
            : prisma.optimizationRun.findUnique({ where: { id: atual.runId } });
        })();

  const input = await carregarEntrada();
  const estado =
    vigente === null
      ? estadoDoResultado(input, { allocations: [] } as never, teamId)
      : estadoDoResultado(input, allocationResultSchema.parse(JSON.parse(vigente.result)), teamId);

  try {
    const r = revalidar(input, estado, teamId, roomId);
    return NextResponse.json(r);
  } catch (e) {
    return erro("ALVO_INVALIDO", e instanceof Error ? e.message : "Alvo inválido.", 400);
  }
}
