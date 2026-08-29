// PRNG semeado do motor — T-012.
//
// Artigo II: `Math.random()` é proibido dentro do motor. Toda aleatoriedade do
// SIGEC nasce aqui, a partir de `params.seed`, para que mesma entrada + mesma
// seed produzam saída byte a byte idêntica.
//
// mulberry32 foi escolhido por três razões práticas: cabe em oito linhas
// auditáveis (Artigo XI — alguém precisa conseguir explicar por que funciona),
// tem estado de 32 bits que o JavaScript representa exatamente, e não depende de
// nenhuma biblioteca. Qualidade estatística de criptografia não interessa aqui:
// a aleatoriedade serve para diversificar ordenações no portfólio, não para
// proteger segredo nenhum.

/** Gerador de números pseudoaleatórios em [0, 1), determinístico dado o seed. */
export type Rng = () => number;

/**
 * mulberry32. Cada chamada avança o estado interno de 32 bits e devolve um
 * número em [0, 1).
 *
 * `>>> 0` força a leitura como inteiro sem sinal de 32 bits: sem isso, os
 * deslocamentos do JavaScript operariam sobre inteiros com sinal e a sequência
 * divergiria da implementação de referência.
 */
export function mulberry32(seed: number): Rng {
  let estado = seed >>> 0;
  return () => {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let t = Math.imul(estado ^ (estado >>> 15), 1 | estado);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Inteiro em [min, max], ambos inclusive. */
export function intBetween(rng: Rng, min: number, max: number): number {
  if (max < min) throw new Error(`intBetween: faixa inválida [${min}, ${max}]`);
  return min + Math.floor(rng() * (max - min + 1));
}

/**
 * Escolhe um elemento da lista. Lança em lista vazia em vez de devolver
 * `undefined`: com `noUncheckedIndexedAccess` ligado (D-24), o tipo de retorno
 * seria `T | undefined` e todo chamador teria de tratar um caso que, no motor,
 * significa bug de construção do cenário — não dado ausente.
 */
export function pick<T>(rng: Rng, itens: readonly T[]): T {
  const item = itens[Math.floor(rng() * itens.length)];
  if (item === undefined) throw new Error("pick: lista vazia");
  return item;
}

/**
 * Fisher-Yates. Devolve um array NOVO — o de entrada não é tocado.
 *
 * A imutabilidade não é preciosismo: o portfólio (T-017) gera K ordenações a
 * partir da mesma lista base, e um shuffle destrutivo faria a segunda construção
 * partir do resultado da primeira. O bug apareceria como não determinismo
 * intermitente, que é o mais caro de diagnosticar.
 *
 * A iteração vai do fim para o começo, e `intBetween(rng, 0, i)` inclui o próprio
 * `i` — é isso que dá distribuição uniforme sobre as permutações. Trocar por
 * `[0, i-1]` produz o viés clássico do "shuffle ingênuo".
 */
export function shuffle<T>(rng: Rng, itens: readonly T[]): T[] {
  const saida = [...itens];
  for (let i = saida.length - 1; i > 0; i--) {
    const j = intBetween(rng, 0, i);
    const a = saida[i];
    const b = saida[j];
    // Guarda para o compilador: com noUncheckedIndexedAccess, o acesso indexado
    // é `T | undefined`. Aqui i e j estão comprovadamente dentro da faixa, mas a
    // comprovação está no laço, não no tipo — e `!` para calar o compilador é
    // exatamente o que a flag existe para impedir.
    if (a === undefined || b === undefined) continue;
    saida[i] = b;
    saida[j] = a;
  }
  return saida;
}

/**
 * Troca `n` pares de posições escolhidos pelo PRNG, preservando o resto da ordem.
 *
 * É a perturbação usada pelas construções `k ≥ 2` do portfólio (plano §5): elas
 * partem da ordenação padrão e a embaralham *de leve*, não por completo. Um
 * `shuffle` inteiro descartaria a heurística de ordenação da Fase 1 — que é boa —
 * e transformaria o portfólio em cinco sorteios independentes.
 */
export function swapPairs<T>(rng: Rng, itens: readonly T[], n: number): T[] {
  const saida = [...itens];
  if (saida.length < 2) return saida;
  for (let k = 0; k < n; k++) {
    const i = intBetween(rng, 0, saida.length - 1);
    // j é sorteado entre os OUTROS índices: sortear no intervalo inteiro deixaria
    // i === j sair com probabilidade 1/n, e a "perturbação" devolveria a ordem
    // original. Numa lista curta isso desperdiça uma construção inteira do
    // portfólio, que passa a repetir a candidata anterior.
    let j = intBetween(rng, 0, saida.length - 2);
    if (j >= i) j++;
    const a = saida[i];
    const b = saida[j];
    if (a === undefined || b === undefined) continue;
    saida[i] = b;
    saida[j] = a;
  }
  return saida;
}
