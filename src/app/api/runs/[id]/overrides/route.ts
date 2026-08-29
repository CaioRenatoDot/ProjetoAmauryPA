import { NextResponse } from "next/server";
import { z } from "zod";
import { allocationResultSchema } from "@/engine/schema";
import { carregarEntrada } from "@/lib/execucao";
import { autor, erro } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { estadoDoResultado, revalidar } from "@/lib/validacao";

const corpoSchema = z.object({
  teamId: z.string().min(1),
  toRoomId: z.string().min(1),
  // Obrigatória e não vazia: sem justificativa não há sobrescrita (RF-16).
  justification: z.string().min(1),
});

/**
 * Sobrescrita manual (RF-15, RF-16, Artigo VI).
 *
 * A regra central: uma sobrescrita que violaria restrição rígida é ACEITA,
 * marcada com `overridesHardConstraint: true` e devolvida com aviso. O sistema
 * avisa; ele não bloqueia. Quem decide é o Coordenador Geral — bloquear aqui
 * seria trocar a decisão humana pela da máquina, que é exatamente o que o
 * Artigo VI proíbe.
 */
export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await ctx.params;
  const parsed = corpoSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return erro(
      "CORPO_INVALIDO",
      "Sobrescrita exige teamId, toRoomId e justificativa não vazia.",
      400,
      parsed.error.issues,
    );
  }

  const run = await prisma.optimizationRun.findUnique({ where: { id } });
  if (run === null) return erro("RUN_NAO_ENCONTRADO", `Execução ${id} não existe.`, 404);

  const resultado = allocationResultSchema.parse(JSON.parse(run.result));
  const input = await carregarEntrada();
  const { teamId, toRoomId, justification } = parsed.data;

  const anterior = resultado.allocations.find((a) => a.teamId === teamId);
  const estado = estadoDoResultado(input, resultado, teamId);

  let revalidacao;
  try {
    revalidacao = revalidar(input, estado, teamId, toRoomId);
  } catch (e) {
    return erro("ALVO_INVALIDO", e instanceof Error ? e.message : "Alvo inválido.", 400);
  }

  const override = await prisma.override.create({
    data: {
      runId: id,
      teamId,
      fromRoomId: anterior?.roomId ?? null,
      toRoomId,
      userId: autor(req).userId,
      justification,
      overridesHardConstraint: revalidacao.violaRestricaoRigida,
    },
  });

  return NextResponse.json(
    {
      override,
      checks: revalidacao.checks,
      hardViolations: revalidacao.hardViolations,
      // O aviso é a forma de o sistema cumprir o Artigo VI: ele informa o custo
      // da decisão e deixa a decisão com quem tem autoridade para tomá-la.
      warning: revalidacao.violaRestricaoRigida
        ? "Esta sobrescrita viola restrição rígida. Foi registrada e marcada na auditoria."
        : null,
    },
    { status: 201 },
  );
}
