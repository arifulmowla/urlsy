import { mock } from "node:test";

export const auth = mock.fn(async (): Promise<{ user: { id: string } } | null> =>
  ({ user: { id: "alice" } }));

// Only the I/O boundaries are replaced. Keep every Prisma argument for assertions.
function query() {
  return mock.fn((_args: unknown): unknown => {
    void _args;
    throw new Error("Unconfigured database call");
  });
}

export const db = {
  user: { findUnique: query() },
  link: { findFirst: query(), findMany: query(), count: query(), create: query() },
  linkClick: { findMany: query(), create: query(), count: query() },
  usageMonthly: { upsert: query(), findUnique: query() },
  $transaction: mock.fn((operations: unknown[]) => Promise.all(operations)),
};
