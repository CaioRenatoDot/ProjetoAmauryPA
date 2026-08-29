import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../../src/generated/prisma/client";

const adapter = new PrismaBetterSqlite3({
  url: process.env["DATABASE_URL"] ?? "file:./prisma/dev.db",
});
const prisma = new PrismaClient({ adapter });
afterAll(async () => void (await prisma.$disconnect()));

// O motor ainda não existe (T-010 em diante), então estes testes NÃO afirmam que
// cada reasonCode é produzido — afirmam que a PRÉ-CONDIÇÃO ESTRUTURAL de cada um
// está presente nos dados. É a evidência disponível hoje, e é a que impede o seed
// de se afastar do desenho sem ninguém notar: mexer numa capacidade ou num recurso
// e desativar um cenário de exceção passa a quebrar um teste, não a passar batido.
//
// A confirmação de que o diagnóstico realmente emite cada código vem em T-016.

type Sala = {
  id: string;
  code: string;
  floor: number;
  capacity: number;
  resources: string[];
  accessible: boolean;
  available: boolean;
  reservedForSectorId: string | null;
};

let salas: Sala[] = [];
let equipes: { id: string; size: number; requiredResources: string[] }[] = [];

beforeAll(async () => {
  salas = (await prisma.room.findMany()).map((s) => ({
    ...s,
    resources: JSON.parse(s.resources) as string[],
  }));
  equipes = (await prisma.team.findMany()).map((t) => ({
    id: t.id,
    size: t.size,
    requiredResources: JSON.parse(t.requiredResources) as string[],
  }));
});

const disponiveis = () => salas.filter((s) => s.available);
const temTodos = (s: Sala, req: string[]) => req.every((r) => s.resources.includes(r));

describe("dimensões do seed (02-technical-plan.md §8)", () => {
  it("110 salas, 8 setores, 85 equipes, 12 restrições", async () => {
    expect(salas).toHaveLength(110);
    expect(equipes).toHaveLength(85);
    expect(await prisma.sector.count()).toBe(8);
    expect(await prisma.constraint.count()).toBe(12);
  });

  it("5 salas indisponíveis e 3 reservadas a um setor", () => {
    expect(salas.filter((s) => !s.available)).toHaveLength(5);
    expect(salas.filter((s) => s.reservedForSectorId !== null)).toHaveLength(3);
  });

  it("cobre os 9 kind de restrição", async () => {
    const kinds = new Set((await prisma.constraint.findMany()).map((c) => c.kind));
    expect([...kinds].sort()).toEqual([
      "ALLOWED_FLOORS",
      "MAX_OCCUPANCY_RATIO",
      "MIN_CAPACITY",
      "NO_TIME_CONFLICT",
      "REQUIRE_ACCESSIBILITY",
      "REQUIRE_RESOURCE",
      "ROOM_RESERVED",
      "SECTOR_SEPARATION",
      "TEAM_PROXIMITY",
    ]);
  });
});

describe("pré-condições dos reasonCode estáticos (INFEASIBLE_FROM_START)", () => {
  it("NO_ROOM_WITH_SUFFICIENT_CAPACITY — nenhuma sala comporta a Equipe Delta", () => {
    const delta = equipes.find((t) => t.id === "t-delta");
    expect(delta?.size).toBe(92);
    const maior = Math.max(...disponiveis().map((s) => s.capacity));
    expect(maior).toBe(80);
    expect(disponiveis().filter((s) => s.capacity >= 92)).toHaveLength(0);
  });

  it("NO_ROOM_WITH_REQUIRED_RESOURCES — nenhuma sala reúne os três recursos exigidos", () => {
    const equipe = equipes.find((t) => t.id === "t-instrumentacao");
    expect(equipe?.requiredResources.sort()).toEqual(["HIGH_POWER", "LAB_BENCH", "SOUND_SYSTEM"]);
    const compativeis = salas.filter((s) => temTodos(s, equipe?.requiredResources ?? []));
    expect(compativeis).toHaveLength(0);
  });

  it("NO_ACCESSIBLE_ROOM — nenhuma sala acessível comporta 65 pessoas", () => {
    const equipe = equipes.find((t) => t.id === "t-inclusao");
    expect(equipe?.size).toBe(65);
    // A pré-condição tem duas metades: existe sala grande o bastante (senão o
    // motivo seria capacidade), e nenhuma delas é acessível.
    expect(disponiveis().filter((s) => s.capacity >= 65).length).toBeGreaterThan(0);
    expect(disponiveis().filter((s) => s.capacity >= 65 && s.accessible)).toHaveLength(0);
  });

  it("FLOOR_RESTRICTION_TOO_NARROW — o andar 9 não tem sala para 40 pessoas", () => {
    const equipe = equipes.find((t) => t.id === "t-auditoria");
    expect(equipe?.size).toBe(40);
    expect(disponiveis().filter((s) => s.capacity >= 40).length).toBeGreaterThan(0);
    expect(disponiveis().filter((s) => s.floor === 9 && s.capacity >= 40)).toHaveLength(0);
  });

  it("BLOCKED_BY_SECTOR_RESERVATION — as únicas salas compatíveis são de outro setor", () => {
    const equipe = equipes.find((t) => t.id === "t-prototipagem");
    expect(equipe?.size).toBe(25);
    const compativeis = disponiveis().filter(
      (s) => s.capacity >= 25 && temTodos(s, equipe?.requiredResources ?? []),
    );
    expect(compativeis.length).toBeGreaterThan(0);
    // Todas reservadas — e a nenhum setor que não seja P&D, que não é o da equipe.
    expect(compativeis.every((s) => s.reservedForSectorId === "s-ped")).toBe(true);
  });
});

describe("pré-condições dos reasonCode dinâmicos (EXHAUSTED_DURING_CONSTRUCTION)", () => {
  it("ALL_CANDIDATES_OCCUPIED_IN_SHIFT — 5 equipes FULL_DAY para 3 salas grandes", () => {
    const grandes = disponiveis().filter((s) => s.capacity >= 60);
    expect(grandes).toHaveLength(3);

    const disputa = equipes.filter((t) => t.id.startsWith("t-disputa-"));
    expect(disputa).toHaveLength(5);
    // Toda equipe da disputa cabe em todas as três salas: ninguém é excluído por
    // capacidade, então a exclusão só pode vir da ocupação do slot.
    const menorGrande = Math.min(...grandes.map((s) => s.capacity));
    expect(Math.max(...disputa.map((t) => t.size))).toBeLessThanOrEqual(menorGrande);
    // Casa dos pombos: 5 equipes FULL_DAY, 3 salas, 2 sobram. Independe da trajetória.
    expect(disputa.length - grandes.length).toBe(2);
  });

  it("BLOCKED_BY_SECTOR_SEPARATION — Jurídico e Comercial disputam um único andar", async () => {
    const jur = equipes.find((t) => t.id === "t-contencioso");
    const com = equipes.find((t) => t.id === "t-grandes-contas");
    const exigidos = ["SOUND_SYSTEM", "VIDEOCONF"];
    expect(jur?.requiredResources.sort()).toEqual(exigidos);
    expect(com?.requiredResources.sort()).toEqual(exigidos);

    const compativeis = disponiveis().filter(
      (s) => s.capacity >= Math.max(jur?.size ?? 0, com?.size ?? 0) && temTodos(s, exigidos),
    );
    // Existem salas, e TODAS no mesmo andar: sob SECTOR_SEPARATION, os dois setores
    // não podem ocupá-lo ao mesmo tempo, então um dos dois fica sem sala.
    expect(compativeis.length).toBeGreaterThanOrEqual(2);
    expect(new Set(compativeis.map((s) => s.floor)).size).toBe(1);

    const sep = await prisma.constraint.findFirst({ where: { kind: "SECTOR_SEPARATION" } });
    expect(sep?.active).toBe(true);
    expect(JSON.parse(sep?.params ?? "{}")).toEqual({ sectorIds: ["s-jur", "s-com"] });
  });
});

describe("determinismo do seed", () => {
  it("usa ids explícitos, nunca cuid", () => {
    // cuid começa com "c" e tem 25 caracteres. Um id gerado assim mudaria a cada
    // execução do seed e, com ele, o inputHash do mesmo prédio — o que quebraria
    // a premissa "mesma entrada" de AC-07.
    const parecemCuid = [...salas.map((s) => s.id), ...equipes.map((t) => t.id)].filter((id) =>
      /^c[a-z0-9]{24}$/.test(id),
    );
    expect(parecemCuid).toHaveLength(0);
  });
});
