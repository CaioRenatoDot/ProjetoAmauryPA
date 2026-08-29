// Função objetivo e métricas — T-014.
//
// Dois scores diferentes vivem aqui, e confundi-los é o erro mais caro possível:
//
//   score local  — ORDINAL. Ranqueia candidatas dentro de UMA decisão. Não é
//                  normalizado, pode passar de 100 e pode ser negativo. Só faz
//                  sentido comparado com outro score da mesma decisão.
//   J (global)   — NORMALIZADO em 0–100. Compara SOLUÇÕES INTEIRAS, inclusive
//                  entre execuções e entre versões do motor.
//
// `J` tem um único caminho de cálculo: `computeMetrics` seguido de `objective`.
// Isso não é organização, é requisito — AC-05 e a regra de dominância (D-22)
// comparam o portfólio com o first-fit, e a comparação só é válida se os dois
// passarem exatamente pela mesma conta. Nenhuma função aqui recebe `strategy`.

import { slotKey } from "./constraints";
import { WEIGHTS } from "./weights";
import {
  SLOTS_BY_SHIFT,
  SPECIALTY_RESOURCES,
  SCORE_TERMS,
  type AllocationInput,
  type AllocationState,
  type Constraint,
  type DecidingFactor,
  type Metrics,
  type Room,
  type ScoreTerm,
  type Team,
  type Weights,
} from "./types";

// ---------------------------------------------------------------------------
// Score local
// ---------------------------------------------------------------------------

export interface LocalScore {
  readonly terms: Readonly<Record<ScoreTerm, number>>;
  readonly total: number;
}

export interface ScoringContext {
  /** equipe → parceiras de `TEAM_PROXIMITY`. Índice das restrições ativas. */
  readonly proximityPartners: ReadonlyMap<string, readonly string[]>;
}

export function buildScoringContext(constraints: readonly Constraint[]): ScoringContext {
  const partners = new Map<string, string[]>();
  for (const c of constraints) {
    if (c.kind !== "TEAM_PROXIMITY" || !c.active) continue;
    const [a, b] = c.params.teamIds;
    partners.set(a, [...(partners.get(a) ?? []), b]);
    partners.set(b, [...(partners.get(b) ?? []), a]);
  }
  return { proximityPartners: partners };
}

/** `t.size / r.capacity` ∈ (0, 1]. Equipe de 12 em sala de 15 dá 0,80; na de 80, 0,15. */
export function fit(team: Team, room: Room): number {
  return team.size / room.capacity;
}

/**
 * Média, sobre as parceiras JÁ ALOCADAS, de 1,0 (mesmo andar), 0,5 (adjacente)
 * ou 0. Sem parceiras alocadas ⇒ 0 (D-08).
 *
 * Zero aqui significa "nenhum bônus a conceder", não "proximidade violada" — a
 * violação é assunto do avaliador e do check `NOT_MET`, não do score.
 */
export function proximityBonus(
  team: Team,
  room: Room,
  state: AllocationState,
  ctx: ScoringContext,
): number {
  const parceiras = ctx.proximityPartners.get(team.id) ?? [];
  const andares = parceiras
    .map((id) => state.floorByTeam.get(id))
    .filter((f): f is number => f !== undefined);
  if (andares.length === 0) return 0;

  const soma = andares.reduce((acc, andar) => {
    const d = Math.abs(room.floor - andar);
    return acc + (d === 0 ? 1 : d === 1 ? 0.5 : 0);
  }, 0);
  return soma / andares.length;
}

/**
 * 1 quando a sala é especializada e a equipe não usa a especialidade (D-08).
 * Impede que um laboratório vire sala de reunião só porque o encaixe de
 * capacidade era bom.
 */
export function specialtyWaste(team: Team, room: Room): number {
  const caracteristicos = SPECIALTY_RESOURCES[room.type];
  if (caracteristicos === undefined) return 0;
  const usa = caracteristicos.some((r) => team.requiredResources.includes(r));
  return usa ? 0 : 1;
}

/**
 * Média dos andares das equipes já alocadas do setor. `null` quando o setor
 * ainda não tem nenhuma — e nesse caso o termo inteiro vale 0 (D-08), em vez de
 * um centroide inventado que puxaria a primeira equipe para um andar arbitrário.
 */
export function sectorCentroid(team: Team, state: AllocationState): number | null {
  const andares: number[] = [];
  for (const [teamId, andar] of state.floorByTeam) {
    if (state.teamsById.get(teamId)?.sectorId === team.sectorId) andares.push(andar);
  }
  if (andares.length === 0) return null;
  return andares.reduce((a, b) => a + b, 0) / andares.length;
}

/**
 * Normaliza `-0` para `0`.
 *
 * Os dois termos negativos produzem `-0` quando a penalidade é nula
 * (`-25 * 0`, `-10 * 0 / 8`). `Object.is(-0, 0)` é `false`, então esse `-0`
 * atravessaria comparações estruturais de resultado — as de MR-03 e MR-07, que
 * comparam saídas inteiras — e faria duas soluções idênticas parecerem
 * diferentes. Custa uma linha evitar.
 */
function semZeroNegativo(n: number): number {
  return n === 0 ? 0 : n;
}

/** Score local completo, com os cinco termos abertos (plano §4.2). */
export function localScore(
  team: Team,
  room: Room,
  state: AllocationState,
  ctx: ScoringContext,
): LocalScore {
  const centroide = sectorCentroid(team, state);
  const terms: Record<ScoreTerm, number> = {
    FIT: 100 * fit(team, room),
    PREFERRED_FLOOR: room.floor === team.preferredFloor ? 15 : 0,
    PROXIMITY: 20 * proximityBonus(team, room, state, ctx),
    SPECIALTY_WASTE: semZeroNegativo(-25 * specialtyWaste(team, room)),
    SECTOR_CENTROID:
      centroide === null ? 0 : semZeroNegativo((-10 * Math.abs(room.floor - centroide)) / 8),
  };
  const total = SCORE_TERMS.reduce((acc, t) => acc + terms[t], 0);
  return { terms, total };
}

/**
 * Qual termo decidiu a escolha, comparando a vencedora com a segunda colocada.
 *
 * Usa a diferença COM SINAL, não o valor absoluto do termo: o que explica a
 * vitória é onde a vencedora ganhou da rival, não onde ela é grande. `FIT` é
 * quase sempre o maior termo em todas as candidatas — apontá-lo seria verdadeiro
 * e inútil.
 *
 * Empate na diferença é resolvido pela ordem de `SCORE_TERMS`, o que mantém o
 * resultado determinístico (Artigo II).
 */
export function decidingFactor(vencedora: LocalScore, segunda: LocalScore | null): DecidingFactor {
  if (segunda === null) return "ONLY_CANDIDATE";

  let melhorTermo: ScoreTerm | null = null;
  let melhorDiferenca = 0;
  for (const termo of SCORE_TERMS) {
    const diferenca = vencedora.terms[termo] - segunda.terms[termo];
    if (diferenca > melhorDiferenca) {
      melhorDiferenca = diferenca;
      melhorTermo = termo;
    }
  }
  // Nenhum termo com vantagem: as duas são idênticas termo a termo e a escolha
  // coube ao desempate por `room.id`. Dizer "FIT" aqui seria inventar razão.
  return melhorTermo ?? "TIE_BREAK_ID";
}

// ---------------------------------------------------------------------------
// Métricas globais e J
// ---------------------------------------------------------------------------

export interface Assignment {
  readonly teamId: string;
  readonly roomId: string;
}

/**
 * Convenção da especificação: denominador zero ⇒ a métrica vale 1, porque não se
 * penaliza o que não existe. A decisão passa por esta função para ficar visível
 * num lugar só — um `0/0` escapando daqui viraria `NaN`, e um `NaN`
 * dentro de `J` envenena o score inteiro e quebra INV-08 de um jeito que não
 * aponta para a causa.
 */
function razao(numerador: number, denominador: number): number {
  return denominador === 0 ? 1 : numerador / denominador;
}

export function computeMetrics(
  input: AllocationInput,
  assignments: readonly Assignment[],
): Metrics {
  const roomsById = new Map(input.rooms.map((r) => [r.id, r]));
  const teamsById = new Map(input.teams.map((t) => [t.id, t]));

  // Slots ocupados: um por MORNING/AFTERNOON, dois por FULL_DAY (D-01).
  let pessoasEmSlots = 0;
  let capacidadeDeSlots = 0;
  const andaresPorSetor = new Map<string, Set<number>>();
  const andarPorEquipe = new Map<string, number>();

  for (const { teamId, roomId } of assignments) {
    const team = teamsById.get(teamId);
    const room = roomsById.get(roomId);
    if (team === undefined || room === undefined) continue;

    const slots = SLOTS_BY_SHIFT[team.shift].length;
    pessoasEmSlots += team.size * slots;
    capacidadeDeSlots += room.capacity * slots;

    const andares = andaresPorSetor.get(team.sectorId) ?? new Set<number>();
    andares.add(room.floor);
    andaresPorSetor.set(team.sectorId, andares);
    andarPorEquipe.set(teamId, room.floor);
  }

  const A = razao(assignments.length, input.teams.length);
  const O = razao(pessoasEmSlots, capacidadeDeSlots);

  // buildingOccupancy olha o prédio inteiro: todas as salas disponíveis, dois
  // turnos cada. É pergunta diferente da de `O`, e por isso tem nome diferente (D-10).
  const capacidadeDoPredio =
    input.rooms.filter((r) => r.available).reduce((acc, r) => acc + r.capacity, 0) * 2;
  const buildingOccupancy = razao(pessoasEmSlots, capacidadeDoPredio);

  // idleSeats conta a capacidade desperdiçada DENTRO do que se decidiu usar.
  const idleSeats = capacidadeDeSlots - pessoasEmSlots;

  const ativas = input.constraints.filter((c) => c.active);
  const proximidades = ativas.filter((c) => c.kind === "TEAM_PROXIMITY");
  const paresAtendidos = proximidades.filter((c) => {
    const [a, b] = c.params.teamIds;
    const fa = andarPorEquipe.get(a);
    const fb = andarPorEquipe.get(b);
    // Par com alguma equipe não alocada não é atendido: não há como estar perto
    // de quem não tem sala.
    return fa !== undefined && fb !== undefined && Math.abs(fa - fb) <= 1;
  });
  const P = razao(paresAtendidos.length, proximidades.length);

  const soft = ativas.filter((c) => c.severity === "SOFT");
  const softAtendidas = soft.filter((c) => {
    if (c.kind === "TEAM_PROXIMITY") {
      const [a, b] = c.params.teamIds;
      const fa = andarPorEquipe.get(a);
      const fb = andarPorEquipe.get(b);
      return fa !== undefined && fb !== undefined && Math.abs(fa - fb) <= 1;
    }
    if (c.kind === "MAX_OCCUPANCY_RATIO") {
      return assignments.every(({ teamId, roomId }) => {
        const t = teamsById.get(teamId);
        const r = roomsById.get(roomId);
        if (t === undefined || r === undefined) return true;
        return t.size / r.capacity <= c.params.ratio;
      });
    }
    if (c.kind === "ALLOWED_FLOORS") {
      const andar = andarPorEquipe.get(c.params.teamId);
      return andar === undefined || c.params.floors.includes(andar);
    }
    return true;
  });
  const S = razao(softAtendidas.length, soft.length);

  // Compacidade: só setores COM equipe alocada entram na média. Incluir um setor
  // sem alocação daria "0 andares distintos" e empurraria C acima de 1.
  const distintos = [...andaresPorSetor.values()].map((s) => s.size);
  const mediaAndares = razao(
    distintos.reduce((a, b) => a + b, 0),
    distintos.length,
  );
  const C = distintos.length === 0 ? 1 : 1 - (mediaAndares - 1) / 8;

  return {
    A,
    O,
    P,
    S,
    C,
    buildingOccupancy,
    idleSeats,
    hardViolations: 0,
    softViolations: soft.length - softAtendidas.length,
  };
}

/**
 * J ∈ [0, 100]. Função pura das métricas e dos pesos — sem `strategy`, sem
 * estado, sem caminho alternativo. É o que torna válida a comparação entre o
 * portfólio e o first-fit (AC-05, D-22).
 */
export function objective(metrics: Metrics, weights: Weights = WEIGHTS): number {
  return (
    100 *
    (weights.A * metrics.A +
      weights.O * metrics.O +
      weights.P * metrics.P +
      weights.S * metrics.S +
      weights.C * metrics.C)
  );
}

/** Atalho: métricas e J de uma solução, pelo único caminho que existe. */
export function scoreSolution(
  input: AllocationInput,
  assignments: readonly Assignment[],
): { metrics: Metrics; score: number } {
  const metrics = computeMetrics(input, assignments);
  return { metrics, score: objective(metrics) };
}

export { slotKey };
