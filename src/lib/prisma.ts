import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@/generated/prisma/client";

// Cliente único. Em desenvolvimento o Next recarrega os módulos a cada mudança,
// e sem o cache global cada recarga abriria uma nova conexão com o SQLite até
// esgotar os descritores.
const globalParaPrisma = globalThis as unknown as { prisma?: PrismaClient };

function criar(): PrismaClient {
  const adapter = new PrismaBetterSqlite3({
    url: process.env["DATABASE_URL"] ?? "file:./prisma/dev.db",
  });
  return new PrismaClient({ adapter });
}

export const prisma: PrismaClient = globalParaPrisma.prisma ?? criar();

if (process.env["NODE_ENV"] !== "production") globalParaPrisma.prisma = prisma;
