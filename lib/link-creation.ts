import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { normalizeUrl } from "@/lib/url";
import { canCreateMoreActiveLinks, canUseAlias, canUseExpiry, monthStartUtc } from "@/lib/plans";
import { isReservedCode, SHORT_CODE_PATTERN } from "@/lib/reserved-codes";

type Input = { url: string; alias?: string; expiresAt?: string };
type ValidLink = { targetUrl: string; alias?: string; expiresAt: Date | null };

export async function validateLink(client: Prisma.TransactionClient, userId: string, input: Input) {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { planTier: true },
  });
  const plan = user?.planTier ?? "FREE";

  const normalized = normalizeUrl(input.url);
  if (!normalized.ok) {
    return NextResponse.json({ error: "invalid_url" }, { status: 400 });
  }

  const now = new Date();
  const activeLinks = await client.link.count({
    where: {
      ownerUserId: userId,
      isActive: true,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
  });

  if (!canCreateMoreActiveLinks(plan, activeLinks)) {
    return NextResponse.json({ error: "free_limit_reached" }, { status: 403 });
  }

  const rawAlias = input.alias?.trim();
  if (rawAlias && !canUseAlias(plan)) {
    return NextResponse.json({ error: "pro_required" }, { status: 402 });
  }

  const rawExpiresAt = input.expiresAt?.trim();
  if (rawExpiresAt && !canUseExpiry(plan)) {
    return NextResponse.json({ error: "pro_required" }, { status: 402 });
  }

  if (rawAlias && (!SHORT_CODE_PATTERN.test(rawAlias) || isReservedCode(rawAlias))) {
    return NextResponse.json({ error: "invalid_alias" }, { status: 400 });
  }

  let expiresAt: Date | null = null;
  if (rawExpiresAt) {
    expiresAt = new Date(rawExpiresAt);
    if (Number.isNaN(expiresAt.getTime()) || expiresAt <= now) {
      return NextResponse.json({ error: "invalid_expires_at" }, { status: 400 });
    }
  }

  return { targetUrl: normalized.url, alias: rawAlias, expiresAt };
}

// Both the dashboard and confirmed requests use the same link and usage writes.
export function linkWrites(client: Prisma.TransactionClient, userId: string, link: ValidLink,
  codeCandidate: string, source: "dashboard_create" | "chatgpt") {
  const usageMonthStart = monthStartUtc();
  return [
    client.link.create({
      data: {
        code: codeCandidate,
        targetUrl: link.targetUrl,
        source,
        ownerUserId: userId,
        guestToken: null,
        expiresAt: link.expiresAt,
      },
      select: {
        id: true,
        code: true,
        expiresAt: true,
      },
    }),
    client.usageMonthly.upsert({
      where: {
        userId_monthStart: {
          userId,
          monthStart: usageMonthStart,
        },
      },
      create: {
        userId,
        monthStart: usageMonthStart,
        trackedClicks: 0,
        createdLinks: 1,
      },
      update: {
        createdLinks: {
          increment: 1,
        },
      },
    }),
  ] as const;
}
