import type { Metadata } from "next";
import { ANDROID_OPT_IN_URL, ANDROID_TESTERS_GROUP_URL, APP_STORE_URL, PLAY_STORE_URL } from "@/data/trainy";

export const metadata: Metadata = {
  title: "Android beta",
  description: "Help test Trainy for Android: join the testers group, opt in on Google Play and install.",
  alternates: { canonical: "/android" },
};

const STEPS = [
  {
    title: "Join the testers group",
    body: "Opens Google Groups. Use the same Google account as the Play Store on your phone.",
    cta: "Join the group",
    href: ANDROID_TESTERS_GROUP_URL,
  },
  {
    title: "Become a tester",
    body: "Opens Google Play. Tap “Become a tester” to opt in.",
    cta: "Opt in on Google Play",
    href: ANDROID_OPT_IN_URL,
  },
  {
    title: "Install and keep it",
    body: "Install Trainy from Google Play and keep it for 14 days. That is what lets us launch.",
    cta: "Get Trainy on Google Play",
    href: PLAY_STORE_URL,
  },
];

/** The Android closed test: the one link to share while Google's 12-tester, 14-day requirement runs. */
export default function AndroidBetaPage() {
  return (
    <main className="min-h-screen bg-[#05060C] text-white">
      <div className="mx-auto max-w-[1160px] px-6 py-14 sm:py-24 text-center">
        <a href="/" className="text-sm font-semibold text-[#FFD60A] hover:underline">
          Trainy
        </a>

        <p className="mt-10 sm:mt-14 text-[12px] sm:text-[13px] font-bold tracking-[0.18em] text-[#FFD60A]">ANDROID BETA</p>
        <h1 className="mt-4 text-[34px] sm:text-[60px] font-bold leading-[1.08] tracking-[-0.02em]">
          Help test Trainy for Android
        </h1>
        <p className="mx-auto mt-5 max-w-[720px] text-[15px] sm:text-[20px] leading-[1.45] text-white/70">
          Google asks every new app for 12 testers over 14 days before it can go public. Join in three steps and you
          get Trainy before everyone else.
        </p>

        <ol className="mt-10 sm:mt-14 grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-5 text-left">
          {STEPS.map((step, index) => (
            <li
              key={step.title}
              className="flex flex-col items-start gap-3.5 rounded-[24px] border border-white/[0.12] bg-white/[0.06] p-[22px] sm:p-7"
            >
              <span
                aria-hidden="true"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#FFD60A] text-[16px] font-bold text-[#0A0F1F]"
              >
                {index + 1}
              </span>
              <h2 className="text-[19px] sm:text-[22px] font-semibold">{step.title}</h2>
              <p className="text-[15px] leading-[1.45] text-white/70">{step.body}</p>
              <a
                href={step.href}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-auto inline-flex items-center rounded-full bg-[#3B9BFF] hover:bg-[#5AACFF] transition-colors px-6 py-3.5 text-[15px] font-semibold text-white shadow-[0_8px_28px_rgba(59,155,255,0.35)]"
              >
                {step.cta}
              </a>
            </li>
          ))}
        </ol>

        <p className="mt-10 text-[14px] leading-6 text-white/55">
          Found a bug or have an idea?{" "}
          <a href="mailto:shreyas@trainy.co.in" className="underline underline-offset-[3px] hover:text-white">
            shreyas@trainy.co.in
          </a>
          <span aria-hidden="true" className="hidden sm:inline">
            {"   ·   "}
          </span>
          <br className="sm:hidden" />
          On iPhone?{" "}
          <a href={APP_STORE_URL} className="underline underline-offset-[3px] hover:text-white">
            Trainy is on the App Store
          </a>
          .
        </p>
      </div>
    </main>
  );
}
