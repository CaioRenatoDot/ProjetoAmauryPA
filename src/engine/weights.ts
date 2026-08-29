// Pesos da função objetivo — D-15.
//
// Constante, não parâmetro de requisição. Runs com pesos diferentes não são
// comparáveis, e comparar runs é a função da auditoria (Artigo VII) e do nível 3
// de testes. Mudar qualquer valor aqui muda o comportamento do motor e exige
// incrementar ENGINE_VERSION.
//
// A validação acontece na CARGA do módulo, não na primeira execução: pesos que
// não somam 1 tirariam J da faixa 0–100 e quebrariam INV-08 em toda alocação. Se
// isso acontecer, é melhor o processo morrer na importação, com a mensagem do
// schema, do que produzir centenas de scores inválidos.

import { weightsSchema } from "./schema";
import type { Weights } from "./types";

export const WEIGHTS: Weights = weightsSchema.parse({
  // Domina os demais porque alocar uma equipe a mais quase sempre vale mais que
  // refinar a ocupação das já alocadas (plano §4).
  A: 0.4,
  O: 0.3,
  P: 0.15,
  S: 0.1,
  C: 0.05,
});
