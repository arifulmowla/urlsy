import Link from "next/link";
import type { Metadata } from "next";
import { PublicPageShell } from "@/app/components/home/PublicPageShell";
import { TextSection } from "@/app/components/marketing/MarketingBlocks";

export const metadata: Metadata = {
  title: "Terms & Conditions | urlsy.cc",
  description: "Read the terms and conditions for using urlsy.cc.",
  alternates: {
    canonical: "/terms",
  },
  openGraph: {
    title: "Terms & Conditions | urlsy.cc",
    description: "Read the terms and conditions for using urlsy.cc.",
    url: "https://urlsy.cc/terms",
    type: "website",
  },
};

export default function TermsPage() {
  return (
    <PublicPageShell
      kicker="Terms"
      title="Terms & Conditions"
      subtitle="The rules and guidelines for using urlsy.cc."
    >
      <p className="text-sm text-[var(--text-muted)]">Last updated 19 December 2026</p>
      <div className="mt-6 space-y-4 [overflow-wrap:anywhere] [&_a]:font-bold [&_a]:underline">
        <TextSection title="Using URLsy">
          <p>These terms apply when you create, manage or follow links using the URLsy website, mobile app or ChatGPT tools. Use the service only if you can agree to these terms. If you act for an organization, you must have authority to do so.</p>
        </TextSection>
        <TextSection title="Public links and guest access">
          <p>A short link and its QR code lead to the destination you choose. Anyone with the code can follow it. Check the destination before sharing it. Only use addresses you are authorized to share. Do not include passwords, personal access tokens or confidential material.</p>
          <p>Guest links rely on a browser cookie or mobile identifier. Losing that identifier may prevent you from managing the link. Signing in through the website can associate guest links with your account. For help with a guest link, contact support with the short code.</p>
        </TextSection>
        <TextSection title="Accounts and ChatGPT">
          <p>Use your own authorized account, protect your login and report unexpected activity promptly. You are responsible for the destinations you publish and for keeping them appropriate as their content changes.</p>
          <p>ChatGPT can prepare a guest review. You must confirm on URLsy before a guest link goes public. Guest reviews allow three creation requests per IP address per UTC day. People on a shared network can share this limit. Guest click totals are available in the original browser.</p>
          <p>With permission, ChatGPT can read your account links, usage and eligible analytics. This connection cannot publish links in your account, change destinations, delete links or purchase subscriptions. You can <Link href="/connect/chatgpt">disconnect ChatGPT</Link> at any time.</p>
        </TextSection>
        <TextSection title="Prohibited use and abuse reports">
          <p>Do not use URLsy for phishing, malware, fraud, spam, harassment, unlawful content, impersonation, privacy violations or infringement of others’ rights. Do not disguise harmful destinations, evade limits, interfere with the service or access another person’s data.</p>
          <p>We may restrict accounts or disable links to address abuse, protect users or meet legal obligations. Report harmful links or request a review at <a href="mailto:support@urlsy.cc">support@urlsy.cc</a>. Include the short code and the reason for your report.</p>
        </TextSection>
        <TextSection title="Plans and billing">
          <p>Free features have usage limits. Pro features include additional analytics. Purchases take place on the URLsy website through Stripe. Review the price, currency, billing interval and renewal terms before confirming a subscription. Recurring subscriptions renew at the agreed interval until cancelled.</p>
          <p>Manage your subscription and check cancellation dates in <Link href="/dashboard/billing">dashboard billing</Link>. Disconnecting ChatGPT or uninstalling the app does not cancel a subscription. Contact support with billing or refund questions. Applicable consumer rights remain in effect.</p>
        </TextSection>
        <TextSection title="Availability and external sites">
          <p>Links can stop working if they expire, are removed or point to unavailable sites. URLsy cannot control third-party content. Review unfamiliar destinations carefully. Click totals and visitor estimates can be affected by automated traffic, network sharing and plan limits. Keep your own copy of important destinations.</p>
        </TextSection>
        <TextSection title="Privacy and changes">
          <p>Read our <Link href="/privacy">privacy policy</Link> and <Link href="/cookies">cookie policy</Link> for information about link tracking and your choices. We publish revised terms here with an updated date. Contact <a href="mailto:support@urlsy.cc">support@urlsy.cc</a> if you have questions.</p>
        </TextSection>
      </div>
    </PublicPageShell>
  );
}
