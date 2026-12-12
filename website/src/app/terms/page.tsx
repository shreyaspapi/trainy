import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Terms of Use",
  description: "The terms for using Trainy and buying Trainy Pro.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Use" updated="12 December 2026">
      <section>
        <p>
          These terms cover the Trainy app for iPhone and Android, and Trainy Pro. By using Trainy you agree to them. On
          iPhone, Apple&apos;s{" "}
          <a href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/">
            Licensed Application End User License Agreement
          </a>{" "}
          (the Standard EULA) also applies. On Android, the{" "}
          <a href="https://play.google.com/about/play-terms/">Google Play Terms of Service</a> also apply. Where these
          terms differ from Apple&apos;s or Google&apos;s, they add to them and do not take away any of your rights under
          them.
        </p>
      </section>

      <section>
        <h2>Trainy Pro</h2>
        <p>Trainy is free to use. Trainy Pro adds more, and is sold in three ways, through the App Store on iPhone and through Google Play on Android:</p>
        <ul className="mt-2">
          <li>
            <strong>Journey Pass</strong>: a one-time purchase that turns on the per-train Pro features (such as the
            arrival forecast, where to stand, platform alerts and the Lock Screen view) for one train you follow, for that
            journey only, from when you buy it until the train arrives.
          </li>
          <li>
            <strong>Season Ticket</strong>: a yearly subscription that turns on every Pro feature on every train. It renews
            automatically each year unless you cancel it before it renews. On iPhone, cancel at least 24 hours before the
            end of the current year; your Apple Account is charged for the renewal within the 24 hours before then. On
            Android, cancel any time before the renewal date; your Google Play payment method is charged on that date.
          </li>
          <li>
            <strong>Lifetime</strong>: a one-time purchase that turns on every Pro feature for as long as Trainy offers
            them.
          </li>
        </ul>
        <p className="mt-3">
          Prices are shown in the app before you buy. On iPhone, payment is taken by Apple and charged to your Apple
          Account, and you can manage or cancel a Season Ticket in Settings, under your Apple Account and Subscriptions.
          On Android, payment is taken by Google Play, and you can manage or cancel a Season Ticket in the Play Store app
          under Payments &amp; subscriptions, or at{" "}
          <a href="https://play.google.com/store/account/subscriptions">play.google.com/store/account/subscriptions</a>.
          Cancelling stops the next renewal; Pro stays on until the end of the year you have paid for.
        </p>
        <p className="mt-3">
          On iPhone, refunds are handled by Apple under its policies; you can ask for one at{" "}
          <a href="https://reportaproblem.apple.com">reportaproblem.apple.com</a>. On Android, refunds are handled by
          Google Play under its{" "}
          <a href="https://support.google.com/googleplay/answer/2479637">refund policies</a>; you can also email{" "}
          <a href="mailto:shreyas@trainy.co.in">shreyas@trainy.co.in</a> and we will help. To restore purchases on a new
          phone, sign in to the same Apple Account or Google account, open Trainy Pro in the app and tap Restore.
        </p>
      </section>

      <section>
        <h2>Train information</h2>
        <p>
          Running status, platforms, delays, coach positions, PNR status and forecasts come from third-party sources and
          from estimates. They can be late, incomplete or wrong. Always check station announcements and official Indian
          Railways sources before you act on them. Trainy is not responsible for a missed train, connection or any loss
          that comes from relying on the information in the app.
        </p>
      </section>

      <section>
        <h2>Using Trainy fairly</h2>
        <p>
          Please do not misuse the app or its server, for example by automated scraping, trying to get around Trainy Pro,
          or interfering with the service for others. Share codes are for people you know; only share your trains with
          people you trust.
        </p>
      </section>

      <section>
        <h2>The service</h2>
        <p>
          Trainy may change, add or remove features over time, and the service may sometimes be unavailable. If a paid
          feature you bought is removed, we will try to offer a fair replacement. To the extent the law allows, the app
          is provided as it is, without warranties beyond those in the Standard EULA or the Google Play Terms of Service and those you have under law.
        </p>
      </section>

      <section>
        <h2>Not affiliated</h2>
        <p>Trainy is an independent app. It is not affiliated with, endorsed by or connected to Indian Railways or IRCTC.</p>
      </section>

      <section>
        <h2>Changes and contact</h2>
        <p>
          If these terms change, the new version will be posted here with a new date. Questions:{" "}
          <a href="mailto:shreyas@trainy.co.in">shreyas@trainy.co.in</a>.
        </p>
      </section>
    </LegalPage>
  );
}
