import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { config, guestEnabled } from "@/lib/chatgpt/oauth";
import { db } from "@/lib/db";
import { GuestReview } from "./GuestReview";

export const dynamic = "force-dynamic";
export const metadata = { title: "Guest links", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function GuestPage() {
  const c = config();
  if (!c || c.exchangeSecret || !guestEnabled()) notFound();
  const signedIn = Boolean((await auth())?.user?.id);
  const guestToken = (await cookies()).get("lm_guest_token")?.value;
  const links = guestToken && !signedIn ? await db.link.findMany({
    where: { ownerUserId: null, guestToken, source: "chatgpt_guest", isActive: true },
    select: { code: true, _count: { select: { clicks: true } } },
    orderBy: { createdAt: "desc" }, take: 10,
  }) : [];

  return <main className="flex min-h-screen items-center justify-center px-4 py-10 sm:px-6">
    <section className="brutal-card motion-fade-up w-full max-w-lg">
      <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--text-muted)]">URLsy / ChatGPT</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">Guest links</h1>
      {signedIn ? <p className="mt-4">You’re signed in. Use <Link className="underline" href="/dashboard">your dashboard</Link> for
        account links or open your review in a signed-out browser for a guest link.</p> : <>
        <GuestReview />
        <h2 className="mt-6 font-bold">Recent links in this browser</h2>
        <p className="my-2 text-sm">Refresh for updated click totals. Clearing cookies removes guest access.
          Signing in can move these links to your account.</p>
        {links.length ? <ul>{links.map(({ code, _count }) => {
          const short = c.issuer + "/" + code;
          return <li key={code} className="flex flex-wrap justify-between gap-2 border-t py-3 text-sm">
            <a className="break-all underline" href={short} rel="noreferrer">{short}</a>
            <span className="font-bold">{_count.clicks} {_count.clicks === 1 ? "click" : "clicks"}</span>
          </li>;
        })}</ul> : <p className="text-sm">No ChatGPT guest links in this browser yet.</p>}
      </>}
    </section>
  </main>;
}
