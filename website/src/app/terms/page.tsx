import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Terms of Use",
  description: "The terms for using Trainy.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Use" updated="17 December 2026">
      <section>
        <p>
          These terms cover the Trainy app for iPhone and Android. By using Trainy you agree to them. On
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
        <h2>Free access</h2>
        <p>
          All features are free. Trainy offers no in-app purchases or subscriptions.
          If you previously subscribed, check your subscription status in your Apple Account or{" "}
          <a href="https://play.google.com/store/account/subscriptions">Google Play</a>.
        </p>
        <p className="mt-3">
          On iPhone, refunds are handled by Apple under its policies; you can ask for one at{" "}
          <a href="https://reportaproblem.apple.com">reportaproblem.apple.com</a>. On Android, refunds are handled by
          Google Play under its{" "}
          <a href="https://support.google.com/googleplay/answer/2479637">refund policies</a>; you can also email{" "}
          <a href="mailto:shreyas@trainy.co.in">shreyas@trainy.co.in</a> for help with a previous purchase.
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
          Please do not misuse the app or its server, for example by automated scraping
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
