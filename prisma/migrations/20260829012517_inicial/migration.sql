-- CreateTable
CREATE TABLE "Sector" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "coordinatorName" TEXT NOT NULL,
    "headcount" INTEGER NOT NULL
);

-- CreateTable
CREATE TABLE "Room" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "floor" INTEGER NOT NULL,
    "capacity" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "resources" TEXT NOT NULL,
    "accessible" BOOLEAN NOT NULL DEFAULT false,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "reservedForSectorId" TEXT,
    CONSTRAINT "Room_reservedForSectorId_fkey" FOREIGN KEY ("reservedForSectorId") REFERENCES "Sector" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Team" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sectorId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "shift" TEXT NOT NULL,
    "requiredResources" TEXT NOT NULL,
    "requiresAccessibility" BOOLEAN NOT NULL DEFAULT false,
    "preferredFloor" INTEGER,
    "priority" INTEGER NOT NULL DEFAULT 3,
    CONSTRAINT "Team_sectorId_fkey" FOREIGN KEY ("sectorId") REFERENCES "Sector" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Constraint" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "params" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true
);

-- CreateTable
CREATE TABLE "OptimizationRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,
    "userRole" TEXT NOT NULL,
    "engineVersion" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "params" TEXT NOT NULL,
    "strategy" TEXT NOT NULL,
    "isBaseline" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL,
    "teamsAnalyzed" INTEGER NOT NULL,
    "roomsAnalyzed" INTEGER NOT NULL,
    "teamsAllocated" INTEGER NOT NULL,
    "teamsUnallocated" INTEGER NOT NULL,
    "hardViolationCount" INTEGER NOT NULL DEFAULT 0,
    "softViolations" INTEGER NOT NULL DEFAULT 0,
    "occupancy" REAL NOT NULL,
    "buildingOccupancy" REAL NOT NULL,
    "idleSeats" INTEGER NOT NULL,
    "score" REAL NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "budgetExceeded" BOOLEAN NOT NULL DEFAULT false,
    "selectionNote" TEXT,
    "result" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "RunDecision" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "justification" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RunDecision_runId_fkey" FOREIGN KEY ("runId") REFERENCES "OptimizationRun" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Override" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "fromRoomId" TEXT,
    "toRoomId" TEXT,
    "userId" TEXT NOT NULL,
    "justification" TEXT NOT NULL,
    "overridesHardConstraint" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Override_runId_fkey" FOREIGN KEY ("runId") REFERENCES "OptimizationRun" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CurrentAllocation" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'current',
    "runId" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    "updatedBy" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "EngineError" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT,
    "message" TEXT NOT NULL,
    "stack" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "Sector_name_key" ON "Sector"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Room_code_key" ON "Room"("code");

-- CreateIndex
CREATE INDEX "Room_floor_idx" ON "Room"("floor");

-- CreateIndex
CREATE INDEX "Room_reservedForSectorId_idx" ON "Room"("reservedForSectorId");

-- CreateIndex
CREATE INDEX "Team_sectorId_idx" ON "Team"("sectorId");

-- CreateIndex
CREATE INDEX "Constraint_active_idx" ON "Constraint"("active");

-- CreateIndex
CREATE INDEX "OptimizationRun_createdAt_idx" ON "OptimizationRun"("createdAt");

-- CreateIndex
CREATE INDEX "OptimizationRun_userId_idx" ON "OptimizationRun"("userId");

-- CreateIndex
CREATE INDEX "OptimizationRun_isBaseline_idx" ON "OptimizationRun"("isBaseline");

-- CreateIndex
CREATE UNIQUE INDEX "RunDecision_runId_key" ON "RunDecision"("runId");

-- CreateIndex
CREATE INDEX "Override_runId_idx" ON "Override"("runId");

-- CreateIndex
CREATE INDEX "EngineError_createdAt_idx" ON "EngineError"("createdAt");

-- ===========================================================================
-- Artigo VII — imutabilidade dos registros de execução
--
-- O Prisma expõe `update` e `delete` em todo model: a imutabilidade NÃO pode
-- depender de a camada de dados "só chamar create". Convenção não é garantia —
-- basta um `prisma.optimizationRun.update(...)` distraído, um script de correção
-- ou o Prisma Studio para apagar a trilha de auditoria.
--
-- A garantia é do SQLite: triggers BEFORE UPDATE / BEFORE DELETE que abortam a
-- operação. Valem para qualquer caminho de acesso — Prisma Client, $executeRaw,
-- Prisma Studio ou o binário sqlite3 —, porque quem recusa é o banco, não a
-- aplicação.
--
-- CurrentAllocation NÃO recebe trigger: é ponteiro para o run vigente, não
-- registro histórico, e precisa ser atualizável (D-13).
-- ===========================================================================

CREATE TRIGGER "OptimizationRun_sem_update"
BEFORE UPDATE ON "OptimizationRun"
BEGIN
  SELECT RAISE(ABORT, 'Artigo VII: OptimizationRun e append-only; UPDATE proibido.');
END;

CREATE TRIGGER "OptimizationRun_sem_delete"
BEFORE DELETE ON "OptimizationRun"
BEGIN
  SELECT RAISE(ABORT, 'Artigo VII: OptimizationRun e append-only; DELETE proibido.');
END;

CREATE TRIGGER "RunDecision_sem_update"
BEFORE UPDATE ON "RunDecision"
BEGIN
  SELECT RAISE(ABORT, 'Artigo VII: RunDecision e append-only; UPDATE proibido.');
END;

CREATE TRIGGER "RunDecision_sem_delete"
BEFORE DELETE ON "RunDecision"
BEGIN
  SELECT RAISE(ABORT, 'Artigo VII: RunDecision e append-only; DELETE proibido.');
END;

CREATE TRIGGER "Override_sem_update"
BEFORE UPDATE ON "Override"
BEGIN
  SELECT RAISE(ABORT, 'Artigo VII: Override e append-only; UPDATE proibido.');
END;

CREATE TRIGGER "Override_sem_delete"
BEFORE DELETE ON "Override"
BEGIN
  SELECT RAISE(ABORT, 'Artigo VII: Override e append-only; DELETE proibido.');
END;
