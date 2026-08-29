import "dotenv/config";
import { afterAll, describe, expect, it } from "vitest";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../../src/generated/prisma/client";

const adapter = new PrismaBetterSqlite3({
  url: process.env["DATABASE_URL"] ?? "file:./prisma/dev.db",
});
const prisma = new PrismaClient({ adapter });
afterAll(async () => void (await prisma.$disconnect()));

async function novoRun() {
  return prisma.optimizationRun.create({
    data: {
      userId: "u-cg",
      userRole: "CG",
      engineVersion: "allocation-engine-v1",
      inputHash: "sha256:teste",
      params: "{}",
      strategy: "PORTFOLIO",
      status: "PARTIAL",
      teamsAnalyzed: 1,
      roomsAnalyzed: 1,
      teamsAllocated: 1,
      teamsUnallocated: 0,
      occupancy: 0.5,
      buildingOccupancy: 0.25,
      idleSeats: 10,
      score: 50,
      durationMs: 12,
      result: "{}",
    },
  });
}

describe("Artigo VII — imutabilidade garantida por trigger", () => {
  // As asserções verificam DUAS coisas: que a operação é rejeitada e que o dado
  // permaneceu intacto. Só a rejeição não bastaria — a mensagem de erro vem do
  // mapeamento do Prisma, que agrupa os subtipos de constraint do SQLite e reporta
  // SQLITE_CONSTRAINT_TRIGGER como violação de chave estrangeira. O estado do banco
  // é o oráculo confiável; a mensagem, não.
  it("rejeita UPDATE nas três tabelas append-only, sem alterar o dado", async () => {
    const run = await novoRun();
    const dec = await prisma.runDecision.create({
      data: { runId: run.id, decision: "ACCEPTED", userId: "u-cg" },
    });
    const ovr = await prisma.override.create({
      data: {
        runId: run.id,
        teamId: "t-1",
        toRoomId: "r-1",
        userId: "u-cg",
        justification: "original",
      },
    });

    await expect(
      prisma.optimizationRun.update({ where: { id: run.id }, data: { score: 99 } }),
    ).rejects.toThrow();
    await expect(
      prisma.runDecision.update({ where: { id: dec.id }, data: { decision: "REJECTED" } }),
    ).rejects.toThrow();
    await expect(
      prisma.override.update({ where: { id: ovr.id }, data: { justification: "adulterado" } }),
    ).rejects.toThrow();

    expect((await prisma.optimizationRun.findUnique({ where: { id: run.id } }))?.score).toBe(50);
    expect((await prisma.runDecision.findUnique({ where: { id: dec.id } }))?.decision).toBe(
      "ACCEPTED",
    );
    expect((await prisma.override.findUnique({ where: { id: ovr.id } }))?.justification).toBe(
      "original",
    );
  });

  it("rejeita DELETE nas três tabelas append-only, sem remover o registro", async () => {
    const run = await novoRun();
    const dec = await prisma.runDecision.create({
      data: { runId: run.id, decision: "ACCEPTED", userId: "u-cg" },
    });
    const ovr = await prisma.override.create({
      data: {
        runId: run.id,
        teamId: "t-1",
        toRoomId: "r-1",
        userId: "u-cg",
        justification: "original",
      },
    });

    await expect(prisma.override.delete({ where: { id: ovr.id } })).rejects.toThrow();
    await expect(prisma.runDecision.delete({ where: { id: dec.id } })).rejects.toThrow();
    await expect(prisma.optimizationRun.delete({ where: { id: run.id } })).rejects.toThrow();

    expect(await prisma.optimizationRun.findUnique({ where: { id: run.id } })).not.toBeNull();
    expect(await prisma.runDecision.findUnique({ where: { id: dec.id } })).not.toBeNull();
    expect(await prisma.override.findUnique({ where: { id: ovr.id } })).not.toBeNull();
  });

  // Este é o teste que prova que quem recusa é o BANCO, e não a camada de dados:
  // o SQL cru não passa por nenhuma lógica do Prisma Client, e a mensagem que
  // volta é a do próprio trigger.
  it("rejeita SQL cru que contorna o Prisma Client, com a mensagem do trigger", async () => {
    const run = await novoRun();

    await expect(
      prisma.$executeRawUnsafe(`UPDATE "OptimizationRun" SET score = 99`),
    ).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "OptimizationRun"`)).rejects.toThrow(
      /append-only/,
    );
    await expect(
      prisma.$executeRawUnsafe(`UPDATE "RunDecision" SET decision = 'X'`),
    ).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRawUnsafe(`UPDATE "Override" SET userId = 'X'`)).rejects.toThrow(
      /append-only/,
    );

    expect((await prisma.optimizationRun.findUnique({ where: { id: run.id } }))?.score).toBe(50);
  });

  it("permite o que deve permitir: CurrentAllocation é ponteiro, não histórico", async () => {
    const run = await novoRun();
    await prisma.currentAllocation.upsert({
      where: { id: "current" },
      create: { id: "current", runId: run.id, updatedBy: "u-cg" },
      update: { runId: run.id, updatedBy: "u-cg" },
    });
    expect((await prisma.currentAllocation.findUnique({ where: { id: "current" } }))?.runId).toBe(
      run.id,
    );
  });

  // Ponto cego do mecanismo: os triggers vivem na migração, não no schema.prisma.
  // Um `prisma migrate reset` normal os recria, porque reaplica o SQL da migração —
  // mas regenerar as migrações a partir do schema os apagaria SILENCIOSAMENTE, e
  // nada no schema denunciaria a falta. Os cinco testes acima passariam a falhar,
  // mas só depois de alguém notar; este falha apontando a causa exata.
  it("os seis triggers existem no banco", async () => {
    const linhas = await prisma.$queryRawUnsafe<{ name: string }[]>(
      `SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name`,
    );
    const nomes = linhas.map((l) => l.name);

    expect(nomes).toEqual([
      "OptimizationRun_sem_delete",
      "OptimizationRun_sem_update",
      "Override_sem_delete",
      "Override_sem_update",
      "RunDecision_sem_delete",
      "RunDecision_sem_update",
    ]);
  });

  it("aceita uma única decisão por run", async () => {
    const run = await novoRun();
    await prisma.runDecision.create({
      data: { runId: run.id, decision: "ACCEPTED", userId: "u-cg" },
    });
    await expect(
      prisma.runDecision.create({ data: { runId: run.id, decision: "REJECTED", userId: "u-cg" } }),
    ).rejects.toThrow();
  });
});
