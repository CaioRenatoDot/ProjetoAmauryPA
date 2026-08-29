// allocate() — T-018. A assinatura do Artigo I.
//
// Nada entra além de `input` e `params`; nada sai além de `AllocationResult`.
// O que este arquivo deliberadamente NÃO faz:
//   - não mede duração (Artigo II, D-02: quem cronometra é a rota);
//   - não conhece persistência, HTTP nem React;
//   - não move nenhuma alocação depois de justificá-la (Artigo V).

import { diagnose } from "./diagnose";
import { runPortfolio } from "./portfolio";
import { allocationResultSchema } from "./schema";
import { computeMetrics } from "./scoring";
import { objective } from "./scoring";
import { slotKey } from "./constraints";
import { ENGINE_VERSION } from "./version";
import {
  SLOTS_BY_SHIFT,
  type Allocate,
  type AllocationInput,
  type AllocationResult,
  type AllocationState,
  type EngineParams,
} from "./types";

/** Reconstrói o estado final da solução vencedora, para o diagnóstico. */
function estadoFinal(
  input: AllocationInput,
  assignments: readonly { teamId: string; roomId: string }[],
): AllocationState {
  const teamsById = new Map(input.teams.map((t) => [t.id, t]));
  const roomsById = new Map(input.rooms.map((r) => [r.id, r]));
  const occupiedSlots = new Map<string, string>();
  const floorsBySector = new Map<string, Set<number>>();
  const floorByTeam = new Map<string, number>();

  for (const { teamId, roomId } of assignments) {
    const team = teamsById.get(teamId);
    const room = roomsById.get(roomId);
    if (team === undefined || room === undefined) continue;
    for (const shift of SLOTS_BY_SHIFT[team.shift])
      occupiedSlots.set(slotKey(room.id, shift), team.id);
    const andares = floorsBySector.get(team.sectorId) ?? new Set<number>();
    andares.add(room.floor);
    floorsBySector.set(team.sectorId, andares);
    floorByTeam.set(team.id, room.floor);
  }
  return {
    teamsById,
    sectorsById: new Map(input.sectors.map((s) => [s.id, s])),
    occupiedSlots,
    floorsBySector,
    floorByTeam,
  };
}

/**
 * Ordena tudo por `id` ascendente antes de qualquer decisão.
 *
 * Sem isto, a saída depende da ORDEM DO ARRAY de entrada, não só do seu conteúdo:
 * a construção `k = 0` é o first-fit, que percorre as equipes na ordem em que
 * chegam (RF-09), e quando ela vence o portfólio essa dependência vaza para o
 * resultado final. MR-03 detectou exatamente isso — `A` saltando de 0,44 para
 * 0,56 só por inverter os arrays de entrada.
 *
 * "Ordem de cadastro" passa a significar **ordem de `id` ascendente**, que é o
 * que os ids sequenciais do seed já expressam. O ganho é que `allocate()` vira
 * função do CONJUNTO de entrada e não da sequência — que é o que o Artigo II
 * pretende, e o que torna o `inputHash` da auditoria comparável de verdade.
 */
function normalizar(input: AllocationInput): AllocationInput {
  const porId = <T extends { id: string }>(itens: readonly T[]): T[] =>
    [...itens].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    rooms: porId(input.rooms),
    sectors: porId(input.sectors),
    teams: porId(input.teams),
    constraints: porId(input.constraints),
  };
}

export const allocate: Allocate = (
  entrada: AllocationInput,
  params: EngineParams,
): AllocationResult => {
  const input = normalizar(entrada);
  const portfolio = runPortfolio(input, params);
  const { construction } = portfolio.winner;
  const state = estadoFinal(input, construction.assignments);
  const metrics = computeMetrics(input, construction.assignments);

  const resultado: AllocationResult = {
    engineVersion: ENGINE_VERSION,
    strategy: params.strategy,
    winningStart: portfolio.winner.start,
    selectionNote: portfolio.selectionNote,
    budgetExceeded: portfolio.budgetExceeded,
    iterations: portfolio.iterations,
    score: objective(metrics),
    metrics,
    allocations: construction.allocations,
    unallocated: construction.unallocated.map((d) => diagnose(d, input, state)),
    // Artigo III: sempre vazio. Existe como asserção de auditoria — se algum dia
    // vier preenchido, é bug de severidade máxima, e INV-02 o pega.
    hardViolations: [],
  };

  // AC-03: a validação acontece ANTES de retornar. Uma alocação sem justificativa,
  // ou um reasonCode incoerente com o estado, morre aqui — não chega à tela.
  return allocationResultSchema.parse(resultado);
};

export { ENGINE_VERSION } from "./version";
export * from "./types";
