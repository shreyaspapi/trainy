import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Support",
  description: "Get help with Trainy.",
  alternates: { canonical: "/support" },
};

export default function SupportPage() {
  return (
    <LegalPage title="Support">
      <section>
        <p>
          Something not working, or a train showing the wrong platform? Email{" "}
          <a href="mailto:shreyas@trainy.co.in">shreyas@trainy.co.in</a> with the train number and date, and we will
          reply as soon as we can.
        </p>
      </section>

      <section>
        <h2>How do I add a train?</h2>
        <p>Tap the search button, then enter your 10-digit PNR or a 5-digit train number and the date it leaves.</p>
      </section>

      <section>
        <h2>How do I follow a friend&apos;s train?</h2>
        <p>
          Sign in with Apple, open Friends and tap Add Friend. Enter the 6-character code your friend sent you. Your
          friend gets their code from Share on their Friends tab.
        </p>
      </section>

      <section>
        <h2>Why does the position say it is estimated?</h2>
        <p>
          Live readings arrive every few minutes. In between, Trainy estimates where the train is from its last reading
          and the timetable.
        </p>
      </section>

      <section>
        <h2>How do I delete my account?</h2>
        <p>
          Open Profile and tap Delete Account. Everything stored with your account is deleted. See the{" "}
          <a href="/privacy">Privacy Policy</a> for details.
        </p>
      </section>

      <section>
        <p className="text-white/60">Trainy is not affiliated with Indian Railways or IRCTC.</p>
      </section>
    </LegalPage>
  );
}
