CREATE TABLE "ChatGptDraft" (
    "id" TEXT PRIMARY KEY,
    "grantId" TEXT NOT NULL REFERENCES "ChatGptGrant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "fingerprint" TEXT NOT NULL,
    "targetUrl" TEXT NOT NULL,
    "alias" TEXT,
    "expiresAt" TIMESTAMP(3),
    "validUntil" TIMESTAMP(3) NOT NULL,
    "linkId" TEXT
);
CREATE UNIQUE INDEX "ChatGptDraft_grantId_fingerprint_key" ON "ChatGptDraft"("grantId", "fingerprint");
CREATE INDEX "ChatGptDraft_validUntil_idx" ON "ChatGptDraft"("validUntil");
