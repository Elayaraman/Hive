CREATE TABLE "QuickShare" (
  "id" UUID NOT NULL PRIMARY KEY,
  "invitationId" UUID NOT NULL REFERENCES "Invitation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "senderId" UUID NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "capturedAt" TIMESTAMP(3) NOT NULL,
  "payload" TEXT NOT NULL
);
CREATE UNIQUE INDEX "QuickShare_senderId_key" ON "QuickShare"("senderId");
CREATE INDEX "QuickShare_endsAt_idx" ON "QuickShare"("endsAt");
