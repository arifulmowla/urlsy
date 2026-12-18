CREATE TABLE "ChatGptGrant" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "clientId" TEXT NOT NULL,
  "resource" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "challenge" TEXT,
  "codeHash" TEXT UNIQUE,
  "accessHash" TEXT UNIQUE,
  "refreshHash" TEXT UNIQUE,
  "accessUntil" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "ChatGptGrant_userId_idx" ON "ChatGptGrant"("userId");
CREATE INDEX "ChatGptGrant_expiresAt_idx" ON "ChatGptGrant"("expiresAt");
