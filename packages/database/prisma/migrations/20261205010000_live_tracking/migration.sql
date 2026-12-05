-- CreateTable
CREATE TABLE "LiveSession" (
    "id" UUID NOT NULL,
    "hiveId" UUID NOT NULL,
    "journeyId" UUID,
    "uploadHash" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "heartbeatAt" TIMESTAMP(3),
    "battery" INTEGER,
    "plan" TEXT,
    "interval" INTEGER,
    "dueAt" TIMESTAMP(3),
    "reason" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "stale" BOOLEAN NOT NULL DEFAULT false,
    "warned" BOOLEAN NOT NULL DEFAULT false,
    "motion" TEXT,
    "events" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "LiveSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiveViewer" (
    "sessionId" UUID NOT NULL,
    "invitationId" UUID NOT NULL,

    CONSTRAINT "LiveViewer_pkey" PRIMARY KEY ("sessionId","invitationId")
);

-- CreateTable
CREATE TABLE "LocationPing" (
    "sessionId" UUID NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL,
    "payload" TEXT NOT NULL,

    CONSTRAINT "LocationPing_pkey" PRIMARY KEY ("sessionId","capturedAt")
);

-- CreateTable
CREATE TABLE "SecurityConfig" (
    "userId" UUID NOT NULL,
    "safeHash" TEXT NOT NULL,
    "duressHash" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "lockedTo" TIMESTAMP(3),

    CONSTRAINT "SecurityConfig_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "Incident" (
    "id" UUID NOT NULL,
    "hiveId" UUID NOT NULL,
    "sessionId" UUID,
    "viewers" UUID[],
    "cause" TEXT NOT NULL,
    "warningUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "events" JSONB NOT NULL,
    "snapshot" TEXT,

    CONSTRAINT "Incident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PushDevice" (
    "key" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "payload" TEXT NOT NULL,

    CONSTRAINT "PushDevice_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "LiveSession_hiveId_key" ON "LiveSession"("hiveId");

-- CreateIndex
CREATE UNIQUE INDEX "LiveSession_uploadHash_key" ON "LiveSession"("uploadHash");

-- CreateIndex
CREATE INDEX "LiveSession_endsAt_idx" ON "LiveSession"("endsAt");

-- CreateIndex
CREATE INDEX "LiveViewer_invitationId_idx" ON "LiveViewer"("invitationId");

-- CreateIndex
CREATE INDEX "Incident_hiveId_resolvedAt_idx" ON "Incident"("hiveId", "resolvedAt");

-- CreateIndex
CREATE INDEX "Incident_warningUntil_idx" ON "Incident"("warningUntil");

-- AddForeignKey
ALTER TABLE "LiveSession" ADD CONSTRAINT "LiveSession_hiveId_fkey" FOREIGN KEY ("hiveId") REFERENCES "Hive"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveSession" ADD CONSTRAINT "LiveSession_journeyId_hiveId_fkey" FOREIGN KEY ("journeyId", "hiveId") REFERENCES "Journey"("id", "hiveId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveViewer" ADD CONSTRAINT "LiveViewer_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "LiveSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveViewer" ADD CONSTRAINT "LiveViewer_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "Invitation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationPing" ADD CONSTRAINT "LocationPing_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "LiveSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecurityConfig" ADD CONSTRAINT "SecurityConfig_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Incident" ADD CONSTRAINT "Incident_hiveId_fkey" FOREIGN KEY ("hiveId") REFERENCES "Hive"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushDevice" ADD CONSTRAINT "PushDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

