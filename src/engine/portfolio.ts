// Portfólio multi-start — T-017 e T-019.
//
// Substitui a busca local (D-03). K construções gulosas independentes; vence a
// de maior J entre as que satisfazem a regra de dominância (D-22).
//
// Por que não busca local: mover uma alocação depois de justificá-la invalida a
// justificativa (Artigo V). Aqui nada se move — cada construção é completa e
// coerente do começo ao fim, e a vencedora chega ao usuário intacta.

import { greedyConstruct, orderTeams, staticFeasibility, type Construction } from "./greedy";
import { buildScoringContext } from "./scoring";
import { mulberry32, swapPairs } from "./random";
import { computeMetrics, objective } from "./scoring";
import type { AllocationInput, EngineParams, SelectionNote, Team } from "./types";

export interface Candidate {
  readonly start: number;
  readonly construction: Construction;
  readonly score: number;
  readonly teamsAllocated: number;
}

export interface PortfolioResult {
  readonly winner: Candidate;
  readonly candidates: readonly Candidate[];
  readonly selectionNote: SelectionNote | null;
  readonly iterations: number;
  readonly budgetExceeded: boolean;
}

/**
 * `FIRST_FIT` (T-019): ordem de cadastro, primeira sala viável.
 *
 * É o baseline do RF-09 e a construção `k = 0` do portfólio — o MESMO código nos
 * dois papéis. Se fossem implementações separadas, AC-05 estaria comparando duas
 * coisas que só por acaso se parecem.
 *
 * "Primeira sala viável" é obtido pontuando as candidatas na ordem em que as
 * salas foram cadastradas e ficando com a primeira: `firstFitOrder` preserva a
 * ordem de entrada das equipes, e a heurística de score não entra.
 */
export function firstFitOrder(input: AllocationInput): readonly Team[] {
  return input.teams;
}

/** Ordem padrão da Fase 1 (prioridade → mais restrita → maior → id). */
export function defaultOrder(input: AllocationInput, params: EngineParams): Team[] {
  const viabilidade = new Map(
    input.teams.map((t) => [
      t.id,
      staticFeasibility(t, input, {
        teamsById: new Map(input.teams.map((x) => [x.id, x])),
        sectorsById: new Map(input.sectors.map((s) => [s.id, s])),
        occupiedSlots: new Map(),
        floorsBySector: new Map(),
        floorByTeam: new Map(),
      }),
    ]),
  );
  const pinadas = new Set(params.pinnedAllocations.map((p) => p.teamId));
  return orderTeams(
    input.teams.filter((t) => !pinadas.has(t.id)),
    viabilidade,
    buildScoringContext(input.constraints).proximityPartners,
  );
}

/**
 * As K ordenações do portfólio (plano §5, Fase 3).
 *
 * k=0 first-fit · k=1 ordenação padrão · k≥2 padrão perturbada por
 * `floor(n/10)` trocas de pares do PRNG semeado. A perturbação é LEVE de
 * propósito: a ordenação da Fase 1 é uma heurística boa, e embaralhar tudo
 * transformaria o portfólio em K sorteios independentes.
 */
export function buildOrders(input: AllocationInput, params: EngineParams): readonly Team[][] {
  const padrao = defaultOrder(input, params);
  const rng = mulberry32(params.seed);
  const trocas = Math.max(1, Math.floor(padrao.length / 10));
  const ordens: Team[][] = [[...firstFitOrder(input)], padrao];
  for (let k = 2; k < params.K; k++) ordens.push(swapPairs(rng, padrao, trocas));
  return ordens.slice(0, Math.max(1, params.K));
}

export function runPortfolio(input: AllocationInput, params: EngineParams): PortfolioResult {
  const ordens =
    params.strategy === "FIRST_FIT" ? [[...firstFitOrder(input)]] : buildOrders(input, params);
  const inicio = params.clock();
  const candidatos: Candidate[] = [];
  let iterations = 0;
  let budgetExceeded = false;

  for (const [start, order] of ordens.entries()) {
    // Válvula de segurança consultada ENTRE construções: o resultado devolvido é
    // sempre uma construção completa, nunca uma pela metade (D-02).
    // Estritamente maior, nunca >=: com o relógio constante dos testes o tempo
    // decorrido é sempre 0, e `0 >= 0` faria o orçamento disparar mesmo sem
    // tempo nenhum ter passado — quebrando a garantia de D-02 de que o relógio
    // constante jamais dispara.
    if (start > 0 && params.clock() - inicio > params.timeBudgetMs) {
      budgetExceeded = true;
      break;
    }
    const construction = greedyConstruct(input, params, {
      order,
      maxIterations: params.maxIterations - iterations,
    });
    iterations += construction.iterations;
    candidatos.push({
      start,
      construction,
      score: objective(computeMetrics(input, construction.assignments)),
      teamsAllocated: construction.allocations.length,
    });
    if (iterations >= params.maxIterations) break;
  }

  const firstFit = candidatos[0];
  if (firstFit === undefined) throw new Error("Portfólio vazio: nenhuma construção executada.");

  // Regra de dominância (D-22): só concorrem as candidatas que não regridem em
  // equipes alocadas. O first-fit satisfaz por definição, então o conjunto
  // elegível nunca é vazio.
  const elegiveis = candidatos.filter((c) => c.teamsAllocated >= firstFit.teamsAllocated);
  const winner = elegiveis.reduce((melhor, c) =>
    c.score > melhor.score ? c : c.score === melhor.score && c.start < melhor.start ? c : melhor,
  );

  return {
    winner,
    candidates: candidatos,
    // D-22: a trava marca "nenhuma outra candidata qualificou", não "o first-fit
    // venceu no J". O first-fit pode vencer legitimamente por ter J maior entre
    // várias elegíveis — isso não é a trava agindo, é a competição funcionando.
    selectionNote:
      candidatos.length > 1 && elegiveis.length === 1 ? "DOMINANCE_GUARD_ACTIVE" : null,
    iterations,
    budgetExceeded,
  };
}
