import { NextResponse } from "next/server";
import { z } from "zod";
import { autor, erro } from "@/lib/http";
import { prisma } from "@/lib/prisma";

const corpoSchema = z.object({
  decision: z.enum(["ACCEPTED", "REJECTED"]),
  justification: z.string().min(1).optional(),
});

/**
 * Aceite ou rejeição de uma execução (RF-14).
 *
 * A decisão é um registro NOVO em `RunDecision`, não um UPDATE no run (D-09):
 * o Artigo VII não abre exceção. A segunda tentativa cai na unicidade e vira
 * 409 — uma decisão por execução, e ela não se desfaz.
 */
export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await ctx.params;
  const parsed = corpoSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return erro("CORPO_INVALIDO", "Decisão inválida.", 400, parsed.error.issues);
  }

  const run = await prisma.optimizationRun.findUnique({ where: { id } });
  if (run === null) return erro("RUN_NAO_ENCONTRADO", `Execução ${id} não existe.`, 404);

  const existente = await prisma.runDecision.findUnique({ where: { runId: id } });
  if (existente !== null) {
    return erro(
      "DECISAO_JA_REGISTRADA",
      `Execução ${id} já foi ${existente.decision === "ACCEPTED" ? "aceita" : "rejeitada"} ` +
        `por ${existente.userId}. Decisões são imutáveis (Artigo VII).`,
      409,
    );
  }

  const { userId } = autor(req);
  const decisao = await prisma.runDecision.create({
    data: {
      runId: id,
      decision: parsed.data.decision,
      userId,
      justification: parsed.data.justification ?? null,
    },
  });

  // Aceitar move o ponteiro do estado vigente (D-13). Rejeitar não mexe em nada:
  // a alocação anterior continua valendo.
  if (parsed.data.decision === "ACCEPTED") {
    await prisma.currentAllocation.upsert({
      where: { id: "current" },
      create: { id: "current", runId: id, updatedBy: userId },
      update: { runId: id, updatedBy: userId },
    });
  }

  return NextResponse.json({ decision: decisao }, { status: 201 });
}
