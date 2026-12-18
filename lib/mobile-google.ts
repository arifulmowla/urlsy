import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

type VerifiedGoogleUser = {
  sub: string;
  email: string;
  name?: string;
  image?: string;
};

// Only called after Google signature, audience, subject and verified-email checks.
// Keep Auth.js's provider key. Never persist the mobile ID token or Google secrets.
export async function resolveMobileGoogleUser(identity: VerifiedGoogleUser) {
  const { sub, email, name, image } = identity;
  const account = { provider: "google", providerAccountId: sub };
  const profile = { name, image };
  const select = { id: true, email: true };

  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(async tx => {
        const linked = await tx.account.findUnique({
          where: { provider_providerAccountId: account },
          select: { userId: true },
        });
        if (linked) {
          // A renamed account keeps its existing URLsy user and billing email.
          return tx.user.update({ where: { id: linked.userId }, data: profile, select });
        }

        const existing = await tx.user.findUnique({
          where: { email },
          select: { id: true, accounts: { take: 1, select: { provider: true } } },
        });
        const data = { ...profile, accounts: { create: { ...account, type: "oidc" } } };
        if (!existing) return tx.user.create({ data: { email, ...data }, select });

        // Only migrate an unlinked, verified consumer Gmail address. A managed
        // mailbox may have been reassigned since the original mobile sign-in.
        if (existing.accounts.length || !email.toLowerCase().endsWith("@gmail.com")) return null;
        return tx.user.update({ where: { id: existing.id }, data, select });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      // Concurrent first sign-ins can both observe no association. Re-read
      // the winning identity in a new transaction before deciding ownership.
      if (attempt >= 2 || !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          !["P2002", "P2034"].includes(error.code)) throw error;
    }
  }
}
