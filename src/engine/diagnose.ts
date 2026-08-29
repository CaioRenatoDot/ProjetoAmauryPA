// Diagnóstico das exceções — T-016.
//
// Artigo IV: nenhuma equipe some. Toda equipe não alocada sai daqui com código
// de motivo, causa legível e encaminhamento COMPUTADO — nunca texto genérico.
// "Não foi possível alocar" não é diagnóstico, é desistência com pontuação.

import { staticFeasibility, type UnallocatedDraft } from "./greedy";
import {
  REASON_CODES_BY_STATE,
  type AllocationInput,
  type AllocationState,
  type Constraint,
  type ConstraintKind,
  type Relaxation,
  type Room,
  type Team,
  type UnallocatedTeam,
} from "./types";

/**
 * Filtro estático → código de motivo. A ordem de `ORDEM_FILTROS_ESTATICOS` na
 * construção e a de `REASON_CODES_BY_STATE.INFEASIBLE_FROM_START` são a mesma:
 * o motivo reportado é o do PRIMEIRO filtro que zerou o conjunto.
 */
const MOTIVO_POR_FILTRO: Readonly<Partial<Record<ConstraintKind, UnallocatedTeam["reasonCode"]>>> =
  {
    MIN_CAPACITY: "NO_ROOM_WITH_SUFFICIENT_CAPACITY",
    REQUIRE_RESOURCE: "NO_ROOM_WITH_REQUIRED_RESOURCES",
    REQUIRE_ACCESSIBILITY: "NO_ACCESSIBLE_ROOM",
    ALLOWED_FLOORS: "FLOOR_RESTRICTION_TOO_NARROW",
    ROOM_RESERVED: "BLOCKED_BY_SECTOR_RESERVATION",
  };

/**
 * Entre os bloqueios dinâmicos, `SECTOR_SEPARATION` tem precedência sobre
 * `NO_TIME_CONFLICT`, mesmo quando aparece menos vezes.
 *
 * Não é contagem, é honestidade: se ao menos uma sala estava LIVRE e foi barrada
 * pela separação de setores, dizer "todas as candidatas estavam ocupadas" seria
 * falso — e mandaria o Coordenador Geral procurar espaço que existe. A separação
 * também é a única das duas sobre a qual ele pode agir diretamente.
 */
function motivoDinamico(
  blocks: ReadonlyMap<ConstraintKind, number>,
): UnallocatedTeam["reasonCode"] {
  return (blocks.get("SECTOR_SEPARATION") ?? 0) > 0
    ? "BLOCKED_BY_SECTOR_SEPARATION"
    : "ALL_CANDIDATES_OCCUPIED_IN_SHIFT";
}

/** Desliga uma restrição para uma equipe e devolve a entrada modificada. */
function semRestricao(input: AllocationInput, team: Team, alvo: Constraint): AllocationInput {
  // As duas derivadas dos campos da equipe (D-28) não se desligam apagando
  // linha: desligam-se ACRESCENTANDO uma linha inativa, que é o mecanismo de RF-04.
  if (alvo.kind === "REQUIRE_RESOURCE" || alvo.kind === "REQUIRE_ACCESSIBILITY") {
    return {
      ...input,
      constraints: [
        ...input.constraints,
        {
          id: `relax:${alvo.kind}`,
          kind: alvo.kind,
          severity: "HARD",
          active: false,
          params: { teamId: team.id },
        },
      ],
    };
  }
  return {
    ...input,
    constraints: input.constraints.map((c) => (c.id === alvo.id ? { ...c, active: false } : c)),
  };
}

/**
 * Encaminhamento computado (RF-13): desativa uma restrição por vez e mede
 * quantas salas cada relaxamento liberaria. É o que transforma "não deu" em
 * "desativar a restrição de andar liberaria 4 salas".
 */
function calcularRelaxamentos(
  team: Team,
  input: AllocationInput,
  state: AllocationState,
  base: number,
): Relaxation[] {
  const candidatas: Constraint[] = [];

  // As implícitas derivadas da equipe entram como candidatas a relaxamento
  // mesmo sem linha própria — são justamente as que mais bloqueiam.
  if (team.requiredResources.length > 0) {
    candidatas.push({
      id: "implicit:REQUIRE_RESOURCE",
      kind: "REQUIRE_RESOURCE",
      severity: "HARD",
      active: true,
      params: { teamId: team.id },
    });
  }
  if (team.requiresAccessibility) {
    candidatas.push({
      id: "implicit:REQUIRE_ACCESSIBILITY",
      kind: "REQUIRE_ACCESSIBILITY",
      severity: "HARD",
      active: true,
      params: { teamId: team.id },
    });
  }
  for (const c of input.constraints) {
    if (!c.active || c.severity !== "HARD") continue;
    if (c.kind === "MIN_CAPACITY" || c.kind === "NO_TIME_CONFLICT") continue;
    if (c.kind === "REQUIRE_RESOURCE" || c.kind === "REQUIRE_ACCESSIBILITY") continue;
    candidatas.push(c);
  }

  const relaxamentos: Relaxation[] = [];
  for (const alvo of candidatas) {
    const semEla = staticFeasibility(team, semRestricao(input, team, alvo), state);
    const liberadas = semEla.candidates.length - base;
    if (liberadas <= 0) continue;
    relaxamentos.push({
      constraintId: alvo.id,
      kind: alvo.kind,
      roomsUnlocked: liberadas,
      description:
        `desativar ${alvo.kind} para ${team.name} liberaria ` +
        `${liberadas} sala${liberadas === 1 ? "" : "s"} compatível${liberadas === 1 ? "" : "eis"}`,
    });
  }
  return relaxamentos.sort((a, b) =>
    b.roomsUnlocked !== a.roomsUnlocked
      ? b.roomsUnlocked - a.roomsUnlocked
      : a.constraintId < b.constraintId
        ? -1
        : 1,
  );
}

function maiorSala(rooms: readonly Room[]): Room | null {
  return rooms
    .filter((r) => r.available)
    .reduce<Room | null>(
      (maior, r) => (maior === null || r.capacity > maior.capacity ? r : maior),
      null,
    );
}

function causaEstatica(
  team: Team,
  reasonCode: UnallocatedTeam["reasonCode"],
  input: AllocationInput,
): string {
  const maior = maiorSala(input.rooms);
  switch (reasonCode) {
    case "NO_ROOM_WITH_SUFFICIENT_CAPACITY":
      return maior === null
        ? "Não há nenhuma sala disponível no prédio."
        : `Maior capacidade disponível: ${maior.capacity} (sala ${maior.code}).`;
    case "NO_ROOM_WITH_REQUIRED_RESOURCES":
      return `Nenhuma sala reúne ${team.requiredResources.join(" + ")}.`;
    case "NO_ACCESSIBLE_ROOM": {
      const acessiveis = input.rooms.filter((r) => r.available && r.accessible);
      const maiorAcessivel = maiorSala(acessiveis);
      return maiorAcessivel === null
        ? "Nenhuma sala acessível disponível."
        : `Maior sala acessível: ${maiorAcessivel.capacity} lugares (sala ${maiorAcessivel.code}), ` +
            `abaixo das ${team.size} pessoas da equipe.`;
    }
    case "FLOOR_RESTRICTION_TOO_NARROW":
      return `Os andares permitidos não têm sala com ${team.size} lugares.`;
    case "BLOCKED_BY_SECTOR_RESERVATION":
      return "As salas compatíveis estão reservadas a outro setor.";
    default:
      return "Sem candidatas após os filtros estáticos.";
  }
}

function sugestao(
  team: Team,
  reasonCode: UnallocatedTeam["reasonCode"],
  relaxamentos: readonly Relaxation[],
  input: AllocationInput,
): string {
  // Quando existe relaxamento que resolve, ele é o encaminhamento — é a ação
  // que o Coordenador Geral pode tomar hoje, com o efeito já medido.
  const melhor = relaxamentos[0];
  if (melhor !== undefined) {
    return `${melhor.description}. Avalie se a exigência ainda se justifica.`;
  }

  // Nenhum relaxamento resolve: resta mudar o problema, não a regra.
  const maior = maiorSala(input.rooms);
  if (reasonCode === "NO_ROOM_WITH_SUFFICIENT_CAPACITY" && maior !== null) {
    const partes = Math.ceil(team.size / maior.capacity);
    return (
      `Nenhum relaxamento resolve: o prédio não tem sala para ${team.size} pessoas. ` +
      `Dividir em ${partes} subequipes de até ${maior.capacity} pessoas, ` +
      `ou usar a sala ${maior.code} em dois turnos.`
    );
  }
  if (reasonCode === "BLOCKED_BY_SECTOR_SEPARATION") {
    return (
      `Salas compatíveis estavam livres, mas em andar já ocupado por setor separado. ` +
      `Rever a separação de setores, ou elevar a prioridade de ${team.name} para que ela escolha antes.`
    );
  }
  if (reasonCode === "ALL_CANDIDATES_OCCUPIED_IN_SHIFT") {
    return (
      `Todas as salas compatíveis já estavam ocupadas no turno. ` +
      `Elevar a prioridade de ${team.name}, mudar o turno, ou liberar sala equivalente.`
    );
  }
  return `Nenhum relaxamento isolado resolve. Reavaliar os requisitos de ${team.name}.`;
}

/**
 * Transforma o rascunho da construção em exceção completa (RF-12, RF-13).
 *
 * A coerência entre `state` e `reasonCode` é garantida por construção: o código
 * sai de `MOTIVO_POR_FILTRO` quando o estado é estático e de `motivoDinamico`
 * quando é dinâmico. INV-06 e o schema cobram o mesmo (D-07).
 */
export function diagnose(
  draft: UnallocatedDraft,
  input: AllocationInput,
  state: AllocationState,
): UnallocatedTeam {
  const team = input.teams.find((t) => t.id === draft.teamId);
  if (team === undefined) throw new Error(`Diagnóstico de equipe inexistente: ${draft.teamId}`);

  const estatico = draft.state === "INFEASIBLE_FROM_START";
  const reasonCode = estatico
    ? (MOTIVO_POR_FILTRO[draft.staticElimination ?? "MIN_CAPACITY"] ??
      "NO_ROOM_WITH_SUFFICIENT_CAPACITY")
    : motivoDinamico(draft.dynamicBlocks);

  const base = estatico ? 0 : draft.staticCandidates.length;
  const relaxamentos = estatico ? calcularRelaxamentos(team, input, state, base) : [];

  const cause = estatico
    ? causaEstatica(team, reasonCode, input)
    : reasonCode === "BLOCKED_BY_SECTOR_SEPARATION"
      ? `${draft.staticCandidates.length} sala(s) compatível(eis), mas o andar já é de setor separado.`
      : `As ${draft.staticCandidates.length} sala(s) compatível(eis) já estavam ocupadas no turno.`;

  const reason = estatico
    ? `${team.name} não tem nenhuma sala compatível no prédio.`
    : `${team.name} tinha salas compatíveis, mas perdeu a disputa por espaço.`;

  return {
    teamId: team.id,
    teamName: team.name,
    sectorId: team.sectorId,
    size: team.size,
    state: draft.state,
    reasonCode,
    reason,
    unmetConstraint: estatico ? draft.staticElimination : motivoNaoAtendido(reasonCode),
    cause,
    suggestion: sugestao(team, reasonCode, relaxamentos, input),
    relaxations: relaxamentos,
  };
}

function motivoNaoAtendido(reasonCode: UnallocatedTeam["reasonCode"]): ConstraintKind | null {
  return reasonCode === "BLOCKED_BY_SECTOR_SEPARATION"
    ? "SECTOR_SEPARATION"
    : reasonCode === "ALL_CANDIDATES_OCCUPIED_IN_SHIFT"
      ? "NO_TIME_CONFLICT"
      : null;
}

/** Todo `reasonCode` pertence ao estado declarado — checagem barata de INV-06. */
export function reasonCodeCoerente(u: UnallocatedTeam): boolean {
  return REASON_CODES_BY_STATE[u.state].includes(u.reasonCode);
}
