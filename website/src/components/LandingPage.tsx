"use client";

import React, { useEffect, useRef, useState } from "react";
import { MotionConfig, motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { ChevronDown, Sparkles, TrainFront } from "lucide-react";
import {
  APP_STORE_URL,
  CREDIBILITY_ITEMS,
  FAQS,
  JOURNEY_PHASES,
  PRICING_PLANS,
  STATION_ROWS,
  type JourneyPhaseId,
} from "@/data/trainy";
import { TrainyLogoIcon } from "@/components/TrainyPhones";
import {
  ForecastPhone,
  FriendsPhone,
  LiveMapPhone,
  PassportCard,
  TrainDetailPhone,
  WhereToStandPhone,
} from "@/components/FigmaScreens";

const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];

const FLAP_STATES = [
  { chars: ["0", "4", "H", "R", "S"], avg: "19 MIN AVG", train: "12951 RAJDHANI", route: "MMCT–NDLS" },
  { chars: ["1", "2", "H", "R", "S"], avg: "24 MIN AVG", train: "12302 RAJDHANI", route: "NDLS–HWH" },
  { chars: ["0", "2", "H", "R", "S"], avg: "08 MIN AVG", train: "20607 VANDE BHARAT", route: "SBC–MAS" },
];

function SplitFlapDelayBoard() {
  const [idx, setIdx] = useState(0);
  const reduceMotion = useReducedMotion();

  // With reduced motion the board only changes when clicked.
  useEffect(() => {
    if (reduceMotion) return;
    const id = setInterval(() => setIdx((prev) => (prev + 1) % FLAP_STATES.length), 4200);
    return () => clearInterval(id);
  }, [reduceMotion]);

  const current = FLAP_STATES[idx];

  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.25 }}
      transition={{ duration: 0.65, ease: EASE_OUT_EXPO }}
      onClick={() => setIdx((prev) => (prev + 1) % FLAP_STATES.length)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setIdx((prev) => (prev + 1) % FLAP_STATES.length);
        }
      }}
      aria-label="Interactive split-flap delay report board. Click to cycle journeys."
      className="group cursor-pointer rounded-[28px] bg-gradient-to-b from-[#170857] to-[#0F043B] p-8 sm:p-11 flex flex-col justify-between min-h-[410px] sm:min-h-[440px] text-white select-none ring-1 ring-white/10 hover:ring-white/20 transition-all"
    >
      <p className="text-[18px] font-semibold leading-snug max-w-[360px]">
        Add up your time on trains. And the time lost to delays.
      </p>

      <div className="space-y-4 my-6">
        <div className="flex items-center justify-between text-[13px] border-b border-white/15 pb-3">
          <span className="font-bold tracking-[0.16em]">TRAINY</span>
          <span className="font-semibold text-[#8B7BE8]">Delay Report</span>
        </div>

        {/* Mechanical Solari Split-Flap Character Tiles */}
        <div className="grid grid-cols-5 gap-2 sm:gap-2.5" style={{ perspective: 700 }}>
          {current.chars.map((ch, i) => {
            const bright = i < 2;
            return (
              <div
                key={`${i}-${ch}`}
                className="relative h-[78px] sm:h-[104px] rounded-xl bg-gradient-to-b from-[#1C1447] to-[#110C2E] border border-white/12 flex items-center justify-center overflow-hidden shadow-inner"
              >
                <motion.span
                  key={`${idx}-${i}-${ch}`}
                  initial={{ rotateX: -85, opacity: 0.3 }}
                  animate={{ rotateX: 0, opacity: 1 }}
                  transition={{
                    duration: 0.34,
                    delay: i * 0.055,
                    ease: EASE_OUT_EXPO,
                  }}
                  className={`font-mono font-bold text-[38px] sm:text-[54px] leading-none ${
                    bright ? "text-white" : "text-[#6D62A6]"
                  }`}
                >
                  {ch}
                </motion.span>
                {/* Mechanical center hinge */}
                <div className="pointer-events-none absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 bg-[#08031E]/85" />
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between font-mono text-[11px] sm:text-[13px] font-bold tracking-wide pt-1">
          <span className="text-[#A295E8]">{current.avg}</span>
          <span className="text-[#A295E8] hidden sm:inline">{current.train}</span>
          <span className="text-[#F5C518]">{current.route}</span>
        </div>
      </div>
    </motion.div>
  );
}

/** `reducedMotion="user"` turns Framer Motion's movement off for visitors who ask for less motion; fades remain. */
export default function LandingPage() {
  return (
    <MotionConfig reducedMotion="user">
      <LandingContent />
    </MotionConfig>
  );
}

function LandingContent() {
  const reduceMotion = useReducedMotion();
  const [activePhase, setActivePhase] = useState<JourneyPhaseId>("before");
  const [favCoach, setFavCoach] = useState("B4");
  const [navScrolled, setNavScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setNavScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const heroStageRef = useRef<HTMLDivElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: heroStageRef,
    offset: ["start end", "end start"],
  });
  // Scroll-linked drift isn't an animation MotionConfig can stop, so it is flattened here.
  const driftUp = useTransform(scrollYProgress, [0, 1], reduceMotion ? [0, 0] : [22, -26]);
  const driftDown = useTransform(scrollYProgress, [0, 1], reduceMotion ? [0, 0] : [-18, 24]);

  const phase = JOURNEY_PHASES.find((p) => p.id === activePhase) || JOURNEY_PHASES[0];

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-[#05060C] text-white">
      {/* =========================================================
          1. TOP PASSPORT ANNOUNCEMENT RIBBON
      ========================================================= */}
      <div className="w-full bg-gradient-to-r from-[#0C1536] via-[#101D47] to-[#0C1536] border-b border-white/[0.06] py-2.5 px-4">
        <a
          href="#passport"
          className="mx-auto max-w-[1060px] flex items-center justify-center gap-2.5 text-[12.5px] sm:text-[13px] hover:opacity-90 transition-opacity"
        >
          <span className="w-[7px] h-[7px] rounded-full bg-[#F5C518] shrink-0" />
          <span className="font-semibold text-white">2026 Trainy Passport</span>
          <span className="text-[#6E7EA8]">·</span>
          <span className="font-medium text-[#9CC0FF]">Preview your rail history →</span>
        </a>
      </div>

      {/* =========================================================
          2. ADAPTIVE NAVIGATION (Transparent at top -> Floating Dark Glass Pill on scroll)
      ========================================================= */}
      <header className="sticky top-4 z-50 mt-3 sm:mt-5 px-4 pointer-events-none">
        <nav
          aria-label="Primary navigation"
          className={`pointer-events-auto mx-auto w-full rounded-full flex items-center justify-between gap-4 sm:gap-8 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            navScrolled
              ? "max-w-[660px] bg-[#0D101B]/88 backdrop-blur-2xl px-3 py-2 ring-1 ring-white/[0.14] shadow-[0_18px_48px_rgba(0,0,0,0.52)]"
              : "max-w-[1060px] bg-transparent px-2 py-2 ring-1 ring-transparent shadow-none"
          }`}
        >
          <a href="#" className="flex items-center gap-2.5 pl-1.5 shrink-0">
            <TrainyLogoIcon className="w-[30px] h-[30px]" />
            <span className="text-[16px] font-bold tracking-tight text-white">Trainy</span>
          </a>

          <div className="hidden md:flex items-center gap-6 text-[14px] font-medium text-white/65">
            <a href="#features" className="hover:text-white transition-colors">
              Features
            </a>
            <a href="#friends" className="hover:text-white transition-colors">
              Friends
            </a>
            <a href="#passport" className="hover:text-white transition-colors">
              Passport
            </a>
            <a href="#pro" className="hover:text-white transition-colors">
              Pro
            </a>
            <a href="#faq" className="hover:text-white transition-colors">
              FAQ
            </a>
          </div>

          <a
            href={APP_STORE_URL}
            className={`rounded-full text-[13px] font-semibold px-4 py-2 transition-all duration-300 shrink-0 ${
              navScrolled
                ? "bg-white text-[#0B0D14] hover:bg-[#E7ECF5]"
                : "bg-white/[0.10] text-white ring-1 ring-white/[0.16] hover:bg-white/[0.18]"
            }`}
          >
            Get the app
          </a>
        </nav>
      </header>

      <main>
        {/* =========================================================
            3. CINEMATIC OBSIDIAN HERO + INTERACTIVE JOURNEY DOCK
        ========================================================= */}
        <section
          aria-labelledby="hero-heading"
          className="relative pt-14 sm:pt-16 pb-16 sm:pb-20 px-5 sm:px-8 overflow-x-clip bg-[#05060C]"
        >
          {/* Subtle atmospheric deep indigo aura (no loud yellow flood) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-[280px] -translate-x-1/2 w-[960px] h-[640px] rounded-full bg-[#1E3A8A]/25 blur-[130px]"
          />

          <div className="relative z-10 mx-auto max-w-[1120px] flex flex-col items-center text-center">
            <motion.h1
              id="hero-heading"
              initial={{ y: 12 }}
              animate={{ y: 0 }}
              transition={{ duration: 0.6, ease: EASE_OUT_EXPO }}
              className="text-[38px] sm:text-[64px] lg:text-[72px] font-bold tracking-[-0.035em] leading-[1.06] text-white max-w-[920px]"
            >
              Know your train.
              <span className="block text-[#C9D1E0]">Before the platform board.</span>
            </motion.h1>

            <motion.p
              initial={{ y: 10 }}
              animate={{ y: 0 }}
              transition={{ duration: 0.6, delay: 0.06, ease: EASE_OUT_EXPO }}
              className="mt-5 text-[15.5px] sm:text-[20px] text-[#9AA2B5] max-w-[650px] leading-[1.5]"
            >
              Live position, platform numbers, coach spots, and delay forecasts for Indian
              Railways, in one iPhone app.
            </motion.p>

            {/* App Store download badge */}
            <motion.div
              initial={{ y: 8 }}
              animate={{ y: 0 }}
              transition={{ duration: 0.6, delay: 0.1, ease: EASE_OUT_EXPO }}
              className="mt-8 flex flex-col items-center gap-3"
            >
              <a
                href={APP_STORE_URL}
                aria-label="Download Trainy on the App Store"
                className="inline-flex items-center gap-2.5 rounded-[14px] bg-black border border-[#A6A6A6] pl-4 pr-5 h-[56px] text-white hover:bg-[#111] hover:border-white transition-colors"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" className="w-[26px] h-[26px] fill-white -mt-1">
                  <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
                </svg>
                <span className="flex flex-col items-start text-left leading-none">
                  <span className="text-[11px] font-medium tracking-[0.01em]">Download on the</span>
                  <span className="mt-[3px] text-[23px] font-semibold tracking-[-0.02em]">App Store</span>
                </span>
              </a>
              <p className="text-[12.5px] text-[#7B8499]">
                Free on iPhone · 7,300+ stations · PNR sync
              </p>
            </motion.div>

            {/* Hero Stage: Centerpiece iPhone + 4 Parallax Telemetry Cards + Floating Journey Dock */}
            <div
              ref={heroStageRef}
              className="relative mt-10 sm:mt-12 w-full flex flex-col items-center"
            >
              <div className="relative w-full max-w-[1100px] flex items-center justify-center min-h-[650px] sm:min-h-[710px]">
                {/* Left Ambient Telemetry Cards (Desktop) */}
                <motion.div
                  style={{ y: driftUp }}
                  className="hidden lg:flex flex-col gap-5 absolute left-2 xl:left-6 top-24 w-[274px] text-left z-10"
                >
                  <div className="rounded-[20px] bg-[#0E121E]/85 backdrop-blur-xl border border-white/[0.09] p-5 shadow-2xl">
                    <div className="text-[10.5px] font-semibold tracking-[0.09em] text-[#7C859C] uppercase">
                      {phase.leftTop.eyebrow}
                    </div>
                    <div className="mt-2 flex items-center gap-2.5">
                      {phase.leftTop.badge && (
                        <span className="rounded-lg bg-[#F5C518]/15 border border-[#F5C518]/45 px-2.5 py-1 font-mono text-[16px] font-bold text-[#F5C518]">
                          {phase.leftTop.badge}
                        </span>
                      )}
                      <span className="text-[26px] font-bold tracking-tight text-white tabular-nums">
                        {phase.leftTop.value}
                      </span>
                    </div>
                    <p className="mt-2 text-[13px] text-[#8C95AA]">{phase.leftTop.sub}</p>
                  </div>

                  <div className="ml-6 rounded-[20px] bg-[#0E121E]/85 backdrop-blur-xl border border-white/[0.09] p-5 shadow-2xl">
                    <div className="text-[10.5px] font-semibold tracking-[0.09em] text-[#7C859C] uppercase">
                      {phase.leftBot.eyebrow}
                    </div>
                    <div className="mt-1.5 text-[26px] font-bold tracking-tight text-[#E5EAF5] tabular-nums">
                      {phase.leftBot.value}
                    </div>
                    <div className="mt-2.5 flex items-center gap-1.5 h-1.5">
                      <span
                        className="h-full rounded-full bg-[#30D158] transition-all duration-500"
                        style={{ width: `${phase.leftBot.bars[0]}%` }}
                      />
                      <span
                        className="h-full rounded-full bg-[#F5C518] transition-all duration-500"
                        style={{ width: `${phase.leftBot.bars[1]}%` }}
                      />
                      <span
                        className="h-full rounded-full bg-[#FF6B4A] transition-all duration-500"
                        style={{ width: `${phase.leftBot.bars[2]}%` }}
                      />
                    </div>
                    <p className="mt-2 text-[13px] text-[#8C95AA]">{phase.leftBot.sub}</p>
                  </div>
                </motion.div>

                {/* Centerpiece iPhone (Interactive crossfade by Journey Phase) */}
                {/* All four screens stay mounted and load up front, so switching
                    phases is an instant crossfade instead of a fresh download. */}
                <div className="relative z-20 w-[300px] sm:w-[330px] h-[620px] sm:h-[678px]">
                  {(
                    [
                      ["before", LiveMapPhone],
                      ["station", WhereToStandPhone],
                      ["onboard", TrainDetailPhone],
                      ["after", FriendsPhone],
                    ] as const
                  ).map(([id, Phone]) => {
                    const on = activePhase === id;
                    return (
                      <motion.div
                        key={id}
                        className="absolute inset-0"
                        aria-hidden={!on}
                        initial={false}
                        animate={{ opacity: on ? 1 : 0, y: on ? 0 : 10, scale: on ? 1 : 0.985 }}
                        transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
                        style={{ pointerEvents: on ? "auto" : "none" }}
                      >
                        <Phone
                          className="w-full h-full"
                          priority={id === "before" ? "high" : "eager"}
                        />
                      </motion.div>
                    );
                  })}
                </div>

                {/* Right Ambient Telemetry Cards (Desktop) */}
                <motion.div
                  style={{ y: driftDown }}
                  className="hidden lg:flex flex-col gap-5 absolute right-2 xl:right-6 top-28 w-[274px] text-left z-10"
                >
                  <div className="rounded-[20px] bg-[#0E121E]/85 backdrop-blur-xl border border-white/[0.09] p-5 shadow-2xl">
                    <div className="text-[10.5px] font-semibold tracking-[0.09em] text-[#7C859C] uppercase">
                      {phase.rightTop.eyebrow}
                    </div>
                    <div className="mt-1.5 text-[26px] font-bold tracking-tight text-white">
                      {phase.rightTop.value}
                    </div>
                    <p className="mt-2 text-[13px] text-[#8C95AA]">{phase.rightTop.sub}</p>
                  </div>

                  <div className="-ml-6 rounded-[20px] bg-[#0E121E]/85 backdrop-blur-xl border border-white/[0.09] p-5 shadow-2xl">
                    <div className="text-[10.5px] font-semibold tracking-[0.09em] text-[#7C859C] uppercase">
                      {phase.rightBot.eyebrow}
                    </div>
                    <div
                      className={`mt-1.5 text-[26px] font-bold tracking-tight tabular-nums ${
                        phase.rightBot.accent === "green"
                          ? "text-[#30D158]"
                          : phase.rightBot.accent === "blue"
                            ? "text-[#6EA8FF]"
                            : "text-white"
                      }`}
                    >
                      {phase.rightBot.value}
                    </div>
                    <p className="mt-2 text-[13px] text-[#8C95AA]">{phase.rightBot.sub}</p>
                  </div>
                </motion.div>

              </div>

              {/* Mobile 2x2 Telemetry Grid */}
              <div className="grid grid-cols-2 gap-2.5 w-full max-w-[380px] mt-4 lg:hidden text-left">
                <div className="rounded-2xl bg-[#0E121E] border border-white/[0.08] p-3.5">
                  <div className="text-[9.5px] font-semibold tracking-wider text-[#7C859C] uppercase">
                    {phase.leftTop.eyebrow}
                  </div>
                  <div className="mt-1 text-[19px] font-bold text-[#F5C518] font-mono">
                    {phase.leftTop.badge || phase.leftTop.value}
                  </div>
                  <div className="text-[11px] text-[#8C95AA] mt-0.5 truncate">{phase.leftTop.sub}</div>
                </div>
                <div className="rounded-2xl bg-[#0E121E] border border-white/[0.08] p-3.5">
                  <div className="text-[9.5px] font-semibold tracking-wider text-[#7C859C] uppercase">
                    {phase.rightTop.eyebrow}
                  </div>
                  <div className="mt-1 text-[19px] font-bold text-white">{phase.rightTop.value}</div>
                  <div className="text-[11px] text-[#8C95AA] mt-0.5 truncate">{phase.rightTop.sub}</div>
                </div>
                <div className="rounded-2xl bg-[#0E121E] border border-white/[0.08] p-3.5">
                  <div className="text-[9.5px] font-semibold tracking-wider text-[#7C859C] uppercase">
                    {phase.leftBot.eyebrow}
                  </div>
                  <div className="mt-1 text-[19px] font-bold text-white">{phase.leftBot.value}</div>
                  <div className="text-[11px] text-[#8C95AA] mt-0.5 truncate">{phase.leftBot.sub}</div>
                </div>
                <div className="rounded-2xl bg-[#0E121E] border border-white/[0.08] p-3.5">
                  <div className="text-[9.5px] font-semibold tracking-wider text-[#7C859C] uppercase">
                    {phase.rightBot.eyebrow}
                  </div>
                  <div className="mt-1 text-[19px] font-bold text-[#6EA8FF] tabular-nums">
                    {phase.rightBot.value}
                  </div>
                  <div className="text-[11px] text-[#8C95AA] mt-0.5 truncate">{phase.rightBot.sub}</div>
                </div>
              </div>
              <div className="sticky bottom-5 sm:bottom-8 z-30 mt-8 flex justify-center w-full pointer-events-none">
                <div className="pointer-events-auto max-w-[94vw]">
                  {/* Journey dock: pinned to the bottom of the screen while the hero is
                      in view, then settles under the phone (it never covers the phone). */}
                  <div
                    role="tablist"
                    aria-label="Train journey stages"
                    className="flex items-center gap-1 rounded-full bg-[#0F1320]/95 backdrop-blur-2xl border border-white/[0.16] p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.65)] max-w-[94vw]"
                  >
                    {JOURNEY_PHASES.map((tab) => {
                      const isActive = tab.id === activePhase;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setActivePhase(tab.id)}
                          className={`relative rounded-full px-3 sm:px-4 py-2 text-[11.5px] sm:text-[13px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                            isActive ? "text-white font-semibold" : "text-[#9AA2B5] hover:text-white"
                          }`}
                        >
                          {isActive && (
                            <motion.span
                              layoutId="hero-dock-pill"
                              transition={{ type: "spring", stiffness: 360, damping: 30 }}
                              className="absolute inset-0 rounded-full bg-white/[0.14]"
                            />
                          )}
                          <span className="relative z-10 hidden sm:inline">{tab.label}</span>
                          <span className="relative z-10 sm:hidden">{tab.shortLabel}</span>
                        </button>
                      );
                    })}

                    {/* Single iconic subtle signal-yellow CTA pill in Hero */}
                    <a
                      href={APP_STORE_URL}
                      className="rounded-full bg-[#F5C518] hover:bg-[#FFD60A] text-[#141000] text-[11.5px] sm:text-[13px] font-bold px-3.5 sm:px-4 py-2 whitespace-nowrap transition-colors"
                    >
                      <span className="hidden sm:inline">Download</span>
                      <span className="sm:hidden">Get</span>
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* =========================================================
            4. RAIL CREDIBILITY STRIP
        ========================================================= */}
        <section aria-label="Key railway stats" className="bg-[#05060C] pb-20 px-5 sm:px-8">
          <div className="mx-auto max-w-[1060px] grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
            {CREDIBILITY_ITEMS.map((item) => (
              <div
                key={item.stat}
                className="rounded-[20px] bg-[#0C0F19] border border-white/[0.06] px-5 py-6 text-center"
              >
                <div className="text-[20px] sm:text-[22px] font-bold tracking-tight text-white">
                  {item.stat}
                </div>
                <p className="mt-1.5 text-[12.5px] sm:text-[13px] text-[#7F879B] leading-snug">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* =========================================================
            5. DARK EDITORIAL BENTO GRID (1 + 2x2)
        ========================================================= */}
        <section id="features" aria-labelledby="features-heading" className="bg-[#05060C] pt-8 pb-24 px-5 sm:px-8">
          <div className="mx-auto max-w-[1060px]">
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.65, ease: EASE_OUT_EXPO }}
              className="max-w-[760px] mb-12"
            >
              <h2
                id="features-heading"
                className="text-[36px] sm:text-[54px] font-bold tracking-[-0.03em] leading-[1.08] text-white"
              >
                Everything the station board doesn’t tell you.
              </h2>
              <p className="mt-4 text-[17px] sm:text-[19px] text-[#8B93A7] leading-[1.55]">
                Trainy tracks live running status, coach sequence, platform history, and recent
                delay patterns. You know what’s happening before the announcement.
              </p>
            </motion.div>

            {/* Row 1: Full-Width Live Map Bento */}
            <motion.article
              initial={{ opacity: 0, y: 28 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              transition={{ duration: 0.65, ease: EASE_OUT_EXPO }}
              className="group relative rounded-[28px] bg-gradient-to-b from-[#0D1322] to-[#090B12] border border-white/[0.08] hover:border-white/[0.16] transition-colors overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[500px]"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-10 top-12 w-[480px] h-[480px] rounded-full bg-[#3B9BFF]/18 blur-[110px]"
              />
              <div className="lg:col-span-6 p-8 sm:p-12 flex flex-col justify-center relative z-10">
                <span className="text-[12px] font-bold tracking-[0.14em] text-[#6EA8FF] uppercase">
                  LIVE MAP
                </span>
                <h3 className="mt-3 text-[32px] sm:text-[40px] font-bold tracking-[-0.03em] leading-[1.12] text-white">
                  See your train move.
                  <br />
                  Finally.
                </h3>
                <p className="mt-4 text-[16px] sm:text-[17px] text-[#929AB0] leading-[1.58] max-w-[440px]">
                  Every train you’re on or following glides across one live map of India. Tap any
                  route to zoom in with a clean glass sheet showing exact live position and next
                  halt.
                </p>
                <div className="mt-7 flex flex-wrap gap-2.5">
                  {["Live GPS + NTES", "Tap-to-zoom route", "All trips on one map"].map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full bg-white/[0.06] px-3.5 py-1.5 text-[12px] font-medium text-[#C8D0E0]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
              <div className="lg:col-span-6 relative flex items-end justify-center pt-4 lg:pt-10 px-6">
                <div className="translate-y-16 lg:translate-y-20 group-hover:translate-y-12 transition-transform duration-500 ease-out">
                  <LiveMapPhone className="w-[290px] sm:w-[310px] h-[590px]" />
                </div>
              </div>
            </motion.article>

            {/* Row 2: Delay Forecasts + Where to Stand */}
            <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-5">
              <motion.article
                initial={{ opacity: 0, y: 28 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.65, ease: EASE_OUT_EXPO }}
                className="group relative rounded-[28px] bg-gradient-to-b from-[#0B162C] to-[#090B12] border border-white/[0.08] hover:border-white/[0.16] transition-colors overflow-hidden p-8 sm:p-10 h-[580px] sm:h-[620px] flex flex-col justify-between"
              >
                <p className="text-[17px] sm:text-[18px] leading-[1.48] text-[#9099B0] relative z-10">
                  <strong className="font-bold text-white">
                    Delay forecasts. Before you book the cab.
                  </strong>{" "}
                  From your train’s recent runs, Trainy predicts how late it usually arrives, long
                  before the station board updates.
                </p>
                <div className="flex justify-center translate-y-14 group-hover:translate-y-10 transition-transform duration-500 ease-out">
                  <ForecastPhone className="w-[266px] sm:w-[280px] h-[515px]" />
                </div>
              </motion.article>

              <motion.article
                initial={{ opacity: 0, y: 28 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.65, delay: 0.06, ease: EASE_OUT_EXPO }}
                className="group relative rounded-[28px] bg-gradient-to-b from-[#131D4F] via-[#1B1936] to-[#2C1C14] border border-white/[0.08] hover:border-white/[0.16] transition-colors overflow-hidden p-8 sm:p-10 h-[580px] sm:h-[620px] flex flex-col justify-between"
              >
                <p className="text-[17px] sm:text-[18px] leading-[1.48] text-[#B3BAD1] relative z-10">
                  <strong className="font-bold text-white">Stand where B4 stops.</strong> See your
                  coach’s exact position from the engine and a clear platform badge. Wait
                  at the right door, not where the crowd runs.
                </p>
                <div className="flex justify-center translate-y-14 group-hover:translate-y-10 transition-transform duration-500 ease-out">
                  <WhereToStandPhone className="w-[266px] sm:w-[280px] h-[515px]" />
                </div>
              </motion.article>
            </div>

            {/* Row 3: First to Know Alerts Cascade + Big Times & Platform Numbers */}
            <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-5">
              <motion.article
                initial={{ opacity: 0, y: 28 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.65, ease: EASE_OUT_EXPO }}
                className="relative rounded-[28px] bg-gradient-to-b from-[#1A120C] to-[#090B12] border border-white/[0.08] hover:border-white/[0.16] transition-colors overflow-hidden p-8 sm:p-10 min-h-[540px] sm:h-[620px] flex flex-col justify-between"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute right-0 bottom-0 w-[380px] h-[380px] rounded-full bg-[#D97706]/22 blur-[110px]"
                />
                <p className="text-[17px] sm:text-[18px] leading-[1.48] text-[#B8ADA5] relative z-10">
                  <strong className="font-bold text-white">First to know. First to board.</strong>{" "}
                  Hear about platform changes, chart prep, and waitlist confirmations the moment they happen,
                  right on your Lock Screen and Dynamic Island.
                </p>

                {/* Staggered iOS Notification Cascade */}
                <div className="relative z-10 mt-8 space-y-3">
                  {[
                    {
                      title: "Platform assigned · PF 5",
                      sub: "12951 Tejas Rajdhani · Mumbai Central",
                      time: "now",
                      dot: "#F5C518",
                    },
                    {
                      title: "Chart prepared · B4 Berth 23",
                      sub: "Lower berth confirmed · 3A Coach",
                      time: "14m ago",
                      dot: "#30D158",
                    },
                    {
                      title: "WL 3 → CNF",
                      sub: "PNR 852 463 1907 is now confirmed",
                      time: "2h ago",
                      dot: "#30D158",
                    },
                    {
                      title: "Arriving New Delhi in 10 min",
                      sub: "Platform 3 · Get ready at coach B4",
                      time: "Live",
                      dot: "#6EA8FF",
                    },
                  ].map((n, i) => (
                    <motion.div
                      key={n.title}
                      initial={{ opacity: 0, y: -14 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, amount: 0.3 }}
                      transition={{
                        type: "spring",
                        duration: 0.55,
                        bounce: 0.18,
                        delay: i * 0.09,
                      }}
                      className="rounded-[18px] bg-[#141722]/90 backdrop-blur-xl border border-white/10 px-4 py-3.5 flex items-center gap-3.5"
                    >
                      <div
                        className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                        style={{ backgroundColor: `${n.dot}26` }}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: n.dot }}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[14px] font-semibold text-white truncate">
                            {n.title}
                          </span>
                          <span className="text-[11.5px] text-[#7B849B] shrink-0">{n.time}</span>
                        </div>
                        <div className="text-[12.5px] text-[#9BA3B8] truncate mt-0.5">{n.sub}</div>
                      </div>
                    </motion.div>
                  ))}
                </div>
              </motion.article>

              <motion.article
                initial={{ opacity: 0, y: 28 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.65, delay: 0.06, ease: EASE_OUT_EXPO }}
                className="group relative rounded-[28px] bg-gradient-to-b from-[#0B1A16] to-[#090B12] border border-white/[0.08] hover:border-white/[0.16] transition-colors overflow-hidden p-8 sm:p-10 h-[580px] sm:h-[620px] flex flex-col justify-between"
              >
                <p className="text-[17px] sm:text-[18px] leading-[1.48] text-[#91A39E] relative z-10">
                  <strong className="font-bold text-white">
                    Big times. Bigger platform numbers.
                  </strong>{" "}
                  Departure, arrival, delay and coach details you can read at a glance. No more
                  squinting at a flickering station monitor.
                </p>
                <div className="flex justify-center translate-y-14 group-hover:translate-y-10 transition-transform duration-500 ease-out">
                  <TrainDetailPhone className="w-[266px] sm:w-[280px] h-[515px]" />
                </div>
              </motion.article>
            </div>
          </div>
        </section>

        {/* =========================================================
            6. ADD YOUR TRAIN IN SECONDS (Centered Dark Spotlight)
        ========================================================= */}
        <section
          aria-labelledby="import-heading"
          className="bg-[#05060C] pt-12 pb-28 px-5 sm:px-8 text-center"
        >
          <div className="mx-auto max-w-[680px] flex flex-col items-center">
            <div className="flex items-center justify-center gap-3.5 sm:gap-4 mb-6">
              <div className="w-[72px] h-[72px] sm:w-[78px] sm:h-[78px] rounded-[20px] bg-[#0E111C] border border-white/[0.08] flex flex-col items-center justify-center">
                <span className="font-mono text-[14px] font-bold text-[#8F98AD]">12951</span>
                <span className="text-[10.5px] font-medium text-[#697288] mt-0.5">Train No.</span>
              </div>
              <div className="w-[88px] h-[88px] sm:w-[96px] sm:h-[96px] rounded-[24px] bg-gradient-to-b from-[#1A2238] to-[#101422] border border-white/[0.18] shadow-2xl flex flex-col items-center justify-center">
                <span className="font-mono text-[20px] font-bold text-white">PNR</span>
                <span className="text-[11px] font-medium text-[#8B95B0] mt-0.5">10-Digit</span>
              </div>
              <div className="w-[72px] h-[72px] sm:w-[78px] sm:h-[78px] rounded-[20px] bg-[#0E111C] border border-white/[0.08] flex flex-col items-center justify-center">
                <span className="font-mono text-[14px] font-bold text-[#8F98AD]">A → B</span>
                <span className="text-[10.5px] font-medium text-[#697288] mt-0.5">Stations</span>
              </div>
            </div>

            <h2
              id="import-heading"
              className="text-[36px] sm:text-[46px] font-bold tracking-[-0.03em] leading-[1.1] text-white"
            >
              Add your train in seconds.
            </h2>
            <p className="mt-4 text-[16px] sm:text-[18px] text-[#8B93A7] leading-[1.55] max-w-[600px]">
              Paste your 10-digit PNR, type a train number, or pick any two stations. Your coach,
              berth, and live route show up right away. No account needed.
            </p>
            <a
              href={APP_STORE_URL}
              className="mt-7 inline-flex items-center rounded-full bg-white text-[#05060C] text-[15px] font-semibold px-7 py-3.5 hover:bg-[#E7ECF5] transition-colors"
            >
              Download on the App Store
            </a>
          </div>
        </section>

        {/* =========================================================
            7. GALLERY-WHITE SECTION 1: FRIENDS
        ========================================================= */}
        <section
          id="friends"
          aria-labelledby="friends-heading"
          className="bg-white text-[#0B0D14] pt-24 sm:pt-28 pb-16 px-5 sm:px-8"
        >
          <div className="mx-auto max-w-[1060px]">
            <div className="max-w-[740px] mb-11">
              <h2
                id="friends-heading"
                className="text-[36px] sm:text-[54px] font-bold tracking-[-0.03em] leading-[1.08]"
              >
                Share your journey with friends and family.
              </h2>
              <p className="mt-4 text-[17px] sm:text-[19px] text-[#5C6475] leading-[1.55]">
                Trainy Friends lets loved ones follow your train live and get automatic arrival
                alerts. Nobody has to call every hour asking which station just passed.
              </p>
            </div>

            {/* Full-Width Light Bento Card */}
            <div className="group rounded-[28px] bg-[#F5F6FA] border border-[#0B0D14]/[0.05] overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[460px]">
              <div className="lg:col-span-6 p-8 sm:p-12 flex flex-col justify-center">
                <h3 className="text-[28px] sm:text-[34px] font-bold tracking-[-0.025em] leading-[1.15]">
                  Never hear “where has your train reached?” ever again.
                </h3>
                <p className="mt-4 text-[16px] text-[#5C6475] leading-[1.58] max-w-[400px]">
                  Share a single trip code once. Family can watch your train glide across the map
                  and customize alerts for departure, delays, and arrival.
                </p>
              </div>
              <div className="lg:col-span-6 flex items-end justify-center pt-4 lg:pt-10 px-6">
                <div className="translate-y-14 group-hover:translate-y-10 transition-transform duration-500 ease-out">
                  <FriendsPhone className="w-[274px] sm:w-[292px] h-[535px]" />
                </div>
              </div>
            </div>

            {/* 2-Column Light Row: Family Notifications + Shareable Card */}
            <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="rounded-[28px] bg-[#F5F6FA] border border-[#0B0D14]/[0.05] p-8 sm:p-10 flex flex-col justify-between min-h-[420px]">
                <h3 className="text-[18px] font-bold text-[#0A8748] leading-snug max-w-[360px]">
                  Get notified about your loved ones’ trains at the moments that matter.
                </h3>
                <div className="mt-7 space-y-3">
                  {[
                    {
                      title: "Maa is travelling today",
                      sub: "12951 Tejas Rajdhani departs MMCT at 17:00",
                    },
                    {
                      title: "Maa’s train reached Kota Jn",
                      sub: "On time · Next major halt Sawai Madhopur",
                    },
                    {
                      title: "Arriving New Delhi in 10 min",
                      sub: "Platform 3 · Coach B4 · Leave for pickup",
                    },
                  ].map((item, i) => (
                    <motion.div
                      key={item.title}
                      initial={{ opacity: 0, x: -12 }}
                      whileInView={{ opacity: 1, x: 0 }}
                      viewport={{ once: true, amount: 0.3 }}
                      transition={{ duration: 0.45, delay: i * 0.08, ease: EASE_OUT_EXPO }}
                      className="rounded-[18px] bg-white p-3.5 flex items-center gap-3.5 shadow-[0_6px_20px_rgba(11,13,20,0.06)]"
                    >
                      <div className="w-10 h-10 rounded-full bg-[#E06D94] text-white text-[13px] font-bold flex items-center justify-center shrink-0">
                        MA
                      </div>
                      <div className="min-w-0">
                        <div className="text-[14.5px] font-semibold text-[#0B0D14]">
                          {item.title}
                        </div>
                        <div className="text-[12.5px] text-[#646D80] truncate">{item.sub}</div>
                      </div>
                    </motion.div>
                  ))}
                </div>
              </div>

              <div className="rounded-[28px] bg-[#F5F6FA] border border-[#0B0D14]/[0.05] p-8 sm:p-10 flex flex-col justify-between min-h-[420px]">
                <h3 className="text-[18px] font-bold text-[#0070F3] leading-snug max-w-[360px]">
                  Share live rail cards to WhatsApp or Stories that actually look good.
                </h3>

                {/* Sleek Dark Shareable Rail Card */}
                <div className="mt-7 mx-auto w-full max-w-[340px] rounded-[24px] bg-gradient-to-b from-[#0F172E] to-[#090C16] p-6 text-white shadow-[0_20px_44px_rgba(11,13,20,0.18)]">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10.5px] font-bold tracking-wider text-[#8FA3C7]">
                      12951 · TEJAS RAJDHANI
                    </span>
                    <span className="rounded-full bg-[#30D158]/20 px-2.5 py-0.5 text-[10px] font-bold text-[#30D158]">
                      ON TIME
                    </span>
                  </div>

                  <div className="mt-4 flex items-center gap-3">
                    <span className="text-[34px] font-bold tracking-tight">MMCT</span>
                    <span className="text-[22px] font-medium text-[#F5C518]">→</span>
                    <span className="text-[34px] font-bold tracking-tight">NDLS</span>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-2">
                    {[
                      ["COACH", "B4 · 23"],
                      ["PLATFORM", "PF 5"],
                      ["DISTANCE", "1,384 km"],
                    ].map(([k, v]) => (
                      <div key={k}>
                        <div className="text-[9.5px] font-semibold tracking-wider text-[#6F7B96]">
                          {k}
                        </div>
                        <div className="text-[14px] font-bold text-white mt-0.5">{v}</div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
                    <div className="h-full w-[66%] rounded-full bg-[#6EA8FF]" />
                  </div>
                  <div className="mt-3 text-[11.5px] font-medium text-[#808BA3]">
                    Shared live via Trainy · Near Kota Jn
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* =========================================================
            8. GALLERY-WHITE SECTION 2: TRAINY PASSPORT + SPLIT-FLAP
        ========================================================= */}
        <section
          id="passport"
          aria-labelledby="passport-heading"
          className="bg-white text-[#0B0D14] py-16 px-5 sm:px-8"
        >
          <div className="mx-auto max-w-[1060px]">
            <div className="max-w-[740px] mb-11">
              <h2
                id="passport-heading"
                className="text-[36px] sm:text-[54px] font-bold tracking-[-0.03em] leading-[1.08]"
              >
                Look back on your travels with Trainy Passport.
              </h2>
              <p className="mt-4 text-[17px] sm:text-[19px] text-[#5C6475] leading-[1.55]">
                Two trains a year or fifty, Trainy Passport turns every kilometre,
                station, and overnight journey into a record worth keeping.
              </p>
            </div>

            {/* Full-Width Passport Card */}
            <div className="rounded-[28px] bg-[#F5F6FA] border border-[#0B0D14]/[0.05] p-8 sm:p-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-5">
                <h3 className="text-[28px] sm:text-[34px] font-bold tracking-[-0.025em] leading-[1.15]">
                  Your Indian Railways history, on one card.
                </h3>
                <p className="mt-4 text-[16px] text-[#5C6475] leading-[1.58]">
                  Trips, kilometres, hours on board, and every state you’ve crossed. Stamped
                  automatically and ready to share.
                </p>
              </div>
              <div className="lg:col-span-7 flex justify-center lg:justify-end">
                <PassportCard />
              </div>
            </div>

            {/* 2-Column Passport Row: Most-Ridden Train + Mechanical Split-Flap Delay Board */}
            <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="rounded-[28px] bg-[#F5F6FA] border border-[#0B0D14]/[0.05] p-8 sm:p-11 flex flex-col justify-between min-h-[410px] sm:min-h-[440px]">
                <p className="text-[18px] leading-[1.45] text-[#5C6475]">
                  <strong className="font-bold text-[#3B24C6]">
                    Marvel at your most-ridden train.
                  </strong>{" "}
                  Keep track of your favourite routes, coaches, and classes over the years.
                </p>

                <div className="my-6">
                  <div className="text-[13.5px] font-medium text-[#687085]">Most ridden train</div>
                  <div className="text-[36px] sm:text-[42px] font-normal tracking-[-0.03em] text-[#0B0D14] leading-tight mt-1">
                    Tejas Rajdhani
                  </div>
                  <div className="text-[15.5px] font-medium text-[#4E5669] mt-1">
                    14 journeys · 19,376 km · 218 hours
                  </div>

                  {/* Interactive Coach Rake Strip */}
                  <div className="mt-6 flex flex-wrap gap-1.5">
                    {["ENG", "B1", "B2", "B3", "B4", "B5", "A1", "H1"].map((coach) => {
                      const active = favCoach === coach;
                      return (
                        <button
                          key={coach}
                          type="button"
                          onClick={() => setFavCoach(coach)}
                          className={`rounded-[10px] px-3 py-2 font-mono text-[12px] font-bold transition-all cursor-pointer ${
                            active
                              ? "bg-[#0B0D14] text-[#F5C518] shadow-md"
                              : "bg-[#E6E9F2] text-[#5A6275] hover:bg-[#D8DCEA]"
                          }`}
                        >
                          {coach}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-3 text-[13px] font-medium text-[#6B748A]">
                    Favourite berth: Coach {favCoach} · Lower · 3A · MMCT ⇄ NDLS
                  </div>
                </div>
              </div>

              <SplitFlapDelayBoard />
            </div>
          </div>
        </section>

        {/* =========================================================
            9. LIVE INDIAN RAILWAY STATION TICKER (3-Row Marquee)
        ========================================================= */}
        <section
          aria-labelledby="stations-heading"
          className="bg-white text-[#0B0D14] pt-14 pb-24 px-5 sm:px-8 text-center"
        >
          <div className="mx-auto max-w-[1060px] flex flex-col items-center">
            <div className="relative w-full overflow-hidden marquee-mask py-3">
              <div className="space-y-3">
                {STATION_ROWS.map((row, rIdx) => {
                  const animClass =
                    rIdx === 0
                      ? "animate-marquee-left-slow"
                      : rIdx === 1
                        ? "animate-marquee-right-slow"
                        : "animate-marquee-left-med";
                  const doubled = [...row, ...row];
                  return (
                    <div key={rIdx} className={`flex w-max gap-3 ${animClass}`}>
                      {doubled.map((st, idx) => {
                        const dotCol =
                          st.status === "good"
                            ? "bg-[#30D158]"
                            : st.status === "warn"
                              ? "bg-[#F5A524]"
                              : "bg-[#EF4444]";
                        return (
                          <div
                            key={`${st.code}-${idx}`}
                            className="flex items-center gap-2.5 rounded-[14px] bg-[#F5F6FA] border border-[#0B0D14]/[0.06] px-4 sm:px-5 py-2.5 sm:py-3 shrink-0"
                          >
                            <span className={`w-2 h-2 rounded-full ${dotCol}`} />
                            <span className="font-mono text-[15px] sm:text-[17px] font-bold text-[#0B0D14]">
                              {st.code}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>

              {/* Centered Floating Trainy Emblem Medallion */}
              <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[78px] h-[78px] sm:w-[86px] sm:h-[86px] rounded-[24px] bg-gradient-to-b from-[#131726] to-[#070912] border border-white/15 shadow-[0_18px_40px_rgba(11,13,20,0.28)] flex items-center justify-center">
                <TrainyLogoIcon className="w-[44px] h-[44px]" />
              </div>
            </div>

            <h2
              id="stations-heading"
              className="mt-7 text-[32px] sm:text-[42px] font-bold tracking-[-0.03em] leading-[1.12] max-w-[680px]"
            >
              Know what’s happening at any station. Right now.
            </h2>
            <p className="mt-3 text-[16px] sm:text-[17px] text-[#5C6475] max-w-[560px] leading-[1.55]">
              Live arrivals, departures, platform assignments, and junction delays across 7,300+
              Indian Railways stations.
            </p>
            <div className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#0070F3] px-5 py-2.5 text-[14px] font-semibold text-white">
              <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
              Live station boards
            </div>
          </div>
        </section>

        {/* =========================================================
            10. TRAINY PRO: REFINED DARK LUXURY (SUBTLE GOLD HAIRLINE)
        ========================================================= */}
        <section
          id="pro"
          aria-labelledby="pro-heading"
          className="bg-[#070912] text-white py-24 sm:py-28 px-5 sm:px-8"
        >
          <div className="mx-auto max-w-[1060px] flex flex-col items-center">
            <div className="inline-flex items-center gap-2 rounded-full bg-[#E5C158]/10 border border-[#E5C158]/30 px-3.5 py-1.5 text-[11px] font-bold tracking-[0.14em] text-[#E5C158] uppercase">
              <Sparkles className="w-3 h-3" />
              Trainy Pro
            </div>

            <h2
              id="pro-heading"
              className="mt-4 text-[38px] sm:text-[52px] font-bold tracking-[-0.03em] leading-[1.08] text-center"
            >
              Ride ahead of every delay.
            </h2>
            <p className="mt-4 text-[16px] sm:text-[18px] text-[#8B93A8] text-center max-w-[620px] leading-[1.55]">
              Tracking your train is always free. Pro unlocks instant platform alerts, delay
              forecasts, Lock Screen Live Activities, and unlimited Friends.
            </p>

            <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-5 w-full">
              {PRICING_PLANS.map((plan) => (
                <div
                  key={plan.id}
                  className={`relative overflow-hidden rounded-[24px] p-7 sm:p-8 flex flex-col justify-between min-h-[324px] ${
                    plan.featured
                      ? "bg-gradient-to-b from-[#141929] to-[#0E121E] border-[1.5px] border-[#E5C158]/65 shadow-[0_24px_60px_rgba(0,0,0,0.45)]"
                      : "bg-[#0D101A] border border-white/[0.08]"
                  }`}
                >
                  {/* Specular sheen matching TrainyProView.swift */}
                  {plan.featured && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -inset-y-12 left-0 w-24 bg-gradient-to-r from-transparent via-white/15 to-transparent animate-pro-sheen"
                    />
                  )}

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[17px] font-semibold text-white">{plan.name}</h3>
                      {plan.badge && (
                        <span className="rounded-full bg-[#E5C158]/16 px-2.5 py-1 text-[10px] font-bold tracking-[0.08em] text-[#E5C158]">
                          {plan.badge}
                        </span>
                      )}
                    </div>

                    <div className="mt-5 flex items-baseline gap-1.5">
                      <span className="text-[44px] font-bold tracking-[-0.035em] leading-none tabular-nums">
                        {plan.price}
                      </span>
                      <span className="text-[15px] text-[#7E879E]">{plan.per}</span>
                    </div>

                    <p className="mt-4 text-[14px] text-[#929BB2] leading-[1.55]">{plan.desc}</p>
                  </div>

                  <a
                    href={APP_STORE_URL}
                    className={`mt-7 w-full inline-flex items-center justify-center rounded-full py-3.5 text-[14px] font-semibold transition-colors ${
                      plan.featured
                        ? "bg-[#F5C518] hover:bg-[#FFD60A] text-[#141000]"
                        : "bg-white/[0.08] hover:bg-white/[0.14] text-white"
                    }`}
                  >
                    Get Trainy
                  </a>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* =========================================================
            11. CLEAN EDITORIAL FAQ (Semantic <details> for 100% SEO/AI Indexing)
        ========================================================= */}
        <section id="faq" aria-labelledby="faq-heading" className="bg-white text-[#0B0D14] py-24 px-5 sm:px-8">
          <div className="mx-auto max-w-[1060px] grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16">
            <div className="lg:col-span-4">
              <span className="text-[12px] font-bold tracking-[0.14em] text-[#0070F3] uppercase">
                FAQ
              </span>
              <h2
                id="faq-heading"
                className="mt-2.5 text-[36px] sm:text-[42px] font-bold tracking-[-0.03em] leading-[1.12]"
              >
                Questions,
                <br />
                answered.
              </h2>
            </div>

            <div className="lg:col-span-8 divide-y divide-[#0B0D14]/[0.08] border-b border-[#0B0D14]/[0.08]">
              {FAQS.map((item, idx) => (
                <details key={item.q} open={idx === 0} className="group py-5">
                  <summary className="flex items-center justify-between gap-4 cursor-pointer list-none text-[17px] font-semibold text-[#0B0D14] [&::-webkit-details-marker]:hidden">
                    <span>{item.q}</span>
                    <ChevronDown className="w-5 h-5 text-[#7B849B] shrink-0 transition-transform duration-200 group-open:rotate-180" />
                  </summary>
                  <p className="mt-3 text-[15px] text-[#5C6475] leading-[1.6] pr-6">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* =========================================================
            12. CLOSING CTA (as in the Figma design, recoloured blue)
        ========================================================= */}
        <section
          id="download"
          aria-labelledby="closing-heading"
          className="relative overflow-hidden bg-gradient-to-b from-[#070A14] to-[#0B1530] text-white py-[88px] sm:py-[160px] px-5 sm:px-8 text-center"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-[200px] sm:top-[260px] -translate-x-1/2 w-[640px] h-[640px] sm:w-[1100px] sm:h-[1100px] rounded-full"
            style={{ background: "radial-gradient(closest-side, rgba(59,155,255,0.22), rgba(59,155,255,0))" }}
          />
          <div className="relative mx-auto max-w-[760px] flex flex-col items-center gap-[18px] sm:gap-6">
            <TrainyLogoIcon className="w-[72px] h-[72px] sm:w-[96px] sm:h-[96px] rounded-[22%] shadow-[0_16px_40px_rgba(59,155,255,0.3)]" />

            <h2
              id="closing-heading"
              lang="hi"
              className="font-bold text-[56px] sm:text-[104px] leading-[1.2] bg-gradient-to-b from-[#9FD0FF] to-[#3B9BFF] bg-clip-text text-transparent"
              style={{ fontFamily: "var(--font-devanagari), 'Noto Sans Devanagari', sans-serif" }}
            >
              शुभ यात्रा!
            </h2>

            <p className="text-[22px] sm:text-[32px] font-semibold tracking-[-0.01em] text-white/90">
              Have a good journey.
            </p>
            <p className="text-[17px] sm:text-[19px] text-white/60">
              Trainy is on the App Store for iPhone.
            </p>

            <a
              href={APP_STORE_URL}
              className="mt-2 inline-flex items-center gap-2 rounded-full bg-[#3B9BFF] hover:bg-[#5AACFF] transition-colors px-7 py-4 sm:py-[18px] text-[17px] font-semibold text-white shadow-[0_8px_28px_rgba(59,155,255,0.35)]"
            >
              <TrainFront className="w-[18px] h-[18px]" aria-hidden="true" />
              Download on the App Store
            </a>
          </div>
        </section>
      </main>

      {/* =========================================================
          13. MINIMALIST 4-COLUMN LIGHT FOOTER (with AI/LLM Discovery Links)
      ========================================================= */}
      <footer className="bg-[#FAFAFC] text-[#0B0D14] border-t border-[#0B0D14]/[0.06] py-16 px-5 sm:px-8">
        <div className="mx-auto max-w-[1060px]">
          <div className="grid grid-cols-2 md:grid-cols-12 gap-10">
            <div className="col-span-2 md:col-span-4">
              <div className="flex items-center gap-2.5">
                <TrainyLogoIcon className="w-7 h-7" />
                <span className="text-[19px] font-bold tracking-tight">Trainy</span>
              </div>
              <p className="mt-3 text-[13.5px] text-[#687085] max-w-[240px] leading-[1.55]">
                The live train companion for Indian Railways.
              </p>
              <p className="mt-4 text-[13.5px] text-[#687085]">
                Support:{" "}
                <a
                  href="mailto:shreyas@trainy.co.in"
                  className="font-medium text-[#0B0D14] underline decoration-[#0B0D14]/20 underline-offset-4 hover:decoration-[#0B0D14]"
                >
                  shreyas@trainy.co.in
                </a>
              </p>
            </div>

            <div className="md:col-span-2 space-y-2.5 text-[13.5px]">
              <div className="font-semibold text-[#0B0D14]">Product</div>
              <ul className="space-y-2 text-[#687085]">
                <li><a href="#features" className="hover:text-[#0B0D14]">Features</a></li>
                <li><a href="#friends" className="hover:text-[#0B0D14]">Friends</a></li>
                <li><a href="#passport" className="hover:text-[#0B0D14]">Passport</a></li>
                <li><a href="#pro" className="hover:text-[#0B0D14]">Trainy Pro</a></li>
              </ul>
            </div>

            <div className="md:col-span-3 space-y-2.5 text-[13.5px]">
              <div className="font-semibold text-[#0B0D14]">Travelers</div>
              <ul className="space-y-2 text-[#687085]">
                <li><a href="#features" className="hover:text-[#0B0D14]">PNR Lookup</a></li>
                <li><a href="#features" className="hover:text-[#0B0D14]">Coach Position</a></li>
                <li><a href="#stations-heading" className="hover:text-[#0B0D14]">Live Stations</a></li>
                <li><a href="#faq" className="hover:text-[#0B0D14]">FAQ</a></li>
              </ul>
            </div>

            <div className="md:col-span-3 space-y-2.5 text-[13.5px]">
              <div className="font-semibold text-[#0B0D14]">AI & Machine-Readable</div>
              <ul className="space-y-2 text-[#687085]">
                <li><a href="/llms.txt" className="hover:text-[#0B0D14]">llms.txt</a></li>
                <li><a href="/llms-full.txt" className="hover:text-[#0B0D14]">llms-full.txt</a></li>
                <li><a href="/product.json" className="hover:text-[#0B0D14]">product.json</a></li>
                <li><a href="/openapi.json" className="hover:text-[#0B0D14]">OpenAPI Spec</a></li>
              </ul>
            </div>
          </div>

          <div className="mt-12 pt-8 border-t border-[#0B0D14]/[0.06] flex flex-col sm:flex-row items-center justify-between gap-4 text-[12.5px] text-[#8B93A8]">
            <p className="text-center sm:text-left">
              © 2026 Trainy. Made by Shreyas. Not affiliated with IRCTC or Indian Railways.
            </p>
            <div className="flex items-center gap-2 text-[#5C6475] font-medium">
              <span>Made with love in India</span>
              {["NDLS", "MMCT", "SBC"].map((st) => (
                <span
                  key={st}
                  className="rounded-md bg-[#ECEEF5] px-2 py-0.5 font-mono text-[11px] font-bold text-[#363D4F]"
                >
                  {st}
                </span>
              ))}
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
