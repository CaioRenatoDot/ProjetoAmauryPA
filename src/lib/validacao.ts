import {
  effectiveConstraints,
  evaluate,
  isBlocking,
  toConstraintCheck,
} from "@/engine/constraints";
import { slotKey } from "@/engine/constraints";
import { SLOTS_BY_SHIFT } from "@/engine/types";
import type {
  AllocationInput,
  AllocationResult,
  AllocationState,
  ConstraintCheck,
  HardViolation,
} from "@/engine/types";

// Revalidação de uma atribuição manual — RF-15.
//
// Usa os MESMOS avaliadores do motor. Reimplementar as regras aqui seria criar
// um segundo conjunto de verdades que divergiria da primeira na primeira
// mudança de spec — e a tela passaria a aprovar o que o motor recusa.

export interface Revalidacao {
  readonly checks: readonly ConstraintCheck[];
  readonly hardViolations: readonly HardViolation[];
  readonly violaRestricaoRigida: boolean;
}

/** Reconstrói o estado a partir de um resultado persistido, ignorando a equipe movida. */
export function estadoDoResultado(
  input: AllocationInput,
  resultado: AllocationResult,
  ignorarTeamId?: string,
): AllocationState {
  const teamsById = new Map(input.teams.map((t) => [t.id, t]));
  const roomsById = new Map(input.rooms.map((r) => [r.id, r]));
  const occupiedSlots = new Map<string, string>();
  const floorsBySector = new Map<string, Set<number>>();
  const floorByTeam = new Map<string, number>();

  for (const a of resultado.allocations) {
    if (a.teamId === ignorarTeamId) continue;
    const team = teamsById.get(a.teamId);
    const room = roomsById.get(a.roomId);
    if (team === undefined || room === undefined) continue;
    for (const shift of SLOTS_BY_SHIFT[team.shift]) {
      occupiedSlots.set(slotKey(room.id, shift), team.id);
    }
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
 * Verifica uma atribuição `(equipe, sala)` contra todas as restrições efetivas.
 *
 * NÃO decide se a operação prossegue — só relata. Quem decide é o humano
 * (Artigo VI): a rota de sobrescrita usa `violaRestricaoRigida` para EXIGIR
 * justificativa e MARCAR o registro, nunca para bloquear.
 */
export function revalidar(
  input: AllocationInput,
  state: AllocationState,
  teamId: string,
  roomId: string,
): Revalidacao {
  const team = input.teams.find((t) => t.id === teamId);
  const room = input.rooms.find((r) => r.id === roomId);
  if (team === undefined) throw new Error(`Equipe ${teamId} não existe.`);
  if (room === undefined) throw new Error(`Sala ${roomId} não existe.`);

  const checks: ConstraintCheck[] = [];
  const hardViolations: HardViolation[] = [];

  if (!room.available) {
    hardViolations.push({
      teamId,
      roomId,
      constraint: "MIN_CAPACITY",
      detail: `Sala ${room.code} está indisponível (manutenção).`,
    });
  }

  for (const c of effectiveConstraints(team, input.constraints)) {
    const resultado = evaluate(c, team, room, state);
    const check = toConstraintCheck(c, resultado);
    if (check !== null && check.status !== "NOT_APPLICABLE") checks.push(check);
    if (isBlocking(c, resultado)) {
      hardViolations.push({ teamId, roomId, constraint: c.kind, detail: resultado.detail });
    }
  }

  return { checks, hardViolations, violaRestricaoRigida: hardViolations.length > 0 };
}
