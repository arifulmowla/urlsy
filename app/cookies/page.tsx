import Link from "next/link";
import type { Metadata } from "next";
import { CookieChoice } from "./CookieChoice";
import { PublicPageShell } from "@/app/components/home/PublicPageShell";
import { TextSection } from "@/app/components/marketing/MarketingBlocks";

export const metadata: Metadata = {
  title: "Cookie Policy | urlsy.cc",
  description: "Read how urlsy.cc uses cookies and similar technologies.",
  alternates: {
    canonical: "/cookies",
  },
  openGraph: {
    title: "Cookie Policy | urlsy.cc",
    description: "Read how urlsy.cc uses cookies and similar technologies.",
    url: "https://urlsy.cc/cookies",
    type: "website",
  },
};

export default function CookiesPage() {
  return (
    <PublicPageShell
      kicker="Cookies"
      title="Cookie Policy"
      subtitle="How we use cookies to keep urlsy.cc reliable and secure."
    >
      <p className="text-sm text-[var(--text-muted)]">Last updated 19 December 2026</p>
      <div className="mt-6 space-y-4 [overflow-wrap:anywhere] [&_a]:font-bold [&_a]:underline">
        <TextSection title="Choose optional analytics">
          <p>Optional browser analytics are off until you allow them. You can change your choice here at any time. Declining does not prevent you from shortening links, signing in or using the dashboard.</p>
          <CookieChoice />
        </TextSection>
        <TextSection title="Sign-in and security">
          <p>Auth.js uses cookies to keep you signed in, protect form submissions and return you to the right page after login. The session normally lasts up to 30 days of inactivity. Temporary sign-in checks can last up to 15 minutes. Other session cookies can last until your browser session ends.</p>
          <p>When you connect ChatGPT, URLsy uses the secure __Host-urlsy-connect cookie to match your permission request to the browser. It expires after 10 minutes or clears when you finish the decision.</p>
        </TextSection>
        <TextSection title="Guest links">
          <p>The lm_guest_token cookie lets URLsy recognize links made in this browser without an account. It is refreshed for 30 days when you create a guest link. Signing in through the website can transfer guest links to your account and clear this cookie. Clearing it yourself may remove access to guest statistics without deleting your short links.</p>
        </TextSection>
        <TextSection title="Analytics and browser storage">
          <p>We save your choice in this browser’s local storage under urlsy.analytics until you change it or clear site data. When available and allowed, PostHog measures pages viewed and interactions with the service. Events can include your account identifier and profile details when signed in. Browser analytics use memory for the current page. Changing your choice affects future collection.</p>
          <p>Vercel measures site performance. URLsy also processes server requests, counts link visits, enforces usage limits and may record account and billing events separately. The optional browser setting does not turn off these server functions. Our <Link href="/privacy">privacy policy</Link> explains their purpose and retention.</p>
        </TextSection>
        <TextSection title="Managing cookies">
          <p>You can block or remove cookies and local storage through your browser’s site settings. Blocking essential cookies may prevent sign-in, guest access or ChatGPT authorization. Your choice applies to this browser profile. Google, Stripe, OpenAI and external destinations have their own settings when you visit them.</p>
          <p>For help, email <a href="mailto:support@urlsy.cc">support@urlsy.cc</a>.</p>
        </TextSection>
      </div>
    </PublicPageShell>
  );
}
