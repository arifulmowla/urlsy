import Link from "next/link";
import type { Metadata } from "next";
import { PublicPageShell } from "@/app/components/home/PublicPageShell";
import { TextSection } from "@/app/components/marketing/MarketingBlocks";

export const metadata: Metadata = {
  title: "Privacy Policy | urlsy.cc",
  description: "Read how urlsy.cc handles data collection, usage, and protection.",
  alternates: {
    canonical: "/privacy",
  },
  openGraph: {
    title: "Privacy Policy | urlsy.cc",
    description: "Read how urlsy.cc handles data collection, usage, and protection.",
    url: "https://urlsy.cc/privacy",
    type: "website",
  },
};

export default function PrivacyPage() {
  return (
    <PublicPageShell
      kicker="Privacy"
      title="Privacy Policy"
      subtitle="How we collect, use, and protect your information."
    >
      <p className="text-sm text-[var(--text-muted)]">Last updated 19 December 2026</p>
      <div className="mt-6 space-y-4 [overflow-wrap:anywhere] [&_a]:font-bold [&_a]:underline">
        <TextSection title="Who handles your data">
          <p>URLsy operates urlsy.cc, the URLsy mobile app and the optional ChatGPT connection. This policy covers people who create links, manage accounts and follow short links or scan QR codes. Contact URLsy at <a href="mailto:support@urlsy.cc">support@urlsy.cc</a> about your information.</p>
        </TextSection>
        <TextSection title="Accounts and payments">
          <p>When you sign in, we use information from Google or Apple, such as a provider ID, email address, name and profile picture, to authenticate you and connect you to your links. We store account and session information, plan limits and monthly usage. Without sign-in information we cannot provide account features.</p>
          <p>Stripe processes website payments. We use customer and subscription identifiers, billing periods, payment events and plan status to provide paid features and handle billing questions. Enter payment details only on the payment provider’s pages.</p>
        </TextSection>
        <TextSection title="Creating and following links">
          <p>We save the destination, short code, creation source, dates, status and an account or guest identifier. Anyone with the short link or QR code can discover the destination. Avoid private invitations, credentials and confidential information, including in query parameters.</p>
          <p>Following a short link sends a request to URLsy and then to the destination. Our hosting service receives the IP address. Click records can include a salted hash of that address, time, referring page, browser information, device type and approximate country, region and city. We use these records for click counts, visitor estimates, reporting and abuse prevention. Link owners can see counts and, where available, aggregate breakdowns. The destination applies its own privacy practices.</p>
        </TextSection>
        <TextSection title="Guest access">
          <p>We link guest creations to a browser cookie or mobile guest identifier. Signing in through the website can move those links to your account. Anyone using the same browser profile may see recent guest results. Removing the identifier can end your access without deleting the public link.</p>
        </TextSection>
        <TextSection title="Using URLsy in ChatGPT">
          <p>When you request a guest link, ChatGPT sends URLsy the destination. The review address also contains it. You decide whether to create a public link on URLsy. Guest click totals are shown in the original browser. The guest tools do not send your browser cookie or click history to ChatGPT.</p>
          <p>Connecting your account is optional. We store your account ID, client, approved permissions, token hashes and expiration times to verify requests. ChatGPT sends the requested operation and relevant details such as a link ID or time range. Depending on your permission, URLsy can return link IDs, short codes, full destinations, dates, click counts, plan and usage to OpenAI. Pro analytics can include visitor estimates, time trends, referrers, locations and device groups.</p>
          <p>You can <Link href="/connect/chatgpt">disconnect ChatGPT</Link> to revoke all current URLsy grants for that account. Your links remain. Manage existing conversations separately in ChatGPT. See <a href="https://openai.com/policies/privacy-policy/">OpenAI’s privacy policy</a> for its handling of chat data.</p>
        </TextSection>
        <TextSection title="Purposes and service providers">
          <p>We use account, link and payment data to deliver the service you request. Our interests in maintaining reliability, limiting misuse and measuring link traffic guide our use of technical and usage records. We also process records for legal obligations. Optional browser analytics depend on your <Link href="/cookies">analytics choice</Link>.</p>
          <p>Vercel hosts the service and measures performance. Neon stores application data. Google and Apple handle sign-in, Stripe handles billing and OpenAI processes ChatGPT interactions. Where configured, PostHog receives website usage or server events such as sign-in and subscription changes, which may include user IDs and contact details. We may disclose records when legally required. Providers can process data outside your country. Contact us for details about processing locations and applicable safeguards.</p>
        </TextSection>
        <TextSection title="Retention and deletion">
          <p>Web sessions normally expire after 30 days of inactivity. Mobile access tokens last one hour. The guest cookie lasts 30 days after guest creation. ChatGPT authorization lasts up to 30 days. Revocation deletes the grant. Expired grants can remain until the next authorization for that account.</p>
          <p>Deleting an owned link removes its associated click records from the active database. Link expiry stops redirects but does not erase the records. Guest links, click history, monthly usage and request limits have no automatic deletion schedule and may remain indefinitely unless removed. Account and subscription records may also persist after cancellation. Log, backup and billing retention can differ by provider and applicable recordkeeping obligations.</p>
        </TextSection>
        <TextSection title="Your choices">
          <p>You can delete owned links in the dashboard and change optional browser analytics in <Link href="/cookies">cookie settings</Link>. For access, correction, export, objection, restriction or deletion requests, email <a href="mailto:support@urlsy.cc">support@urlsy.cc</a>. Include the relevant account email or short code. Never send passwords or login tokens. We may need to verify ownership. Depending on your location, you may also complain to your local data protection authority.</p>
        </TextSection>
      </div>
    </PublicPageShell>
  );
}
