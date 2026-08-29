// Construção gulosa — T-015.
//
// Fases 0 a 2 do plano §5. Uma construção; o portfólio de K construções é T-017.
//
// O que este arquivo NÃO faz, de propósito:
//   - não mede tempo (Artigo II — quem mede é a rota);
//   - não diagnostica motivos de exceção (T-016 faz isso, a partir do rascunho
//     que devolvemos aqui);
//   - não move nenhuma alocação depois de justificá-la (Artigo V, D-03).

import {
  effectiveConstraints,
  evaluate,
  isBlocking,
  minCapacity,
  roomAvailable,
  slotKey,
  toConstraintCheck,
} from "./constraints";
import { buildScoringContext, decidingFactor, localScore, type LocalScore } from "./scoring";
import {
  CONSTRAINT_EVALUATION,
  SLOTS_BY_SHIFT,
  type Allocation,
  type AllocationInput,
  type AllocationState,
  type Constraint,
  type ConstraintCheck,
  type ConstraintKind,
  type DecidingFactor,
  type EngineParams,
  type InfeasibilityState,
  type RejectedAlternative,
  type Room,
  type ScoreTerm,
  type Slot,
  type Team,
} from "./types";

// ---------------------------------------------------------------------------
// Estruturas internas
// ---------------------------------------------------------------------------

/** Rascunho de exceção. T-016 o transforma em `UnallocatedTeam`. */
export interface UnallocatedDraft {
  readonly teamId: string;
  readonly state: InfeasibilityState;
  /** Filtro estático que zerou o conjunto viável, quando foi o caso. */
  readonly staticElimination: ConstraintKind | null;
  /** Bloqueios dinâmicos contados por tipo, para escolher o motivo dominante. */
  readonly dynamicBlocks: ReadonlyMap<ConstraintKind, number>;
  /** Salas que passaram nos filtros estáticos — vazio ⇒ infactível de saída. */
  readonly staticCandidates: readonly string[];
}

export interface Construction {
  readonly allocations: readonly Allocation[];
  readonly unallocated: readonly UnallocatedDraft[];
  readonly assignments: readonly { teamId: string; roomId: string }[];
  /** Avaliações de candidatas `(equipe, sala)`. Conta contra `maxIterations`. */
  readonly iterations: number;
}

interface MutableState {
  teamsById: Map<string, Team>;
  sectorsById: Map<string, import("./types").Sector>;
  occupiedSlots: Map<string, string>;
  floorsBySector: Map<string, Set<number>>;
  floorByTeam: Map<string, number>;
}

function createState(input: AllocationInput): MutableState {
  return {
    teamsById: new Map(input.teams.map((t) => [t.id, t])),
    sectorsById: new Map(input.sectors.map((s) => [s.id, s])),
    occupiedSlots: new Map(),
    floorsBySector: new Map(),
    floorByTeam: new Map(),
  };
}

function commit(state: MutableState, team: Team, room: Room): void {
  for (const shift of SLOTS_BY_SHIFT[team.shift]) {
    state.occupiedSlots.set(slotKey(room.id, shift), team.id);
  }
  const andares = state.floorsBySector.get(team.sectorId) ?? new Set<number>();
  andares.add(room.floor);
  state.floorsBySector.set(team.sectorId, andares);
  state.floorByTeam.set(team.id, room.floor);
}

function slotsOf(team: Team, room: Room): Slot[] {
  return SLOTS_BY_SHIFT[team.shift].map((shift) => ({ roomId: room.id, shift }));
}

// ---------------------------------------------------------------------------
// Fase 0 — pré-processamento ESTÁTICO
// ---------------------------------------------------------------------------

/**
 * Ordem dos filtros estáticos. É significativa: o motivo reportado ao usuário é
 * o do PRIMEIRO filtro que zerou o conjunto (plano §5, Fase 4), e a mesma ordem
 * aparece em `REASON_CODES_BY_STATE.INFEASIBLE_FROM_START`.
 */
const ORDEM_FILTROS_ESTATICOS: readonly ConstraintKind[] = [
  "MIN_CAPACITY",
  "REQUIRE_RESOURCE",
  "REQUIRE_ACCESSIBILITY",
  "ALLOWED_FLOORS",
  "ROOM_RESERVED",
];

export interface StaticFeasibility {
  readonly candidates: readonly Room[];
  /** Filtro que esvaziou o conjunto, ou `null` se sobrou alguma sala. */
  readonly eliminatedBy: ConstraintKind | null;
}

/**
 * Conjunto viável de uma equipe considerando SÓ os avaliadores estáticos (D-07).
 *
 * `NO_TIME_CONFLICT` e `SECTOR_SEPARATION` ficam de fora porque dependem do
 * estado parcial: pré-computá-los produziria um conjunto "viável" que não
 * corresponde a nenhum estado real da construção.
 */
export function staticFeasibility(
  team: Team,
  input: AllocationInput,
  state: AllocationState,
): StaticFeasibility {
  // Disponibilidade e capacidade mínima são implícitas e sempre ativas
  // (RN-05 e §3.4), existam ou não como linha de restrição.
  let atual = input.rooms.filter((r) => roomAvailable(team, r).satisfied);
  if (atual.length === 0) return { candidates: [], eliminatedBy: "MIN_CAPACITY" };

  // D-28: as exigências de recurso e acessibilidade vêm dos campos da equipe,
  // não de linhas de Constraint. `effectiveConstraints` resolve isso num lugar só.
  const estaticasAtivas = effectiveConstraints(team, input.constraints).filter(
    (c) => CONSTRAINT_EVALUATION[c.kind] === "STATIC" && c.severity === "HARD",
  );

  for (const kind of ORDEM_FILTROS_ESTATICOS) {
    const proximo =
      kind === "MIN_CAPACITY"
        ? atual.filter((r) => minCapacity(team, r).satisfied)
        : atual.filter((r) =>
            estaticasAtivas
              .filter((c) => c.kind === kind)
              .every((c) => !isBlocking(c, evaluate(c, team, r, state))),
          );

    if (proximo.length === 0 && atual.length > 0) return { candidates: [], eliminatedBy: kind };
    atual = proximo;
  }
  return { candidates: atual, eliminatedBy: null };
}

// ---------------------------------------------------------------------------
// Fase 1 — ordenação determinística
// ---------------------------------------------------------------------------

/**
 * `priority` asc → `|candidatas estáticas|` asc → `size` desc → `id` asc.
 *
 * O último critério não é decoração: sem ele, duas equipes idênticas nos três
 * primeiros ficariam na ordem em que o array chegou, e a saída passaria a
 * depender da ordem de entrada — exatamente o que MR-03 caça (Artigo II).
 */
export function orderTeams(
  teams: readonly Team[],
  viabilidade: ReadonlyMap<string, StaticFeasibility>,
  proximityPartners?: ReadonlyMap<string, readonly string[]>,
): Team[] {
  const base = [...teams].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    const ca = viabilidade.get(a.id)?.candidates.length ?? 0;
    const cb = viabilidade.get(b.id)?.candidates.length ?? 0;
    if (ca !== cb) return ca - cb;
    if (a.size !== b.size) return b.size - a.size;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return agruparPorProximidade(base, proximityPartners);
}

/**
 * Reagrupa as equipes ligadas por `TEAM_PROXIMITY` para ficarem CONSECUTIVAS na
 * fila, preservando a ordem base entre os grupos e dentro de cada grupo.
 *
 * Motivo empírico: `proximityBonus` só pode agir quando a parceira JÁ está
 * alocada (D-08). Com as duas separadas na fila por dezenas de equipes, a
 * primeira decide às cegas e a segunda encontra o andar tomado — o bônus existia
 * no score e nunca era exercido. A medição sobre o seed mostrou `P = 0,333`
 * contra `P = 0,667` do first-fit, que por acaso mantinha os pares próximos na
 * ordem de cadastro.
 *
 * É ajuste de heurística de ORDENAÇÃO, não da função objetivo: `J` continua
 * idêntico, e o que muda é a chance de o motor encontrar soluções melhores.
 *
 * Determinismo: os grupos são componentes conexas do grafo de proximidade,
 * percorridas na ordem base, e a ordem base já termina em desempate por `id`
 * (Artigo II).
 */
function agruparPorProximidade(
  base: readonly Team[],
  partners?: ReadonlyMap<string, readonly string[]>,
): Team[] {
  if (partners === undefined || partners.size === 0) return [...base];

  const presentes = new Set(base.map((t) => t.id));
  const emitidas = new Set<string>();
  const saida: Team[] = [];

  for (const semente of base) {
    if (emitidas.has(semente.id)) continue;

    // Componente conexa: proximidade é transitiva na prática. Se A–B e B–C,
    // manter os três juntos dá ao motor a chance de acomodar a cadeia inteira.
    const componente = new Set<string>([semente.id]);
    const fila: string[] = [semente.id];
    while (fila.length > 0) {
      const atual = fila.shift();
      if (atual === undefined) break;
      for (const parceira of partners.get(atual) ?? []) {
        if (!componente.has(parceira) && presentes.has(parceira)) {
          componente.add(parceira);
          fila.push(parceira);
        }
      }
    }

    for (const t of base) {
      if (componente.has(t.id) && !emitidas.has(t.id)) {
        emitidas.add(t.id);
        saida.push(t);
      }
    }
  }
  return saida;
}

// ---------------------------------------------------------------------------
// Justificativa
// ---------------------------------------------------------------------------

const FRASE_POR_TERMO: Readonly<Record<ScoreTerm, string>> = {
  FIT: "aproveitamento menor da sala",
  PREFERRED_FLOOR: "não fica no andar preferido",
  PROXIMITY: "mais distante das equipes parceiras",
  SPECIALTY_WASTE: "ocuparia sala especializada sem necessidade",
  SECTOR_CENTROID: "mais longe do centro do setor",
};

function porcentagem(v: number): string {
  return `${Math.round(v * 100)}%`;
}

/**
 * Frase-resumo derivada dos dados (RF-11).
 *
 * Duas partes: o que decidiu, e — quando houver — **o que foi sacrificado**.
 * A segunda metade não é enfeite: uma justificativa que informa o ganho e omite
 * a restrição flexível descumprida esconde o custo da escolha (D-27, Artigo V).
 */
function buildSummary(
  team: Team,
  room: Room,
  fator: DecidingFactor,
  checks: readonly ConstraintCheck[],
  segundaColocada: Room | null,
): string {
  const ocupacao = porcentagem(team.size / room.capacity);
  const base =
    fator === "ONLY_CANDIDATE"
      ? `Única sala viável para ${team.name}; ocupação de ${ocupacao}.`
      : fator === "TIE_BREAK_ID"
        ? `Empate técnico com a sala ${segundaColocada?.code ?? "concorrente"}; ` +
          `desempate por identificador. Ocupação de ${ocupacao}.`
        : fator === "FIT"
          ? `Melhor aproveitamento entre as candidatas: ocupação de ${ocupacao}.`
          : fator === "PREFERRED_FLOOR"
            ? `Andar ${room.floor} é o preferido de ${team.name}; ocupação de ${ocupacao}.`
            : fator === "PROXIMITY"
              ? `Mantém ${team.name} perto das equipes parceiras; ocupação de ${ocupacao}.`
              : fator === "SPECIALTY_WASTE"
                ? `Evita ocupar sala especializada sem necessidade; ocupação de ${ocupacao}.`
                : `Mantém ${team.name} junto do restante do setor; ocupação de ${ocupacao}.`;

  const sacrificadas = checks.filter((c) => c.status === "NOT_MET");
  if (sacrificadas.length === 0) return base;
  const lista = sacrificadas.map((c) => `${c.constraint} (${c.detail})`).join("; ");
  return `${base} Em troca, abriu mão de: ${lista}.`;
}

function buildChecks(
  team: Team,
  room: Room,
  state: AllocationState,
  constraints: readonly Constraint[],
): ConstraintCheck[] {
  // `NOT_APPLICABLE` fica de fora: RF-10 pede a verificação de cada restrição
  // APLICÁVEL, e uma lista cheia de "não se aplica" esconde o que importa.
  return constraints
    .map((c) => toConstraintCheck(c, evaluate(c, team, room, state)))
    .filter((c): c is ConstraintCheck => c !== null && c.status !== "NOT_APPLICABLE");
}

// ---------------------------------------------------------------------------
// Fase 2 — construção gulosa
// ---------------------------------------------------------------------------

export interface GreedyOptions {
  /** Ordem das equipes. O portfólio (T-017) injeta as ordenações perturbadas. */
  readonly order?: readonly Team[];
  /** Teto de avaliações; ao estourar, a construção para onde está. */
  readonly maxIterations?: number;
}

export function greedyConstruct(
  input: AllocationInput,
  params: EngineParams,
  options: GreedyOptions = {},
): Construction {
  const state = createState(input);
  const ctx = buildScoringContext(input.constraints);
  const roomsById = new Map(input.rooms.map((r) => [r.id, r]));
  const maxIterations = options.maxIterations ?? params.maxIterations;

  const allocations: Allocation[] = [];
  const assignments: { teamId: string; roomId: string }[] = [];
  const unallocated: UnallocatedDraft[] = [];
  let iterations = 0;

  // --- Pinagem (RF-17, AC-10) ---------------------------------------------
  // Aplicada ANTES de tudo e nunca reavaliada. Um pin inviável não é ignorado
  // em silêncio: lançar é a única saída que preserva AC-10 (a sala pinada não
  // muda) e INV-02 (nenhuma violação rígida na saída) ao mesmo tempo. A rota
  // traduz isso em 400 com mensagem útil (T-032).
  const pinnedTeamIds = new Set<string>();
  for (const pin of params.pinnedAllocations) {
    const team = state.teamsById.get(pin.teamId);
    const room = roomsById.get(pin.roomId);
    if (team === undefined || room === undefined) {
      throw new Error(`Pinagem inválida: equipe ${pin.teamId} ou sala ${pin.roomId} não existe.`);
    }
    const viavel = staticFeasibility(team, input, state);
    const passaEstatico = viavel.candidates.some((r) => r.id === room.id);
    const slotsLivres = SLOTS_BY_SHIFT[team.shift].every(
      (s) => !state.occupiedSlots.has(slotKey(room.id, s)),
    );
    if (!passaEstatico || !slotsLivres) {
      throw new Error(
        `Pinagem inviável: ${team.name} não pode ficar na sala ${room.code}. ` +
          (passaEstatico
            ? "Os slots do turno já estão ocupados por outra alocação pinada."
            : `Restrição rígida não atendida (${viavel.eliminatedBy ?? "filtro estático"}).`),
      );
    }
    const checks = buildChecks(team, room, state, effectiveConstraints(team, input.constraints));
    commit(state, team, room);
    pinnedTeamIds.add(team.id);
    assignments.push({ teamId: team.id, roomId: room.id });
    allocations.push({
      teamId: team.id,
      teamName: team.name,
      teamSize: team.size,
      sectorId: team.sectorId,
      roomId: room.id,
      roomCode: room.code,
      floor: room.floor,
      capacity: room.capacity,
      shift: team.shift,
      slots: slotsOf(team, room),
      occupancy: team.size / room.capacity,
      explanation: {
        summary:
          `Alocação fixada pelo Coordenador Geral; o motor não a reavaliou. ` +
          `Ocupação de ${porcentagem(team.size / room.capacity)}.`,
        checks,
        alternativesEvaluated: 1,
        topAlternatives: [],
        decidingFactor: "PINNED",
      },
    });
  }

  // --- Fase 0 e 1 ----------------------------------------------------------
  const pendentes = input.teams.filter((t) => !pinnedTeamIds.has(t.id));
  const viabilidade = new Map<string, StaticFeasibility>();
  for (const team of pendentes) viabilidade.set(team.id, staticFeasibility(team, input, state));

  const ordem = options.order ?? orderTeams(pendentes, viabilidade, ctx.proximityPartners);

  // --- Fase 2 --------------------------------------------------------------
  for (const team of ordem) {
    if (pinnedTeamIds.has(team.id)) continue;
    const estatica = viabilidade.get(team.id) ?? staticFeasibility(team, input, state);

    if (estatica.candidates.length === 0) {
      unallocated.push({
        teamId: team.id,
        state: "INFEASIBLE_FROM_START",
        staticElimination: estatica.eliminatedBy,
        dynamicBlocks: new Map(),
        staticCandidates: [],
      });
      continue;
    }

    const dynamicBlocks = new Map<ConstraintKind, number>();
    const pontuadas: { room: Room; score: LocalScore }[] = [];

    // Inclui as implícitas derivadas dos campos da equipe (D-28). `NO_TIME_CONFLICT`
    // vem daqui, e não de uma linha: existir ou não linha, slot ocupado bloqueia.
    const efetivas = effectiveConstraints(team, input.constraints);
    const dinamicas = efetivas.filter(
      (c) => CONSTRAINT_EVALUATION[c.kind] === "DYNAMIC" && c.severity === "HARD",
    );

    for (const room of estatica.candidates) {
      if (iterations >= maxIterations) break;
      iterations++;

      let bloqueada: ConstraintKind | null = null;
      for (const c of dinamicas) {
        if (isBlocking(c, evaluate(c, team, room, state))) {
          bloqueada = c.kind;
          break;
        }
      }

      if (bloqueada !== null) {
        dynamicBlocks.set(bloqueada, (dynamicBlocks.get(bloqueada) ?? 0) + 1);
        continue;
      }
      pontuadas.push({ room, score: localScore(team, room, state, ctx) });
    }

    if (pontuadas.length === 0) {
      unallocated.push({
        teamId: team.id,
        state: "EXHAUSTED_DURING_CONSTRUCTION",
        staticElimination: null,
        dynamicBlocks,
        staticCandidates: estatica.candidates.map((r) => r.id),
      });
      continue;
    }

    // Maior score; empate por `room.id` ascendente (Artigo II).
    pontuadas.sort((a, b) =>
      b.score.total !== a.score.total
        ? b.score.total - a.score.total
        : a.room.id < b.room.id
          ? -1
          : 1,
    );
    const vencedora = pontuadas[0];
    if (vencedora === undefined) continue;
    const segunda = pontuadas[1] ?? null;

    const fator = decidingFactor(vencedora.score, segunda?.score ?? null);
    const checks = buildChecks(team, vencedora.room, state, efetivas);
    const topAlternatives: RejectedAlternative[] = pontuadas.slice(1, 4).map(({ room, score }) => {
      let pior: ScoreTerm = "FIT";
      let maiorPerda = -Infinity;
      for (const termo of Object.keys(score.terms) as ScoreTerm[]) {
        const perda = vencedora.score.terms[termo] - score.terms[termo];
        if (perda > maiorPerda) {
          maiorPerda = perda;
          pior = termo;
        }
      }
      return {
        roomId: room.id,
        roomCode: room.code,
        capacity: room.capacity,
        score: Math.round(score.total * 100) / 100,
        reason: `ocupação ${porcentagem(team.size / room.capacity)}, ${FRASE_POR_TERMO[pior]}`,
      };
    });

    commit(state, team, vencedora.room);
    assignments.push({ teamId: team.id, roomId: vencedora.room.id });
    allocations.push({
      teamId: team.id,
      teamName: team.name,
      teamSize: team.size,
      sectorId: team.sectorId,
      roomId: vencedora.room.id,
      roomCode: vencedora.room.code,
      floor: vencedora.room.floor,
      capacity: vencedora.room.capacity,
      shift: team.shift,
      slots: slotsOf(team, vencedora.room),
      occupancy: team.size / vencedora.room.capacity,
      explanation: {
        summary: buildSummary(team, vencedora.room, fator, checks, segunda?.room ?? null),
        checks,
        // Conta TODAS as pontuadas, inclusive a escolhida (D-16).
        alternativesEvaluated: pontuadas.length,
        topAlternatives,
        decidingFactor: fator,
      },
    });
  }

  return { allocations, unallocated, assignments, iterations };
}
