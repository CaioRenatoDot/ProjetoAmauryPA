// Avaliadores de restrição — T-013.
//
// Um avaliador por `kind`, assinatura uniforme
// `(team, room, state, constraint) => CheckResult`.
//
// Duas regras governam este arquivo:
//
// 1. ESTÁTICO × DINÂMICO (D-07). Um avaliador estático depende só do par
//    `(equipe, sala)` e é pré-computado na Fase 0; um dinâmico depende de onde as
//    outras equipes já foram alocadas e só pode rodar durante a construção. A
//    classificação está em `CONSTRAINT_EVALUATION`, e `isStatic` a expõe para a
//    Fase 0 do algoritmo.
//
// 2. O `detail` carrega os NÚMEROS da decisão, não o enunciado da regra (RF-10).
//    "42 ≤ 45", não "capacidade suficiente". "andar 7 ∈ {7, 8, 9}", não "andar
//    permitido". O Coordenador Geral precisa conseguir CONFERIR a conta, e uma
//    frase que apenas reafirma a regra não permite conferir nada — ela pede fé.

import {
  CONSTRAINT_EVALUATION,
  SLOTS_BY_SHIFT,
  type AllocationState,
  type CheckResult,
  type Constraint,
  type ConstraintCheck,
  type ConstraintKind,
  type Room,
  type SlotShift,
  type Team,
} from "./types";

/** Identidade canônica de um slot. Usada aqui e na construção gulosa (T-015). */
export function slotKey(roomId: string, shift: SlotShift): string {
  return `${roomId}::${shift}`;
}

const APLICA_NAO = (detail: string): CheckResult => ({
  applicable: false,
  satisfied: true,
  detail,
});
const OK = (detail: string): CheckResult => ({ applicable: true, satisfied: true, detail });
const FALHA = (detail: string): CheckResult => ({
  applicable: true,
  satisfied: false,
  detail,
});

function nomeSetor(state: AllocationState, sectorId: string): string {
  return state.sectorsById.get(sectorId)?.name ?? sectorId;
}

function nomeEquipe(state: AllocationState, teamId: string): string {
  return state.teamsById.get(teamId)?.name ?? teamId;
}

const TURNO_LEGIVEL: Readonly<Record<SlotShift, string>> = {
  MORNING: "manhã",
  AFTERNOON: "tarde",
};

// ---------------------------------------------------------------------------
// Avaliadores ESTÁTICOS — dependem só de (equipe, sala)
// ---------------------------------------------------------------------------

export function minCapacity(team: Team, room: Room): CheckResult {
  return room.capacity >= team.size
    ? OK(`${team.size} ≤ ${room.capacity}`)
    : FALHA(`${team.size} > ${room.capacity}`);
}

/** Disponibilidade da sala: filtro estático implícito, sempre ativo (RN-05). */
export function roomAvailable(_team: Team, room: Room): CheckResult {
  return room.available
    ? OK(`sala ${room.code} disponível`)
    : FALHA(`sala ${room.code} está indisponível (manutenção)`);
}

export function requireResource(
  team: Team,
  room: Room,
  _state: AllocationState,
  constraint: Extract<Constraint, { kind: "REQUIRE_RESOURCE" }>,
): CheckResult {
  if (constraint.params.teamId !== team.id) {
    return APLICA_NAO(`restrição dirigida a outra equipe (${constraint.params.teamId})`);
  }
  if (team.requiredResources.length === 0) {
    return APLICA_NAO(`${team.name} não exige recursos`);
  }
  const faltando = team.requiredResources.filter((r) => !room.resources.includes(r));
  return faltando.length === 0
    ? OK(`${team.requiredResources.join(", ")} presentes na sala ${room.code}`)
    : FALHA(`sala ${room.code} não tem: ${faltando.join(", ")}`);
}

export function requireAccessibility(
  team: Team,
  room: Room,
  _state: AllocationState,
  constraint: Extract<Constraint, { kind: "REQUIRE_ACCESSIBILITY" }>,
): CheckResult {
  if (constraint.params.teamId !== team.id || !team.requiresAccessibility) {
    return APLICA_NAO(`${team.name} não exige acessibilidade`);
  }
  return room.accessible
    ? OK(`sala ${room.code} é acessível`)
    : FALHA(`sala ${room.code} não é acessível`);
}

export function allowedFloors(
  team: Team,
  room: Room,
  _state: AllocationState,
  constraint: Extract<Constraint, { kind: "ALLOWED_FLOORS" }>,
): CheckResult {
  if (constraint.params.teamId !== team.id) {
    return APLICA_NAO(`restrição dirigida a outra equipe (${constraint.params.teamId})`);
  }
  const permitidos = `{${[...constraint.params.floors].join(", ")}}`;
  return constraint.params.floors.includes(room.floor)
    ? OK(`andar ${room.floor} ∈ ${permitidos}`)
    : FALHA(`andar ${room.floor} ∉ ${permitidos}`);
}

export function roomReserved(team: Team, room: Room, state: AllocationState): CheckResult {
  if (room.reservedForSectorId === null) {
    return APLICA_NAO(`sala ${room.code} não é reservada a nenhum setor`);
  }
  const dono = nomeSetor(state, room.reservedForSectorId);
  return room.reservedForSectorId === team.sectorId
    ? OK(`sala ${room.code} é reservada a ${dono}, que é o setor de ${team.name}`)
    : FALHA(
        `sala ${room.code} é reservada a ${dono}; ` +
          `${team.name} é de ${nomeSetor(state, team.sectorId)}`,
      );
}

export function maxOccupancyRatio(
  team: Team,
  room: Room,
  _state: AllocationState,
  constraint: Extract<Constraint, { kind: "MAX_OCCUPANCY_RATIO" }>,
): CheckResult {
  const taxa = team.size / room.capacity;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const conta = `${team.size}/${room.capacity} = ${pct(taxa)}`;
  return taxa <= constraint.params.ratio
    ? OK(`${conta} ≤ ${pct(constraint.params.ratio)}`)
    : FALHA(`${conta} > ${pct(constraint.params.ratio)}`);
}

// ---------------------------------------------------------------------------
// Avaliadores DINÂMICOS — dependem do estado parcial da solução
// ---------------------------------------------------------------------------

/**
 * Um slot, uma equipe (D-01). `FULL_DAY` precisa dos dois slots da sala livres;
 * `MORNING` e `AFTERNOON`, de um só.
 *
 * Capacidade sobrando NÃO autoriza dividir o slot: duas equipes de 10 numa sala
 * de 30 continuam sendo conflito, não otimização.
 */
export function noTimeConflict(team: Team, room: Room, state: AllocationState): CheckResult {
  const exigidos = SLOTS_BY_SHIFT[team.shift];
  const ocupados = exigidos
    .map((s) => ({ turno: s, teamId: state.occupiedSlots.get(slotKey(room.id, s)) }))
    .filter((o): o is { turno: SlotShift; teamId: string } => o.teamId !== undefined);

  if (ocupados.length === 0) {
    const lista = exigidos.map((s) => TURNO_LEGIVEL[s]).join(" e ");
    return OK(`slot(s) de ${lista} da sala ${room.code} livres`);
  }
  const descricao = ocupados
    .map((o) => `${TURNO_LEGIVEL[o.turno]} ocupada por ${nomeEquipe(state, o.teamId)}`)
    .join("; ");
  return FALHA(`sala ${room.code}: ${descricao}`);
}

/**
 * Dois setores não compartilham andar.
 *
 * SIMETRIA. O veredito não pode depender de qual setor foi alocado primeiro: se
 * Jurídico no andar 6 bloqueia Comercial, então Comercial no andar 6 bloqueia
 * Jurídico. Por isso o avaliador não olha a posição do setor da equipe dentro de
 * `params.sectorIds` — ele identifica O OUTRO setor do par e pergunta se ele já
 * ocupa este andar. Escrever `sectorIds[0] === team.sectorId ? ... : não se
 * aplica` produziria a assimetria clássica, e ela reapareceria só na T-022 como
 * falha de MR-03 num cenário de 85 equipes.
 */
export function sectorSeparation(
  team: Team,
  room: Room,
  state: AllocationState,
  constraint: Extract<Constraint, { kind: "SECTOR_SEPARATION" }>,
): CheckResult {
  const [a, b] = constraint.params.sectorIds;
  if (team.sectorId !== a && team.sectorId !== b) {
    return APLICA_NAO(
      `separação entre ${nomeSetor(state, a)} e ${nomeSetor(state, b)}; ` +
        `${team.name} é de ${nomeSetor(state, team.sectorId)}`,
    );
  }
  const outro = team.sectorId === a ? b : a;
  const andaresDoOutro = state.floorsBySector.get(outro) ?? new Set<number>();

  if (!andaresDoOutro.has(room.floor)) {
    return OK(`andar ${room.floor} não tem equipes de ${nomeSetor(state, outro)}`);
  }
  const vizinha = [...state.floorByTeam.entries()].find(
    ([teamId, andar]) => andar === room.floor && state.teamsById.get(teamId)?.sectorId === outro,
  );
  const quem = vizinha ? ` (${nomeEquipe(state, vizinha[0])})` : "";
  return FALHA(
    `andar ${room.floor} já tem ${nomeSetor(state, outro)}${quem}; ` +
      `separação ${nomeSetor(state, a)} × ${nomeSetor(state, b)} ativa`,
  );
}

/**
 * Duas equipes no mesmo andar ou em andares adjacentes. SOFT: quando não é
 * atendida, a alocação acontece assim mesmo e o check vira `NOT_MET` (D-27).
 *
 * `NOT_APPLICABLE` aqui significa uma coisa só: a parceira ainda não foi alocada,
 * então não há distância a medir. Não é desculpa para omitir a violação — se ela
 * está alocada e longe, o veredito é insatisfeito.
 */
export function teamProximity(
  team: Team,
  room: Room,
  state: AllocationState,
  constraint: Extract<Constraint, { kind: "TEAM_PROXIMITY" }>,
): CheckResult {
  const [a, b] = constraint.params.teamIds;
  if (team.id !== a && team.id !== b) {
    return APLICA_NAO(`proximidade entre ${nomeEquipe(state, a)} e ${nomeEquipe(state, b)}`);
  }
  const parceiraId = team.id === a ? b : a;
  const andarParceira = state.floorByTeam.get(parceiraId);
  const parceira = nomeEquipe(state, parceiraId);

  if (andarParceira === undefined) {
    return APLICA_NAO(`${parceira} ainda não foi alocada`);
  }
  const distancia = Math.abs(room.floor - andarParceira);
  if (distancia === 0) return OK(`${parceira} no andar ${andarParceira} (mesmo andar)`);
  if (distancia === 1) return OK(`${parceira} no andar ${andarParceira} (andar adjacente)`);
  return FALHA(`${parceira} está no andar ${andarParceira}; diferença de ${distancia} andares`);
}

// ---------------------------------------------------------------------------
// Despacho
// ---------------------------------------------------------------------------

/**
 * Ponto único de despacho. O `switch` sobre `constraint.kind` estreita o tipo em
 * cada ramo, então cada avaliador recebe exatamente a variante de `params` que
 * espera — sem cast.
 *
 * O `never` no final é o que garante COBERTURA POR CONSTRUÇÃO: acrescentar um
 * `kind` a `CONSTRAINT_KINDS` sem tratá-lo aqui deixa de compilar. Sem isso, o
 * modo de falha seria o pior possível: a restrição nova viraria "inexistente" em
 * silêncio, e o motor produziria alocações que parecem válidas.
 */
export function evaluate(
  constraint: Constraint,
  team: Team,
  room: Room,
  state: AllocationState,
): CheckResult {
  switch (constraint.kind) {
    case "MIN_CAPACITY":
      return minCapacity(team, room);
    case "NO_TIME_CONFLICT":
      return noTimeConflict(team, room, state);
    case "REQUIRE_RESOURCE":
      return requireResource(team, room, state, constraint);
    case "REQUIRE_ACCESSIBILITY":
      return requireAccessibility(team, room, state, constraint);
    case "ALLOWED_FLOORS":
      return allowedFloors(team, room, state, constraint);
    case "ROOM_RESERVED":
      return roomReserved(team, room, state);
    case "SECTOR_SEPARATION":
      return sectorSeparation(team, room, state, constraint);
    case "TEAM_PROXIMITY":
      return teamProximity(team, room, state, constraint);
    case "MAX_OCCUPANCY_RATIO":
      return maxOccupancyRatio(team, room, state, constraint);
    default: {
      const naoTratado: never = constraint;
      throw new Error(
        `Restrição sem avaliador: ${JSON.stringify(naoTratado)}. ` +
          "Todo kind precisa de avaliador — tratar como inexistente produziria " +
          "alocação aparentemente válida.",
      );
    }
  }
}

/**
 * Traduz o veredito para a justificativa (D-27). Único lugar onde a regra
 * "`NOT_MET` só existe em SOFT" é aplicada — a mesma que `constraintCheckSchema`
 * verifica na saída.
 *
 * Devolve `null` quando a restrição é HARD e insatisfeita: nesse caso não há
 * justificativa a dar, porque a sala foi filtrada e a alocação não existe
 * (Artigo III).
 */
export function toConstraintCheck(
  constraint: Constraint,
  resultado: CheckResult,
): ConstraintCheck | null {
  if (!resultado.applicable) {
    return {
      constraint: constraint.kind,
      severity: constraint.severity,
      status: "NOT_APPLICABLE",
      detail: resultado.detail,
    };
  }
  if (resultado.satisfied) {
    return {
      constraint: constraint.kind,
      severity: constraint.severity,
      status: "PASS",
      detail: resultado.detail,
    };
  }
  if (constraint.severity === "HARD") return null;
  return {
    constraint: constraint.kind,
    severity: "SOFT",
    status: "NOT_MET",
    detail: resultado.detail,
  };
}

/** `true` se a restrição, insatisfeita, elimina a sala da lista de candidatas. */
export function isBlocking(constraint: Constraint, resultado: CheckResult): boolean {
  return constraint.severity === "HARD" && resultado.applicable && !resultado.satisfied;
}

/** Restrições avaliáveis na Fase 0, sem estado (D-07). */
export function isStatic(kind: ConstraintKind): boolean {
  return CONSTRAINT_EVALUATION[kind] === "STATIC";
}

/** Restrições que nascem dos campos da equipe, não de uma linha de `Constraint` (D-28). */
const DERIVADAS_DA_EQUIPE: readonly ConstraintKind[] = [
  "REQUIRE_RESOURCE",
  "REQUIRE_ACCESSIBILITY",
];

/** Restrições implícitas, sempre ativas, que não dependem de campo da equipe. */
const IMPLICITAS_GLOBAIS: readonly ConstraintKind[] = ["MIN_CAPACITY", "NO_TIME_CONFLICT"];

function implicita(kind: ConstraintKind, params: Constraint["params"]): Constraint {
  return { id: `implicit:${kind}`, kind, severity: "HARD", active: true, params } as Constraint;
}

/**
 * Restrições que de fato incidem sobre uma equipe (D-28).
 *
 * `MIN_CAPACITY`, `NO_TIME_CONFLICT`, `REQUIRE_RESOURCE` e `REQUIRE_ACCESSIBILITY`
 * são **implícitas e sempre ativas**: nascem dos campos do domínio (`team.size`,
 * `team.shift`, `team.requiredResources`, `team.requiresAccessibility`), não de
 * uma linha de `Constraint`.
 *
 * A linha correspondente existe para o caminho inverso: com `active: false`, ela
 * **desliga** a exigência daquela equipe (RF-04). Uma linha com `active: true` é
 * redundante e não muda nada.
 *
 * A leitura anterior — exigência só existe se houver linha — deixava
 * `requiredResources` sem efeito em 43 das 45 equipes do seed e permitia alocar
 * uma equipe que exige acessibilidade numa sala não acessível. Um campo que não
 * age é pior que um campo ausente: aparenta proteção.
 */
export function effectiveConstraints(team: Team, todas: readonly Constraint[]): Constraint[] {
  const desligada = (kind: "REQUIRE_RESOURCE" | "REQUIRE_ACCESSIBILITY"): boolean =>
    todas.some((c) => c.kind === kind && !c.active && c.params.teamId === team.id);

  const efetivas: Constraint[] = [implicita("MIN_CAPACITY", {}), implicita("NO_TIME_CONFLICT", {})];

  if (team.requiredResources.length > 0 && !desligada("REQUIRE_RESOURCE")) {
    efetivas.push(implicita("REQUIRE_RESOURCE", { teamId: team.id }));
  }
  if (team.requiresAccessibility && !desligada("REQUIRE_ACCESSIBILITY")) {
    efetivas.push(implicita("REQUIRE_ACCESSIBILITY", { teamId: team.id }));
  }

  for (const c of todas) {
    if (!c.active) continue;
    if (IMPLICITAS_GLOBAIS.includes(c.kind)) continue;
    if (DERIVADAS_DA_EQUIPE.includes(c.kind)) continue;
    efetivas.push(c);
  }
  return efetivas;
}
