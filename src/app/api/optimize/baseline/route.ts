import { NextResponse } from "next/server";
import { executarEPersistir } from "@/lib/execucao";
import { autor, erro } from "@/lib/http";

/**
 * Baseline first-fit (RF-09). Mesmo código do portfólio com `K = 1` — não é uma
 * segunda implementação. Marcado `isBaseline`, e por isso excluído das métricas
 * de observabilidade (D-14, AC-13).
 */
export async function POST(req: Request): Promise<NextResponse> {
  try {
    const { runId, durationMs, resultado, inputHash } = await executarEPersistir(
      autor(req),
      "FIRST_FIT",
    );
    return NextResponse.json({ runId, durationMs, inputHash, ...resultado });
  } catch (e) {
    return erro("FALHA_MOTOR", e instanceof Error ? e.message : "Falha ao executar.", 500);
  }
}
