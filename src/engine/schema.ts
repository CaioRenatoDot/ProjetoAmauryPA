// Schemas Zod do motor — T-011.
//
// Servem a dois propósitos distintos:
//   1. VALIDAR A SAÍDA antes de o motor retornar (AC-03). Uma alocação sem
//      justificativa, ou com `alternativesEvaluated: 0`, é dado inválido e precisa
//      falhar aqui — não chegar à tela.
//   2. VALIDAR A ENTRADA na fronteira, incluindo os pesos (D-15).
//
// Cada schema é fixado ao tipo correspondente com `satisfies z.ZodType<T>`. Isso
// não é decoração: sem a âncora, `types.ts` e `schema.ts` divergiriam em silêncio —
// alguém acrescenta um campo ao tipo, esquece o schema, e a validação passa a
// aprovar um objeto incompleto. Com a âncora, a divergência é erro de compilação.

import { z } from "zod";
import {
  CHECK_STATUSES,
  CONSTRAINT_KINDS,
  DECIDING_FACTORS,
  INFEASIBILITY_STATES,
  REASON_CODES,
  REASON_CODES_BY_STATE,
  ROOM_RESOURCES,
  ROOM_TYPES,
  SELECTION_NOTES,
  SEVERITIES,
  SHIFTS,
  SLOT_SHIFTS,
  STRATEGIES,
  type Allocation,
  type AllocationInput,
  type AllocationResult,
  type Constraint,
  type ConstraintCheck,
  type Explanation,
  type Room,
  type Sector,
  type Slot,
  type Team,
  type UnallocatedTeam,
  type Weights,
} from "./types";

// ---------------------------------------------------------------------------
// Primitivos
// ---------------------------------------------------------------------------

const inteiroPositivo = z.int().positive();
const andar = z.int().min(1).max(9);
const proporcao = z.number().min(0).max(1);
const idNaoVazio = z.string().min(1);

export const roomTypeSchema = z.enum(ROOM_TYPES);
export const roomResourceSchema = z.enum(ROOM_RESOURCES);
export const shiftSchema = z.enum(SHIFTS);
export const slotShiftSchema = z.enum(SLOT_SHIFTS);
export const constraintKindSchema = z.enum(CONSTRAINT_KINDS);
export const severitySchema = z.enum(SEVERITIES);
export const strategySchema = z.enum(STRATEGIES);
export const reasonCodeSchema = z.enum(REASON_CODES);
export const infeasibilityStateSchema = z.enum(INFEASIBILITY_STATES);
export const decidingFactorSchema = z.enum(DECIDING_FACTORS);
export const selectionNoteSchema = z.enum(SELECTION_NOTES);

// ---------------------------------------------------------------------------
// Entrada
// ---------------------------------------------------------------------------

export const roomSchema = z.object({
  id: idNaoVazio,
  code: idNaoVazio,
  floor: andar,
  capacity: inteiroPositivo,
  type: roomTypeSchema,
  resources: z.array(roomResourceSchema).readonly(),
  accessible: z.boolean(),
  available: z.boolean(),
  reservedForSectorId: z.string().min(1).nullable(),
}) satisfies z.ZodType<Room>;

export const sectorSchema = z.object({
  id: idNaoVazio,
  name: idNaoVazio,
  headcount: z.int().nonnegative(),
}) satisfies z.ZodType<Sector>;

export const teamSchema = z.object({
  id: idNaoVazio,
  sectorId: idNaoVazio,
  name: idNaoVazio,
  size: inteiroPositivo,
  shift: shiftSchema,
  requiredResources: z.array(roomResourceSchema).readonly(),
  requiresAccessibility: z.boolean(),
  preferredFloor: andar.nullable(),
  priority: z.int().min(1).max(5),
}) satisfies z.ZodType<Team>;

const base = { id: idNaoVazio, severity: severitySchema, active: z.boolean() };
const semParams = z.object({}).strict();

// União discriminada por `kind`: cada tipo de restrição só aceita a forma de
// `params` que faz sentido para ele. Um `SECTOR_SEPARATION` com `{ teamId }`
// é rejeitado na fronteira, não descoberto por `undefined` dentro do avaliador.
export const constraintSchema = z.discriminatedUnion("kind", [
  z.object({ ...base, kind: z.literal("MIN_CAPACITY"), params: semParams }),
  z.object({ ...base, kind: z.literal("NO_TIME_CONFLICT"), params: semParams }),
  z.object({ ...base, kind: z.literal("ROOM_RESERVED"), params: semParams }),
  z.object({
    ...base,
    kind: z.literal("REQUIRE_RESOURCE"),
    params: z.object({ teamId: idNaoVazio }),
  }),
  z.object({
    ...base,
    kind: z.literal("REQUIRE_ACCESSIBILITY"),
    params: z.object({ teamId: idNaoVazio }),
  }),
  z.object({
    ...base,
    kind: z.literal("ALLOWED_FLOORS"),
    params: z.object({ teamId: idNaoVazio, floors: z.array(andar).min(1).readonly() }),
  }),
  z.object({
    ...base,
    kind: z.literal("SECTOR_SEPARATION"),
    params: z.object({ sectorIds: z.tuple([idNaoVazio, idNaoVazio]).readonly() }),
  }),
  z.object({
    ...base,
    kind: z.literal("TEAM_PROXIMITY"),
    params: z.object({ teamIds: z.tuple([idNaoVazio, idNaoVazio]).readonly() }),
  }),
  z.object({
    ...base,
    kind: z.literal("MAX_OCCUPANCY_RATIO"),
    params: z.object({ ratio: z.number().positive().max(1) }),
  }),
]) satisfies z.ZodType<Constraint>;

export const allocationInputSchema = z.object({
  rooms: z.array(roomSchema).readonly(),
  sectors: z.array(sectorSchema).readonly(),
  teams: z.array(teamSchema).readonly(),
  constraints: z.array(constraintSchema).readonly(),
}) satisfies z.ZodType<AllocationInput>;

// ---------------------------------------------------------------------------
// Pesos (D-15)
// ---------------------------------------------------------------------------

const TOLERANCIA_SOMA = 1e-6;

/**
 * Os pesos precisam somar 1: é isso que mantém `J` dentro de 0–100 e, com ele,
 * a interpretação de "nota de 0 a 100" que o Coordenador Geral lê na tela.
 * A tolerância existe porque somar float exato é ilusão — 0.4 + 0.3 + 0.15 +
 * 0.1 + 0.05 não dá exatamente 1 em ponto flutuante.
 */
export const weightsSchema = z
  .object({
    A: proporcao,
    O: proporcao,
    P: proporcao,
    S: proporcao,
    C: proporcao,
  })
  .superRefine((w, ctx) => {
    const soma = w.A + w.O + w.P + w.S + w.C;
    if (Math.abs(soma - 1) > TOLERANCIA_SOMA) {
      ctx.addIssue({
        code: "custom",
        message:
          `Os pesos de J precisam somar 1 (± ${TOLERANCIA_SOMA}), mas somam ${soma}. ` +
          "Sem isso J sai da faixa 0–100 e INV-08 quebra.",
      });
    }
  }) satisfies z.ZodType<Weights>;

// ---------------------------------------------------------------------------
// Saída
// ---------------------------------------------------------------------------

export const slotSchema = z.object({
  roomId: idNaoVazio,
  shift: slotShiftSchema,
}) satisfies z.ZodType<Slot>;

export const checkStatusSchema = z.enum(CHECK_STATUSES);

/**
 * O ponto em que a explicabilidade deixa de poder mentir (D-27).
 *
 * `NOT_MET` registra uma restrição SOFT que a alocação sacrificou — sem esse
 * status, uma `TEAM_PROXIMITY` quebrada só teria dois destinos, ambos falsos:
 * virar `NOT_APPLICABLE`, afirmando que não se aplicava, ou sumir da lista,
 * deixando o Coordenador Geral ler "tudo atendido" numa alocação que quebrou o
 * que o setor pediu.
 *
 * O `superRefine` fecha o outro lado: `NOT_MET` em restrição `HARD` é
 * impossível por schema, então o Artigo III continua inviolável. Uma alocação
 * não consegue afirmar conformidade que não tem, nem confessar violação que não
 * poderia ter cometido.
 */
export const constraintCheckSchema = z
  .object({
    constraint: constraintKindSchema,
    severity: severitySchema,
    status: checkStatusSchema,
    detail: z.string().min(1),
  })
  .superRefine((c, ctx) => {
    if (c.status === "NOT_MET" && c.severity === "HARD") {
      ctx.addIssue({
        code: "custom",
        path: ["status"],
        message:
          `A restrição ${c.constraint} é HARD e não pode aparecer como NOT_MET: ` +
          "restrição rígida filtra candidatas antes do score e nunca é sacrificada " +
          "(Artigo III). Se ela foi violada, o lugar é hardViolations.",
      });
    }
  }) satisfies z.ZodType<ConstraintCheck>;

export const rejectedAlternativeSchema = z.object({
  roomId: idNaoVazio,
  roomCode: idNaoVazio,
  capacity: inteiroPositivo,
  score: z.number(),
  reason: z.string().min(1),
});

/** O schema que faz AC-03 valer. */
export const explanationSchema = z.object({
  summary: z.string().min(1),
  checks: z.array(constraintCheckSchema).readonly(),
  // ≥ 1 porque conta a candidata escolhida (D-16). Zero significaria que a
  // alocação apareceu sem ninguém ter sido avaliado.
  alternativesEvaluated: z.int().min(1),
  // No máximo 3 (Artigo V); pode ser vazio quando só havia uma candidata.
  topAlternatives: z.array(rejectedAlternativeSchema).max(3).readonly(),
  decidingFactor: decidingFactorSchema,
}) satisfies z.ZodType<Explanation>;

export const allocationSchema = z.object({
  teamId: idNaoVazio,
  teamName: idNaoVazio,
  teamSize: inteiroPositivo,
  sectorId: idNaoVazio,
  roomId: idNaoVazio,
  roomCode: idNaoVazio,
  floor: andar,
  capacity: inteiroPositivo,
  shift: shiftSchema,
  slots: z.array(slotSchema).min(1).max(2).readonly(),
  occupancy: z.number().positive().max(1),
  explanation: explanationSchema,
}) satisfies z.ZodType<Allocation>;

export const relaxationSchema = z.object({
  constraintId: idNaoVazio,
  kind: constraintKindSchema,
  roomsUnlocked: z.int().nonnegative(),
  description: z.string().min(1),
});

export const unallocatedTeamSchema = z
  .object({
    teamId: idNaoVazio,
    teamName: idNaoVazio,
    sectorId: idNaoVazio,
    size: inteiroPositivo,
    state: infeasibilityStateSchema,
    reasonCode: reasonCodeSchema,
    reason: z.string().min(1),
    unmetConstraint: constraintKindSchema.nullable(),
    cause: z.string().min(1),
    // Não vazia: "toda equipe não alocada tem encaminhamento sugerido" é o
    // Artigo IV, e uma string vazia seria a forma silenciosa de descumpri-lo.
    suggestion: z.string().min(1),
    relaxations: z.array(relaxationSchema).readonly(),
  })
  // A coerência entre estado e código é regra de domínio (D-07), não convenção:
  // um motivo estático com estado dinâmico significa que o diagnóstico se perdeu.
  .superRefine((u, ctx) => {
    const validos = REASON_CODES_BY_STATE[u.state];
    if (!validos.includes(u.reasonCode)) {
      ctx.addIssue({
        code: "custom",
        path: ["reasonCode"],
        message:
          `reasonCode "${u.reasonCode}" não pertence ao estado "${u.state}". ` +
          `Válidos para esse estado: ${validos.join(", ")}.`,
      });
    }
  }) satisfies z.ZodType<UnallocatedTeam>;

export const hardViolationSchema = z.object({
  teamId: idNaoVazio,
  roomId: idNaoVazio,
  constraint: constraintKindSchema,
  detail: z.string().min(1),
});

export const metricsSchema = z.object({
  A: proporcao,
  O: proporcao,
  P: proporcao,
  S: proporcao,
  C: proporcao,
  buildingOccupancy: proporcao,
  idleSeats: z.int().nonnegative(),
  hardViolations: z.int().nonnegative(),
  softViolations: z.int().nonnegative(),
});

export const allocationResultSchema = z.object({
  engineVersion: idNaoVazio,
  strategy: strategySchema,
  winningStart: z.int().nonnegative(),
  selectionNote: selectionNoteSchema.nullable(),
  budgetExceeded: z.boolean(),
  iterations: z.int().nonnegative(),
  score: z.number().min(0).max(100),
  metrics: metricsSchema,
  allocations: z.array(allocationSchema).readonly(),
  unallocated: z.array(unallocatedTeamSchema).readonly(),
  // Sempre vazio. O schema não força isso — quem força é INV-02, para que um
  // resultado inválido seja DIAGNOSTICADO pelo teste em vez de morrer na
  // validação sem dizer o que aconteceu.
  hardViolations: z.array(hardViolationSchema).readonly(),
}) satisfies z.ZodType<AllocationResult>;
