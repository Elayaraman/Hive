-- AlterTable
ALTER TABLE "User" ADD COLUMN     "name" TEXT,
ADD COLUMN     "phone" TEXT;

-- CreateTable
CREATE TABLE "Hive" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Hive_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Journey" (
    "id" UUID NOT NULL,
    "hiveId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Journey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invitation" (
    "id" UUID NOT NULL,
    "hiveId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "ownerEmail" TEXT NOT NULL,
    "emergency" BOOLEAN NOT NULL,
    "journeyId" UUID,
    "acceptBy" TIMESTAMP(3) NOT NULL,
    "memberId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Hive_ownerId_key" ON "Hive"("ownerId");

-- CreateIndex
CREATE INDEX "Journey_hiveId_endsAt_idx" ON "Journey"("hiveId", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "Journey_id_hiveId_key" ON "Journey"("id", "hiveId");

-- CreateIndex
CREATE INDEX "Invitation_email_acceptBy_idx" ON "Invitation"("email", "acceptBy");

-- CreateIndex
CREATE INDEX "Invitation_memberId_idx" ON "Invitation"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_hiveId_email_key" ON "Invitation"("hiveId", "email");

-- AddForeignKey
ALTER TABLE "Hive" ADD CONSTRAINT "Hive_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Journey" ADD CONSTRAINT "Journey_hiveId_fkey" FOREIGN KEY ("hiveId") REFERENCES "Hive"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_hiveId_fkey" FOREIGN KEY ("hiveId") REFERENCES "Hive"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_journeyId_hiveId_fkey" FOREIGN KEY ("journeyId", "hiveId") REFERENCES "Journey"("id", "hiveId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

