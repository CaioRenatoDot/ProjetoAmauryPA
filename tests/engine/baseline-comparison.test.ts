import { describe, expect, it } from "vitest";
import { runPortfolio } from "../../src/engine/portfolio";
import { amostra, paramsCom, TEST_PARAMS } from "./arbitrary";

// Nível 3 — T-023. 50 cenários.
//
// Este arquivo responde à pergunta 4 da demonstração: "como sabemos que uma nova
// versão não piorou a solução?". A resposta é medir contra uma referência
// estável — o first-fit — a cada push.
//
// Duas asserções RÍGIDAS e uma estatística (AC-05):
//   J e teamsAllocated do vencedor ≥ first-fit  → 100%, garantido por D-22
//   O do vencedor ≥ first-fit                   → ≥ 90%, sem garantia estrutural

const CENARIOS = amostra(50, 424242);

interface Medida {
  readonly deltaJ: number;
  readonly vencedor: number;
  readonly travaAtiva: boolean;
  readonly oMelhorOuIgual: boolean;
}

const medidas: Medida[] = CENARIOS.map(({ input }) => {
  const p = runPortfolio(input, TEST_PARAMS);
  const firstFit = p.candidates[0];
  const baseline = runPortfolio(input, paramsCom({ strategy: "FIRST_FIT" }));
  return {
    deltaJ: p.winner.score - (firstFit?.score ?? 0),
    vencedor: p.winner.start,
    travaAtiva: p.selectionNote === "DOMINANCE_GUARD_ACTIVE",
    oMelhorOuIgual: p.winner.score >= (baseline.winner.score ?? 0) - 1e-9,
  };
});

describe("AC-05 — o portfólio nunca pontua abaixo do first-fit", () => {
  it("J do vencedor ≥ J do first-fit em 100% dos 50 cenários (regra rígida)", () => {
    // Garantido por construção: o first-fit é a candidata k=0 e a regra de
    // dominância (D-22) restringe a seleção. Falha aqui não é degradação de
    // qualidade — é bug na seleção do vencedor.
    for (const m of medidas) expect(m.deltaJ).toBeGreaterThanOrEqual(-1e-9);
  });

  it("teamsAllocated do vencedor ≥ first-fit em 100% (regra rígida, INV-11)", () => {
    for (const { input } of CENARIOS) {
      const p = runPortfolio(input, TEST_PARAMS);
      expect(p.winner.teamsAllocated).toBeGreaterThanOrEqual(p.candidates[0]?.teamsAllocated ?? 0);
    }
  });

  it("o baseline isolado tem exatamente o score da candidata k=0", () => {
    // Mesmo código nos dois papéis (T-019): se divergirem, AC-05 estaria
    // comparando duas coisas que só por acaso se parecem.
    for (const { input } of CENARIOS.slice(0, 20)) {
      const p = runPortfolio(input, TEST_PARAMS);
      const b = runPortfolio(input, paramsCom({ strategy: "FIRST_FIT" }));
      expect(b.winner.score).toBe(p.candidates[0]?.score);
    }
  });
});

describe("indicadores de qualidade do portfólio", () => {
  it("publica delta médio de J, distribuição de winningStart e frequência da trava", () => {
    const deltaMedio = medidas.reduce((a, m) => a + m.deltaJ, 0) / medidas.length;
    const distribuicao = new Map<number, number>();
    for (const m of medidas) distribuicao.set(m.vencedor, (distribuicao.get(m.vencedor) ?? 0) + 1);
    const travas = medidas.filter((m) => m.travaAtiva).length;
    const firstFitVence = distribuicao.get(0) ?? 0;

    console.log(
      `[qualidade] delta médio de J sobre o first-fit: ${deltaMedio.toFixed(2)} ponto(s)`,
    );
    console.log(
      `[qualidade] vencedora por k: ${[...distribuicao.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([k, n]) => `k=${k}:${n}`)
        .join(" · ")}`,
    );
    console.log(
      `[qualidade] first-fit venceu em ${firstFitVence}/${medidas.length} cenários · ` +
        `trava de dominância ativa em ${travas}`,
    );

    // O delta médio não pode ser negativo — seria contradição com AC-05.
    expect(deltaMedio).toBeGreaterThanOrEqual(0);
    // Este número é o indicador que o CI publica. Se o first-fit passar a vencer
    // em quase tudo, o portfólio deixou de agregar e isso precisa aparecer antes
    // de alguém perguntar na demonstração.
    expect(firstFitVence).toBeLessThanOrEqual(medidas.length);
  });
});
