import { createHash } from "node:crypto";
import { allocationInputSchema } from "@/engine/schema";
import type { AllocationInput, Constraint, Room, Sector, Team } from "@/engine/types";
import type {
  ConstraintModel as ConstraintRow,
  RoomModel as RoomRow,
  SectorModel as SectorRow,
  TeamModel as TeamRow,
} from "@/generated/prisma/models";

// Fronteira entre o banco e o motor — T-030.
//
// Este é o ÚNICO arquivo do projeto que conhece os dois lados. O motor declara
// seus próprios tipos (Artigo I, D-28) e o Prisma declara os dele; a duplicação
// é intencional, e é aqui que ela se paga: uma coluna renomeada numa migração
// quebra este arquivo, e só este.
//
// O SQLite não tem enums nem listas, então tudo isso chega como String. A
// validação Zod na saída de `toAllocationInput` é o que impede um valor inválido
// no banco de virar um enum inválido dentro do motor.

function parseLista(json: string, campo: string, id: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    throw new Error(`Campo ${campo} de ${id} não é JSON válido: ${json}`);
  }
}

export function toRoom(row: RoomRow): Room {
  return {
    id: row.id,
    code: row.code,
    floor: row.floor,
    capacity: row.capacity,
    type: row.type as Room["type"],
    resources: parseLista(row.resources, "resources", row.id) as Room["resources"],
    accessible: row.accessible,
    available: row.available,
    reservedForSectorId: row.reservedForSectorId,
  };
}

export function toSector(row: SectorRow): Sector {
  return { id: row.id, name: row.name, headcount: row.headcount };
}

export function toTeam(row: TeamRow): Team {
  return {
    id: row.id,
    sectorId: row.sectorId,
    name: row.name,
    size: row.size,
    shift: row.shift as Team["shift"],
    requiredResources: parseLista(
      row.requiredResources,
      "requiredResources",
      row.id,
    ) as Team["requiredResources"],
    requiresAccessibility: row.requiresAccessibility,
    preferredFloor: row.preferredFloor,
    priority: row.priority,
  };
}

export function toConstraint(row: ConstraintRow): Constraint {
  return {
    id: row.id,
    kind: row.kind,
    severity: row.severity,
    active: row.active,
    params: parseLista(row.params, "params", row.id),
  } as Constraint;
}

export interface Linhas {
  readonly rooms: readonly RoomRow[];
  readonly sectors: readonly SectorRow[];
  readonly teams: readonly TeamRow[];
  readonly constraints: readonly ConstraintRow[];
}

/**
 * Converte as linhas do banco na entrada do motor e VALIDA.
 *
 * A validação não é redundante com o schema do Prisma: o banco guarda `type`,
 * `shift` e `kind` como String livre, porque o SQLite não tem enums. Sem o Zod
 * aqui, um `shift: "NOITE"` inserido à mão viraria um valor fora do enum dentro
 * do motor, e o erro apareceria longe da causa.
 */
export function toAllocationInput(linhas: Linhas): AllocationInput {
  return allocationInputSchema.parse({
    rooms: linhas.rooms.map(toRoom),
    sectors: linhas.sectors.map(toSector),
    teams: linhas.teams.map(toTeam),
    constraints: linhas.constraints.map(toConstraint),
  });
}

/**
 * Normaliza o objeto para serialização estável: chaves em ordem alfabética,
 * arrays ordenados por `id`.
 *
 * É o que torna o `inputHash` comparável (RF-24). Sem ordenar as chaves,
 * `{a:1,b:2}` e `{b:2,a:1}` — o mesmo dado — produziriam hashes diferentes, e a
 * pergunta "estas duas execuções partiram dos mesmos dados?" ficaria sem
 * resposta confiável.
 */
function normalizar(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(normalizar);
  if (valor !== null && typeof valor === "object") {
    const entradas = Object.entries(valor as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return Object.fromEntries(entradas.map(([k, v]) => [k, normalizar(v)]));
  }
  return valor;
}

/**
 * SHA-256 do snapshot de entrada normalizado (RF-24, AC-08).
 *
 * Duas execuções sobre os mesmos dados produzem o mesmo hash, independentemente
 * da ordem em que as linhas voltaram do banco — que é justamente o que permite
 * ao Coordenador Geral verificar que dois runs partiram da mesma realidade.
 */
export function inputHash(input: AllocationInput): string {
  const ordenado = {
    rooms: [...input.rooms].sort((a, b) => (a.id < b.id ? -1 : 1)),
    sectors: [...input.sectors].sort((a, b) => (a.id < b.id ? -1 : 1)),
    teams: [...input.teams].sort((a, b) => (a.id < b.id ? -1 : 1)),
    constraints: [...input.constraints].sort((a, b) => (a.id < b.id ? -1 : 1)),
  };
  return createHash("sha256")
    .update(JSON.stringify(normalizar(ordenado)))
    .digest("hex");
}
