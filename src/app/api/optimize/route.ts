import { NextResponse } from "next/server";
import { z } from "zod";
import { executarEPersistir } from "@/lib/execucao";
import { autor, erro } from "@/lib/http";

// Repare no que NÃO está no corpo: os pesos de J. Eles são constante versionada
// do motor (D-15) — runs com pesos diferentes não são comparáveis, e comparar
// runs é a função da auditoria.
const corpoSchema = z.object({
  seed: z.int().optional(),
  K: z.int().min(1).max(20).optional(),
  maxIterations: z.int().positive().optional(),
  timeBudgetMs: z.int().positive().optional(),
  pinnedAllocations: z
    .array(z.object({ teamId: z.string().min(1), roomId: z.string().min(1) }))
    .optional(),
});

export async function POST(req: Request): Promise<NextResponse> {
  const bruto: unknown = await req.json().catch(() => ({}));
  const parsed = corpoSchema.safeParse(bruto);
  if (!parsed.success) {
    return erro("CORPO_INVALIDO", "Parâmetros de otimização inválidos.", 400, parsed.error.issues);
  }

  try {
    const { runId, durationMs, resultado, inputHash } = await executarEPersistir(
      { ...parsed.data, ...autor(req) },
      "PORTFOLIO",
    );
    // A resposta é o resultado do motor MAIS o que a rota acrescenta.
    return NextResponse.json({ runId, durationMs, inputHash, ...resultado });
  } catch (e) {
    // Pinagem inviável cai aqui: o motor lança em vez de produzir violação
    // rígida, e a rota traduz num 400 com a mensagem útil.
    const mensagem = e instanceof Error ? e.message : "Falha ao executar o motor.";
    if (mensagem.startsWith("Pinagem")) return erro("PINAGEM_INVIAVEL", mensagem, 400);
    return erro("FALHA_MOTOR", mensagem, 500);
  }
}
