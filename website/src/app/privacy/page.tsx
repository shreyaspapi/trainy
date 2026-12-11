import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "What Trainy stores, why, and how to delete it.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="10 December 2026">
      <section>
        <p>
          Trainy is an iPhone app for following Indian trains. It has no ads, does not track you across other apps or
          websites, and does not sell or rent your data. The app contains no third-party analytics or advertising code.
        </p>
      </section>

      <section>
        <h2>What stays on your phone</h2>
        <p>
          The trains you add, their PNRs, the friends you follow and your Passport history are stored on your iPhone. If
          you do not sign in, they are not copied to our server.
        </p>
      </section>

      <section>
        <h2>Location</h2>
        <p>
          Location is optional. The app asks for it, While Using the App only, the first time you open a train that is
          running. It is used on your iPhone to show where you are on the map and, when you are riding that train, to
          place the train exactly where you are. Your location is never sent to Trainy or anyone else. If you say no,
          everything else works as before.
        </p>
      </section>

      <section>
        <h2>Looking up trains and PNRs</h2>
        <p>
          To show a train or a booking, the app sends the train number, date or PNR you entered to our server at
          api.trainy.co.in. Our server asks a rail data provider for the answer and passes it back. Train information is
          cached so many people can be answered with one lookup. A PNR result is kept in memory for a short time to avoid
          asking again, and is not linked to you or your account.
        </p>
      </section>

      <section>
        <h2>Sharing your trains</h2>
        <p>
          If you create a share code, our server stores the first name you entered and the trains you share: train
          number, date, and the stations you travel between. Anyone you give the code to can see them. Your PNR, coach
          and seat are never shared. A share is removed 45 days after its last update or last trip, and Stop Sharing
          removes it straight away.
        </p>
      </section>

      <section>
        <h2>Sign in with Apple</h2>
        <p>
          Signing in is needed to follow friends and to back up your data. From Apple we receive an anonymous user
          identifier and, if you choose to share it, your name. We do not ask for your email address.
        </p>
        <p className="mt-3">While you are signed in, your account stores:</p>
        <ul className="mt-2">
          <li>your name</li>
          <li>the trains you follow, with their PNRs</li>
          <li>the share codes of friends you follow, and trains you added for friends</li>
          <li>your Passport history of past journeys</li>
          <li>your own share code</li>
        </ul>
        <p className="mt-3">
          This is used only to restore and sync your data on your devices. It is not used for advertising and is not
          shared with anyone.
        </p>
      </section>

      <section>
        <h2>Purchases</h2>
        <p>
          Trainy Pro is bought through the App Store, and payments are handled by Apple. Trainy never sees your card or
          payment details. Whether you have Pro is checked on your iPhone, from the purchase records Apple provides.
        </p>
      </section>

      <section>
        <h2>Alerts and the Lock Screen</h2>
        <p>
          If you turn on alerts or use Live Activities, your iPhone gives Trainy a push token from Apple. Our server
          stores that token with your alert settings and the trains you follow (train number, date, boarding and
          destination station, and the PNR if you entered one), so it can tell you about platforms, delays, chart
          preparation and arrival. It first checks the token with Apple by sending it a silent notification you
          don&apos;t see. This is not linked to your name or account. It is replaced each time the app updates it,
          and deleted after 30 days without an update, or when you turn alerts off and have no train set to go live.
        </p>
        <p className="mt-3">
          When you put a train on your Lock Screen, the server stores that Live Activity&apos;s push token and the one
          train it shows, without a PNR, and deletes it when the journey ends or after 2 days. When you set trains to
          go live by themselves, it stores a second token from Apple that lets it start a Live Activity, with those
          trains (no PNR), and deletes it after 30 days without an update. Push tokens are only sent to Apple.
        </p>
      </section>

      <section>
        <h2>Deleting your data</h2>
        <ul>
          <li>
            In the app, open Profile and tap Delete Account. Your account and everything stored with it are deleted from
            our server, your share code stops working, and Trainy&apos;s access to your Apple ID is revoked.
          </li>
          <li>Profile also has an option to erase the data on your phone.</li>
          <li>
            You can also email <a href="mailto:shreyas@trainy.co.in">shreyas@trainy.co.in</a> and we will delete your
            data.
          </li>
        </ul>
      </section>

      <section>
        <h2>Service providers</h2>
        <p>
          Our server runs on Microsoft Azure, which keeps standard request logs (such as IP address and time) for a
          limited period for security and to fix problems. Train and PNR information comes from third-party rail data
          providers, which receive the train number, date or PNR being looked up, but nothing that identifies you. This
          website uses Cloudflare Web Analytics and Rybbit to count visits. Neither uses cookies, and neither is in
          the app.
        </p>
      </section>

      <section>
        <h2>Children</h2>
        <p>Trainy is not directed at children under 13 and does not knowingly collect their data.</p>
      </section>

      <section>
        <h2>Changes and contact</h2>
        <p>
          If this policy changes, the new version will be posted here with a new date. Questions about privacy:{" "}
          <a href="mailto:shreyas@trainy.co.in">shreyas@trainy.co.in</a>.
        </p>
        <p className="mt-3">Trainy is not affiliated with Indian Railways or IRCTC.</p>
      </section>
    </LegalPage>
  );
}
