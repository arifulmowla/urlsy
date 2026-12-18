import Link from "next/link";
import { notFound } from "next/navigation";
import { auth, signIn } from "@/auth";
import { LoginCard } from "@/app/components/auth/LoginCard";
import { config, creationEnabled } from "@/lib/chatgpt/oauth";
import { ownerDraft } from "@/lib/chatgpt/drafts";
import { db } from "@/lib/db";
import { ReviewActions } from "./ReviewActions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Review short link", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = config();
  if (!c || !creationEnabled() || !/^[a-f0-9-]{36}$/.test(id)) notFound();
  const session = await auth();
  const userId = session?.user?.id;
  const main = "flex min-h-screen items-center justify-center px-4 py-10 sm:px-6";
  if (!userId) {
    async function login() {
      "use server";
      await signIn("google", { redirectTo: "/connect/chatgpt/links/" + id });
    }
    return <main className={main}><LoginCard
      googleConfigured={Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)}
      onGoogleSignIn={login} /></main>;
  }
  const draft = await ownerDraft(db, id, userId);
  const saved = draft?.linkId ? await db.link.findFirst({
    where: { id: draft.linkId, ownerUserId: userId, targetUrl: draft.targetUrl, isActive: true },
    select: { code: true },
  }) : null;
  const available = draft && (!draft.linkId || saved);
  return <main className={main}>
    <section className="brutal-card motion-fade-up w-full max-w-lg">
      <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--text-muted)]">URLsy / ChatGPT</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">
        {!available ? "Request unavailable" : saved ? "Short link created" : "Review your short link"}
      </h1>
      <p className="mt-2 break-all text-sm">Signed in as {session.user.email ?? session.user.name}</p>
      {!available ? <p className="mt-5">Check that you’re using the connected account. If the request expired, ask ChatGPT for a new one.</p> :
        <>
          <dl className="my-6 grid gap-2 text-sm">
            <dt className="font-bold">Destination</dt>
            <dd dir="ltr" className="break-all border-2 border-black bg-[var(--surface-2)] p-3 font-mono">{draft.targetUrl}</dd>
            <dt className="mt-2 font-bold">Short link</dt>
            <dd className="break-all">{saved || draft.alias ? c.issuer + "/" + (saved?.code ?? draft.alias) : "URLsy will generate a random code"}</dd>
            <dt className="mt-2 font-bold">Link expiry</dt>
            <dd>{draft.expiresAt?.toUTCString() ?? "No expiry"}</dd>
          </dl>
          {!saved && <ReviewActions id={id} validUntil={draft.validUntil.toUTCString()} />}
        </>}
      <Link href="/dashboard" className="focus-ring mt-5 inline-block text-sm font-bold underline">Go to dashboard</Link>
    </section>
  </main>;
}
