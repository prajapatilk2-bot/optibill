CREATE TABLE "BackupRun" (
  "id" SERIAL PRIMARY KEY,
  "trigger" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'RUNNING',
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "bytes" INTEGER,
  "tables" INTEGER,
  "rows" INTEGER,
  "sentTo" TEXT,
  "error" TEXT
);
CREATE INDEX "BackupRun_startedAt_idx" ON "BackupRun"("startedAt");
