import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getUserIdFromRequest } from "@/lib/auth-user";
import { linkWrites, validateLink } from "@/lib/link-creation";
import { generateShortCode } from "@/lib/short-code";
import type { DashboardLinksResponse } from "@/lib/dashboard-types";
import {
  activeLinksLimitForPlan,
  monthStartUtc,
  trackedClicksLimitForPlan,
} from "@/lib/plans";

export const runtime = "nodejs";

const createLinkSchema = z.object({
  url: z.string(),
  alias: z.string().optional(),
  expiresAt: z.string().optional(),
});

function unauthorized() {
  return NextResponse.json({ error: "unauthorized" }, { status: 401 });
}

function isUniqueConstraintError(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

export async function GET(request: NextRequest) {
  const userId = await getUserIdFromRequest(request, "links:read");
  if (!userId) return unauthorized();

  const limitParam = Number(request.nextUrl.searchParams.get("limit") ?? 20);
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 50) : 20;
  const cursor = request.nextUrl.searchParams.get("cursor");

  const sevenDaysAgo = new Date();
  sevenDaysAgo.setUTCDate(sevenDaysAgo.getUTCDate() - 7);
  const monthStart = monthStartUtc();
  const now = new Date();

  const [user, links, totalLinksCount, totalClicks, clicksLast7d, usageMonth, activeLinks] =
    await Promise.all([
    db.user.findUnique({
      where: { id: userId },
      select: { planTier: true },
    }),
    db.link.findMany({
      where: { ownerUserId: userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        code: true,
        targetUrl: true,
        createdAt: true,
        expiresAt: true,
        _count: {
          select: {
            clicks: true,
          },
        },
      },
    }),
    db.link.count({
      where: { ownerUserId: userId },
    }),
    db.linkClick.count({
      where: {
        link: { ownerUserId: userId },
      },
    }),
    db.linkClick.count({
      where: {
        clickedAt: { gte: sevenDaysAgo },
        link: { ownerUserId: userId },
      },
    }),
    db.usageMonthly.findUnique({
      where: {
        userId_monthStart: {
          userId,
          monthStart,
        },
      },
      select: {
        trackedClicks: true,
      },
    }),
    db.link.count({
      where: {
        ownerUserId: userId,
        isActive: true,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
    }),
  ]);

  const plan = user?.planTier ?? "FREE";
  const hasNextPage = links.length > limit;
  const pagedLinks = hasNextPage ? links.slice(0, limit) : links;
  const nextCursor = hasNextPage ? pagedLinks[pagedLinks.length - 1]?.id ?? null : null;
  const response: DashboardLinksResponse = {
    plan,
    usage: {
      activeLinks,
      activeLinksLimit: activeLinksLimitForPlan(plan),
      trackedClicksThisMonth: usageMonth?.trackedClicks ?? 0,
      trackedClicksLimit: trackedClicksLimitForPlan(plan),
    },
    kpis: {
      totalLinks: totalLinksCount,
      totalClicks,
      clicksLast7d,
    },
    links: pagedLinks.map((link) => ({
      id: link.id,
      code: link.code,
      targetUrl: link.targetUrl,
      createdAt: link.createdAt.toISOString(),
      expiresAt: link.expiresAt?.toISOString() ?? null,
      clickCount: link._count.clicks,
    })),
    nextCursor,
  };

  return NextResponse.json(response);
}

export async function POST(request: NextRequest) {
  const userId = await getUserIdFromRequest(request);
  if (!userId) return unauthorized();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }

  if (body && typeof body === "object" && "chatGptDraftId" in body) {
    const { confirmDraft } = await import("@/lib/chatgpt/drafts");
    return confirmDraft(request, userId, body);
  }

  const parsed = createLinkSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }

  const validated = await validateLink(db, userId, parsed.data);
  if (validated instanceof Response) return validated;
  const rawAlias = validated.alias;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const codeCandidate = rawAlias ?? generateShortCode(7);
    try {
      const [link] = await db.$transaction([
        ...linkWrites(db, userId, validated, codeCandidate, "dashboard_create"),
      ]);

      const baseUrl = (process.env.APP_BASE_URL ?? request.nextUrl.origin).replace(/\/+$/, "");
      return NextResponse.json({
        id: link.id,
        code: link.code,
        targetUrl: validated.targetUrl,
        shortUrl: `${baseUrl}/${link.code}`,
        expiresAt: link.expiresAt?.toISOString() ?? null,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        if (rawAlias) {
          return NextResponse.json({ error: "alias_taken" }, { status: 409 });
        }
        continue;
      }
      console.error("dashboard_create_link_error", error);
      return NextResponse.json({ error: "server_error" }, { status: 500 });
    }
  }

  return NextResponse.json({ error: "server_error" }, { status: 500 });
}
