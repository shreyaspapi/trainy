import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "What Trainy stores, why, and how to delete it.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="1 January 2027">
      <section>
        <p>
          Trainy is an app for following Indian trains, on iPhone and on Android. It has no ads, does not track you
          across other apps or websites, and does not sell or rent your data. The app contains no third-party analytics
          or advertising code. This policy covers both apps; where they differ, it says so.
        </p>
      </section>

      <section>
        <h2>What stays on your phone</h2>
        <p>
          The trains you add, their PNRs, the friends you follow and your Passport history are stored on your phone. If
          you do not sign in, they are not copied to our server.
        </p>
      </section>

      <section>
        <h2>Location</h2>
        <p>
          Location is optional. The app asks for it, only while you use the app, the first time you open a train that
          is running. It is used on your phone to show where you are on the map and, when you are riding that train, to
          place the train exactly where you are. Your location is never sent to Trainy&apos;s server. If you say no,
          everything else works as before.
        </p>
        <p className="mt-3">
          On iPhone the map is Apple Maps. On Android the map, including the dot that shows where you are, is drawn by
          the Google Maps SDK, which handles map data as described in{" "}
          <a href="https://policies.google.com/privacy">Google&apos;s privacy policy</a>.
        </p>
      </section>

      <section>
        <h2>Looking up trains and PNRs</h2>
        <p>
          To show a train or a booking, the app sends the train number, date or PNR you entered to our server at
          api.trainy.co.in. Our server asks a rail data provider for the answer and passes it back. Train information is
          cached so many people can be answered with one lookup. A PNR result is kept in memory for a short time to avoid
          asking again, and is not linked to you or your account. Weather is looked up for stations on your route, never
          for where you are.
        </p>
      </section>

      <section>
        <h2>Sharing your trains</h2>
        <p>
          If you create a share code, our server stores the first name you entered and the trains you share: train
          number, date, and the stations you travel between. Anyone you give the code to can see them, including where
          your train is now. Your PNR, coach and seat are never shared. A share is removed 45 days after its last update
          or last trip, and Stop Sharing removes it straight away.
        </p>
      </section>

      <section>
        <h2>Sign in with Apple</h2>
        <p>
          Signing in is needed to follow friends and to back up your data. From Apple we receive an anonymous user
          identifier and, if you choose to share them, your name and email address. With Hide My Email, the address is
          one Apple makes for Trainy that forwards to you. On Android, you sign in on Apple&apos;s website in a browser
          tab, and Apple sends the result to our server, which passes it back to the app.
        </p>
        <p className="mt-3">While you are signed in, your account stores:</p>
        <ul className="mt-2">
          <li>your name</li>
          <li>
            your email address: the one you shared through Sign in with Apple, or one you entered in Profile instead
          </li>
          <li>the trains you follow, with their PNRs</li>
          <li>the share codes of friends you follow, and trains you added for friends</li>
          <li>your Passport history of past journeys</li>
          <li>your own share code</li>
        </ul>
        <p className="mt-3">
          This is used only to restore and sync your data on your devices. It is not used for advertising and is not
          shared with anyone.
        </p>
        <p className="mt-3">
          Your email address is used only to reply when you contact us for support, or to tell you about a problem with
          your account. We do not send marketing email, friends never see it, and it is not shared with anyone. You can
          change or remove it in Profile at any time, and it is deleted with your account.
        </p>
      </section>

      <section>
        <h2>Free access</h2>
        <p>All features are free. The app does not check purchase records or collect payment details.</p>
      </section>

      <section>
        <h2>Alerts, the Lock Screen and Live Updates</h2>
        <p>
          If you turn on alerts, your phone gives Trainy a push token: from Apple on iPhone, or from Google&apos;s
          Firebase Cloud Messaging on Android. Our server stores that token with your alert settings and the trains you
          follow (train number, date, boarding and destination station, and the PNR if you entered one), so it can tell
          you about platforms, delays, chart preparation and arrival. It first checks the token with Apple or Google,
          without showing you anything. This is not linked to your name or account. It is replaced each time the app
          updates it, and deleted after 30 days without an update (or, if you still have a train coming up, once that
          journey is over, and never later than 120 days), or when you turn alerts off and have no train set to go
          live.
        </p>
        <p className="mt-3">
          On iPhone, when you put a train on your Lock Screen, the server stores that Live Activity&apos;s push token
          and the one train it shows, without a PNR, and deletes it when the journey ends or after 2 days. When you set
          trains to go live by themselves, it stores a second token from Apple that lets it start a Live Activity, with
          those trains (no PNR), and deletes it on the same terms.
        </p>
        <p className="mt-3">
          On Android, when a train is shown as a Live Update or set to go live, the server stores the list of those
          trains (no PNR) with your phone&apos;s push token, so it can keep the Live Update current while Trainy is
          closed. The list is deleted after 30 days without an update.
        </p>
        <p className="mt-3">Push tokens are only ever sent to Apple or Google.</p>
      </section>

      <section>
        <h2>Calendar and alarms</h2>
        <p>
          If you turn on Calendar Sync, Trainy adds an event for each upcoming train to the calendar on your phone. A
          wake-up alarm you set for a journey is kept on your phone. Neither is sent to our server.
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
          providers, which receive the train number, date or PNR being looked up, but nothing that identifies you.
          Weather comes from Apple WeatherKit. Notifications are delivered by Apple (iPhone) and Google Firebase Cloud
          Messaging (Android). On Android, maps are provided by Google Maps. This website
          uses Cloudflare Web Analytics and Rybbit to count visits. Neither uses cookies, and neither is in the app.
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
