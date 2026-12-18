import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { LoginCard } from "@/app/components/auth/LoginCard";
import { config, cookieName, creationEnabled, decide, disconnect, unseal } from "@/lib/chatgpt/oauth";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const metadata = { title: "ChatGPT connection", robots: { index: false, follow: false } };
const path = "/connect/chatgpt";
const main = "flex min-h-screen items-center justify-center px-4 py-10 sm:px-6";
const button = "brutal-btn brutal-btn-md brutal-btn-secondary focus-ring";

async function pendingConsent() {
  const c = config();
  const cookie = (await cookies()).get(cookieName)?.value;
  return c && cookie ? unseal(cookie, c) : null;
}

export default async function ConnectChatGPT() {
  if (!config()) notFound();
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    async function login() {
      "use server";
      await signIn("google", { redirectTo: path });
    }
    return <main className={main}>
      <LoginCard googleConfigured={Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)}
        onGoogleSignIn={login} />
    </main>;
  }

  const pending = await pendingConsent();
  const consentId = pending?.id;
  const canRequest = pending?.scope.split(" ").includes("links:create");
  if (canRequest && !creationEnabled()) notFound();
  const connected = await db.chatGptGrant.findFirst({
    where: { userId, refreshHash: { not: null }, expiresAt: { gt: new Date() } },
    select: { id: true },
  });

  async function submit(data: FormData) {
    "use server";
    const c = config();
    if (!c || !userId || (await auth())?.user?.id !== userId) redirect(path);
    const action = data.get("decision");
    const current = await pendingConsent();
    if (action === "disconnect") {
      await disconnect(userId);
      (await cookies()).set(cookieName, "", { path: "/", secure: true, httpOnly: true, maxAge: 0 });
      redirect(path);
    }
    if (!current || (current.scope.split(" ").includes("links:create") && !creationEnabled()) || current.id !== consentId || (action !== "allow" && action !== "deny")) redirect(path);
    const destination = await decide(current, userId, action === "allow", c);
    (await cookies()).set(cookieName, "", { path: "/", secure: true, httpOnly: true, maxAge: 0 });
    redirect(destination.href);
  }

  return <main className={main}>
    <section className="brutal-card motion-fade-up w-full max-w-md">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">urlsy.cc</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">
        {pending ? "Connect to ChatGPT?" : "ChatGPT access"}
      </h1>
      <p className="mt-2 break-words text-sm">Signed in as {session.user.email ?? session.user.name ?? "a URLsy user"}</p>
      <form action={submit} className="mt-6 grid gap-4">
        {pending ? <>
          <p>Allow ChatGPT the following access for up to 30 days.</p>
          <ul className="list-disc space-y-2 pl-5 text-sm">
            {pending.scope.split(" ").includes("links:read") &&
              <li>Read short links, destination URLs, click counts, plan and usage</li>}
            {pending.scope.split(" ").includes("analytics:read") &&
              <li>Read aggregate link analytics available on your plan</li>}
            {canRequest && <li>Prepare new links for you to review and publish on URLsy</li>}
          </ul>
          <p className="text-sm text-[var(--text-muted)]">
            {canRequest ? "Only you can publish each link. ChatGPT cannot edit or delete links." :
              "ChatGPT cannot create, edit or delete links."} You can disconnect at urlsy.cc/connect/chatgpt.
          </p>
          <button className="brutal-btn brutal-btn-md brutal-btn-accent focus-ring" name="decision" value="allow">{canRequest ? "Allow access" : "Allow read access"}</button>
          <button className={button} name="decision" value="deny">Cancel</button>
        </> : connected ? <>
          <p>ChatGPT is connected. Disconnecting ends all ChatGPT connections for this account.</p>
          <button className={button} name="decision" value="disconnect">Disconnect ChatGPT</button>
        </> : <p>No active connection. Start a new connection from ChatGPT to authorize access.</p>}
      </form>
    </section>
  </main>;
}
