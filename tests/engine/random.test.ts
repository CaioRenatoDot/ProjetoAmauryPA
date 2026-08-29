import { describe, expect, it } from "vitest";
import { intBetween, mulberry32, pick, shuffle, swapPairs } from "../../src/engine/random";

describe("mulberry32 — Artigo II", () => {
  it("mesma seed produz a mesma sequência", () => {
    const a = mulberry32(20260101);
    const b = mulberry32(20260101);
    const sa = Array.from({ length: 100 }, () => a());
    const sb = Array.from({ length: 100 }, () => b());
    expect(sa).toEqual(sb);
  });

  it("seeds diferentes produzem sequências diferentes", () => {
    const a = mulberry32(1);
    const b = mulberry32(2);
    const sa = Array.from({ length: 50 }, () => a());
    const sb = Array.from({ length: 50 }, () => b());
    expect(sa).not.toEqual(sb);
  });

  it("devolve valores em [0, 1)", () => {
    const r = mulberry32(42);
    for (let i = 0; i < 10_000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("sobrevive a seed 0 e a seeds negativos", () => {
    // `>>> 0` normaliza os dois casos; sem ele a sequência divergiria.
    expect(() => mulberry32(0)()).not.toThrow();
    const a = mulberry32(-1);
    const b = mulberry32(0xffffffff);
    expect(Array.from({ length: 10 }, () => a())).toEqual(Array.from({ length: 10 }, () => b()));
  });

  it("é reprodutível a partir de um ponto arbitrário da sequência", () => {
    // Sustenta a auditoria: reexecutar um run com a mesma seed refaz o caminho.
    const primeira = mulberry32(7);
    const descartadas = Array.from({ length: 500 }, () => primeira());
    const segunda = mulberry32(7);
    const refeitas = Array.from({ length: 500 }, () => segunda());
    expect(refeitas).toEqual(descartadas);
  });
});

describe("shuffle", () => {
  const base = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  it("não modifica o array de entrada", () => {
    // O portfólio gera K ordenações da mesma lista base; um shuffle destrutivo
    // faria a segunda construção partir do resultado da primeira.
    const copia = [...base];
    shuffle(mulberry32(1), base);
    expect(base).toEqual(copia);
  });

  it("preserva todos os elementos", () => {
    const saida = shuffle(mulberry32(99), base);
    expect([...saida].sort((x, y) => x - y)).toEqual(base);
  });

  it("mesma seed produz a mesma permutação", () => {
    expect(shuffle(mulberry32(5), base)).toEqual(shuffle(mulberry32(5), base));
  });

  it("seeds diferentes produzem permutações diferentes", () => {
    expect(shuffle(mulberry32(5), base)).not.toEqual(shuffle(mulberry32(6), base));
  });

  it("lida com lista vazia e de um elemento", () => {
    expect(shuffle(mulberry32(1), [])).toEqual([]);
    expect(shuffle(mulberry32(1), ["x"])).toEqual(["x"]);
  });

  it("cobre as 6 permutações de 3 elementos ao variar a seed", () => {
    // Detecta o viés do "shuffle ingênuo": se a faixa do sorteio excluísse o
    // próprio índice, algumas permutações nunca apareceriam.
    const vistas = new Set<string>();
    for (let seed = 0; seed < 400; seed++) {
      vistas.add(shuffle(mulberry32(seed), ["a", "b", "c"]).join(""));
    }
    expect(vistas.size).toBe(6);
  });
});

describe("swapPairs — perturbação do portfólio", () => {
  const base = Array.from({ length: 20 }, (_, i) => i);

  it("não modifica o array de entrada e preserva os elementos", () => {
    const copia = [...base];
    const saida = swapPairs(mulberry32(3), base, 2);
    expect(base).toEqual(copia);
    expect([...saida].sort((x, y) => x - y)).toEqual(base);
  });

  it("perturba de leve, sem embaralhar tudo", () => {
    // A ordenação da Fase 1 é uma heurística boa; a perturbação a desvia um
    // pouco, não a descarta. Com 2 trocas em 20 itens, a maioria fica no lugar.
    const saida = swapPairs(mulberry32(11), base, 2);
    const iguais = saida.filter((v, i) => v === base[i]).length;
    expect(iguais).toBeGreaterThanOrEqual(base.length - 4);
    expect(saida).not.toEqual(base);
  });

  it("mesma seed produz a mesma perturbação", () => {
    expect(swapPairs(mulberry32(8), base, 3)).toEqual(swapPairs(mulberry32(8), base, 3));
  });

  it("zero trocas devolve a ordem original", () => {
    expect(swapPairs(mulberry32(8), base, 0)).toEqual(base);
  });
});

describe("intBetween e pick", () => {
  it("intBetween respeita os limites, inclusive", () => {
    const r = mulberry32(2);
    const vistos = new Set<number>();
    for (let i = 0; i < 5000; i++) {
      const v = intBetween(r, 3, 7);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(7);
      vistos.add(v);
    }
    expect([...vistos].sort()).toEqual([3, 4, 5, 6, 7]);
  });

  it("intBetween com min igual a max devolve sempre o mesmo valor", () => {
    expect(intBetween(mulberry32(1), 5, 5)).toBe(5);
  });

  it("intBetween rejeita faixa invertida", () => {
    expect(() => intBetween(mulberry32(1), 9, 2)).toThrow(/faixa inválida/);
  });

  it("pick lança em lista vazia em vez de devolver undefined", () => {
    expect(() => pick(mulberry32(1), [])).toThrow(/lista vazia/);
  });

  it("pick é determinístico dada a seed", () => {
    const itens = ["a", "b", "c", "d"] as const;
    const r1 = mulberry32(4);
    const r2 = mulberry32(4);
    expect(Array.from({ length: 20 }, () => pick(r1, itens))).toEqual(
      Array.from({ length: 20 }, () => pick(r2, itens)),
    );
  });
});
