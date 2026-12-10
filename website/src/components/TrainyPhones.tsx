"use client";

import React from "react";
import { motion } from "framer-motion";
import { Compass, Layers, Navigation, Search, Share2, TrainFront, Users, BookOpen } from "lucide-react";

/** The Trainy app icon ("Obsidian Rail" in Figma), with iOS-style rounded corners. */
export function TrainyLogoIcon({
  className = "w-8 h-8",
  sizes = "96px",
}: {
  className?: string;
  /** Rendered size hint so the browser picks the smallest sharp file. */
  sizes?: string;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static export, pre-sized WebP
    <img
      src="/icon/trainy-icon-128.webp"
      srcSet="/icon/trainy-icon-64.webp 64w, /icon/trainy-icon-128.webp 128w, /icon/trainy-icon-256.webp 256w"
      sizes={sizes}
      width={128}
      height={128}
      alt=""
      aria-hidden="true"
      decoding="async"
      draggable={false}
      className={`select-none ${className}`}
    />
  );
}

/** Authentic dark-mode India Map backdrop with animated glowing rail route */
function IndiaMapBackdrop({
  showFriendPins = false,
  compact = false,
}: {
  showFriendPins?: boolean;
  compact?: boolean;
}) {
  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0E1E38]">
      {/* Stylized India Landmass + Routes SVG */}
      <svg
        viewBox="0 0 320 340"
        className="w-full h-full object-cover"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="oceanGlow" cx="50%" cy="45%" r="65%">
            <stop offset="0%" stopColor="#1B3A66" />
            <stop offset="100%" stopColor="#0A1629" />
          </radialGradient>
          <linearGradient id="landGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#4F5E45" />
            <stop offset="55%" stopColor="#3B4D38" />
            <stop offset="100%" stopColor="#2B3D2C" />
          </linearGradient>
        </defs>

        <rect width="320" height="340" fill="url(#oceanGlow)" />

        {/* Stylized India peninsula silhouette */}
        <path
          d="M118 14 L152 10 L176 28 L190 56 L222 78 L268 82 L288 100 L264 118 L244 114 L232 138 L216 154 L196 184 L178 214 L164 252 L148 286 L136 274 L122 238 L108 198 L94 176 L72 162 L82 142 L66 130 L76 112 L96 106 L88 80 L108 58 L102 36 Z"
          fill="url(#landGrad)"
          stroke="#6A7C5E"
          strokeOpacity="0.35"
          strokeWidth="1.2"
        />

        {/* Sea Labels */}
        {!compact && (
          <>
            <text x="34" y="218" fill="#7EA1C9" fillOpacity="0.48" fontSize="8.5" fontStyle="italic">
              Arabian
            </text>
            <text x="38" y="229" fill="#7EA1C9" fillOpacity="0.48" fontSize="8.5" fontStyle="italic">
              Sea
            </text>
            <text x="220" y="212" fill="#7EA1C9" fillOpacity="0.48" fontSize="8.5" fontStyle="italic">
              Bay of
            </text>
            <text x="218" y="223" fill="#7EA1C9" fillOpacity="0.48" fontSize="8.5" fontStyle="italic">
              Bengal
            </text>
          </>
        )}

        {/* Secondary subtle routes (NDLS-HWH, NDLS-SBC) */}
        <path
          d="M142 74 Q188 94 226 134"
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity="0.24"
          strokeWidth="1.4"
          strokeDasharray="3 3"
        />
        <path
          d="M142 74 Q144 156 144 232"
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity="0.2"
          strokeWidth="1.3"
          strokeDasharray="3 3"
        />

        {/* Primary Animated Live Route: MMCT (102,174) -> NDLS (142,74) */}
        <motion.path
          d="M102 174 Q112 132 142 74"
          fill="none"
          stroke="#6EA8FF"
          strokeWidth="2.8"
          strokeLinecap="round"
          initial={{ pathLength: 0.15 }}
          whileInView={{ pathLength: 1 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 1.4, ease: [0.22, 1, 0.36, 1] }}
        />

        {/* City dots & labels */}
        {[
          { x: 142, y: 74, name: "Delhi", dx: 7, dy: 3 },
          { x: 102, y: 174, name: "Mumbai", dx: 8, dy: 4 },
          { x: 226, y: 134, name: "Kolkata", dx: 7, dy: 3 },
          { x: 144, y: 232, name: "Bengaluru", dx: 8, dy: 3 },
        ].map((c) => (
          <g key={c.name}>
            <circle cx={c.x} cy={c.y} r="3" fill="#FFFFFF" stroke="#0E1E38" strokeWidth="1.5" />
            <text x={c.x + c.dx} y={c.y + c.dy} fill="#E6EEF9" fontSize="8.5" fontWeight="600">
              {c.name}
            </text>
          </g>
        ))}

        {/* Live Moving Train Beacon (Near Godhra / Kota) */}
        {!showFriendPins && (
          <g transform="translate(115, 134)">
            <circle r="11" fill="#F5C518" fillOpacity="0.25" className="animate-pulse-ring" />
            <circle r="8.5" fill="#F5C518" stroke="#141000" strokeWidth="1.5" />
            <rect x="-3.5" y="-4" width="7" height="7" rx="1.8" fill="#141000" />
          </g>
        )}

        {/* Friend avatar pins for Friends screen */}
        {showFriendPins && (
          <>
            <g transform="translate(128, 108)">
              <circle r="10" fill="#F97316" stroke="#FFFFFF" strokeWidth="1.5" />
              <text x="0" y="3.5" textAnchor="middle" fill="#FFFFFF" fontSize="7.5" fontWeight="700">
                AM
              </text>
            </g>
            <g transform="translate(180, 146)">
              <circle r="10" fill="#A855F7" stroke="#FFFFFF" strokeWidth="1.5" />
              <text x="0" y="3.5" textAnchor="middle" fill="#FFFFFF" fontSize="7.5" fontWeight="700">
                PN
              </text>
            </g>
          </>
        )}
      </svg>

      {/* Floating Map Controls (right edge) */}
      <div className="absolute right-3 top-14 flex flex-col gap-2">
        <div className="flex flex-col items-center gap-2 rounded-full bg-[#0E1320]/80 backdrop-blur-md border border-white/10 p-1.5 text-white/80">
          <Layers className="w-3.5 h-3.5" />
          <span className="text-[9px] font-bold tracking-tight">3D</span>
        </div>
        <div className="w-7 h-7 rounded-full bg-[#0E1320]/80 backdrop-blur-md border border-white/10 flex items-center justify-center text-white/80">
          <Navigation className="w-3 h-3" />
        </div>
      </div>
    </div>
  );
}

/** Realistic Titanium iPhone 17 / iOS 26 Shell */
export function IPhoneShell({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`relative rounded-[44px] bg-[#14161D] p-[9px] shadow-[0_28px_70px_rgba(0,0,0,0.65)] ring-1 ring-white/15 ${className}`}
    >
      <div className="relative w-full h-full rounded-[36px] overflow-hidden bg-[#090B12] ring-1 ring-black/60">
        {/* Status Bar + Dynamic Island */}
        <div className="pointer-events-none absolute top-0 inset-x-0 z-20 flex items-center justify-between px-6 pt-3 pb-1 text-[11px] font-semibold text-white">
          <span className="tabular-nums">22:10</span>
          <div className="w-[82px] h-[22px] rounded-full bg-black ring-1 ring-white/5" />
          <div className="flex items-center gap-1.5">
            <div className="flex items-end gap-[1.5px] h-2.5">
              <span className="w-[2px] h-1 bg-white rounded-full" />
              <span className="w-[2px] h-1.5 bg-white rounded-full" />
              <span className="w-[2px] h-2 bg-white rounded-full" />
              <span className="w-[2px] h-2.5 bg-white rounded-full" />
            </div>
            <div className="w-5 h-2.5 rounded-[3px] border border-white/60 p-[1px] flex items-center">
              <div className="w-full h-full bg-white rounded-[1.5px]" />
            </div>
          </div>
        </div>

        {children}

        {/* Home indicator */}
        <div className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 z-30 w-28 h-1 rounded-full bg-white/75" />
      </div>
    </div>
  );
}

/** Screen 1: Live Map ("My Trains") */
export function LiveMapPhone({ className = "w-[310px] h-[640px]" }: { className?: string }) {
  return (
    <IPhoneShell className={className}>
      <div className="relative w-full h-full flex flex-col">
        <div className="h-[46%] w-full">
          <IndiaMapBackdrop />
        </div>

        {/* Frosted My Trains Sheet */}
        <div className="relative -mt-6 flex-1 rounded-t-[28px] bg-[#0B0F1A]/95 backdrop-blur-xl border-t border-white/12 px-4 pt-3.5 pb-16 flex flex-col gap-2.5">
          <div className="w-9 h-1 rounded-full bg-white/20 mx-auto mb-0.5" />
          <div className="flex items-center justify-between">
            <span className="text-[21px] font-bold tracking-tight text-white">My Trains</span>
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center text-white/80">
                <Share2 className="w-3.5 h-3.5" />
              </div>
              <div className="w-7 h-7 rounded-full bg-[#F5C518] text-[#141000] text-[11px] font-bold flex items-center justify-center">
                SP
              </div>
            </div>
          </div>

          {/* Active Live Train Row */}
          <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-3 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-white/60 font-medium">12951 · Rajdhani</span>
              <span className="text-[#30D158] font-semibold">Arrives On Time</span>
            </div>
            <div className="flex items-baseline gap-2.5">
              <div className="text-center shrink-0">
                <div className="text-[19px] font-bold leading-none tabular-nums text-white">10h</div>
                <div className="text-[7.5px] font-bold tracking-wider text-white/45 mt-0.5">22 MIN</div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-white truncate">
                  Mumbai <span className="font-normal text-white/55">to</span> New Delhi
                </div>
                <div className="flex items-center gap-2.5 text-[10.5px] mt-0.5 tabular-nums">
                  <span className="text-white/65">
                    MMCT <strong className="text-[#30D158]">17:00</strong>
                  </span>
                  <span className="text-white/65">
                    NDLS <strong className="text-[#30D158]">08:32</strong>
                  </span>
                </div>
              </div>
            </div>
            <div className="w-full h-1 rounded-full bg-white/15 overflow-hidden mt-0.5">
              <div className="w-[62%] h-full rounded-full bg-gradient-to-r from-[#6EA8FF] to-[#F5C518]" />
            </div>
            <div className="flex items-center justify-between text-[9.5px] text-white/60">
              <span className="text-[#30D158] font-semibold">● LIVE · Near Godhra</span>
              <span>Next Ratlam Jn 00:25</span>
            </div>
          </div>

          {/* Second Upcoming Train */}
          <div className="rounded-2xl bg-white/[0.04] border border-white/[0.07] p-2.5 flex items-center gap-2.5">
            <div className="text-center shrink-0 w-9">
              <div className="text-[17px] font-bold leading-none text-white">1d</div>
              <div className="text-[7px] font-bold text-white/45 mt-0.5">18 HRS</div>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between text-[9.5px]">
                <span className="text-white/55">12302 · Rajdhani</span>
                <span className="text-[#30D158] font-semibold">Confirmed</span>
              </div>
              <div className="text-[12.5px] font-semibold text-white truncate">New Delhi to Howrah</div>
              <div className="text-[10px] text-white/55 tabular-nums">NDLS 16:50 → HWH 09:55</div>
            </div>
          </div>

          {/* Third Waitlisted Train */}
          <div className="rounded-2xl bg-white/[0.04] border border-white/[0.07] p-2.5 flex items-center gap-2.5">
            <div className="text-center shrink-0 w-9">
              <div className="text-[17px] font-bold leading-none text-white">9d</div>
              <div className="text-[7px] font-bold text-white/45 mt-0.5">22 HRS</div>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between text-[9.5px]">
                <span className="text-white/55">12628 · Karnataka Exp</span>
                <span className="text-[#FF9F0A] font-semibold">WL 12</span>
              </div>
              <div className="text-[12.5px] font-semibold text-white truncate">New Delhi to Bengaluru</div>
            </div>
          </div>
        </div>

        {/* Liquid Glass iOS 26 Bottom Bar */}
        <div className="absolute bottom-4 inset-x-4 z-20 flex items-center justify-between gap-2">
          <div className="flex-1 flex items-center justify-around rounded-full bg-[#151A28]/90 backdrop-blur-xl border border-white/12 py-1.5 px-2">
            <div className="flex flex-col items-center text-[#3B9BFF]">
              <TrainFront className="w-3.5 h-3.5" />
              <span className="text-[8px] font-semibold mt-0.5">My Trains</span>
            </div>
            <div className="flex flex-col items-center text-white/55">
              <Users className="w-3.5 h-3.5" />
              <span className="text-[8px] font-medium mt-0.5">Friends</span>
            </div>
            <div className="flex flex-col items-center text-white/55">
              <BookOpen className="w-3.5 h-3.5" />
              <span className="text-[8px] font-medium mt-0.5">Passport</span>
            </div>
          </div>
          <div className="w-9 h-9 rounded-full bg-[#151A28]/90 backdrop-blur-xl border border-white/12 flex items-center justify-center text-white/80">
            <Search className="w-3.5 h-3.5" />
          </div>
        </div>
      </div>
    </IPhoneShell>
  );
}

/** Screen 2: Arrival Forecast */
export function ForecastPhone({ className = "w-[276px] h-[540px]" }: { className?: string }) {
  return (
    <IPhoneShell className={className}>
      <div className="relative w-full h-full flex flex-col">
        <div className="h-[48%] w-full">
          <IndiaMapBackdrop compact />
        </div>
        <div className="relative -mt-6 flex-1 rounded-t-[26px] bg-[#0B0F1A]/95 backdrop-blur-xl border-t border-white/12 p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2.5">
            <TrainyLogoIcon className="w-6 h-6 shrink-0" />
            <div>
              <div className="text-[9px] font-semibold text-white/50 tracking-wide">12951 · WED 9 DEC</div>
              <div className="text-[13px] font-bold text-white leading-tight">Mumbai to New Delhi</div>
            </div>
          </div>
          <div>
            <div className="text-[13px] font-bold text-white">Arrival Forecast</div>
            <div className="text-[10px] text-white/50">12951 over its last 7 runs</div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {[
              { k: "Late", v: "57%" },
              { k: "Avg late", v: "19m" },
              { k: "Observed", v: "7 runs" },
            ].map((s) => (
              <div key={s.k} className="rounded-xl bg-white/[0.06] px-2.5 py-2">
                <div className="text-[9px] text-white/50">{s.k}</div>
                <div className="text-[13px] font-bold text-white tabular-nums">{s.v}</div>
              </div>
            ))}
          </div>
          <div className="space-y-2 text-[10px]">
            {[
              { label: "On time", pct: "43%", w: "43%", color: "bg-[#30D158]" },
              { label: "Up to 15m late", pct: "29%", w: "29%", color: "bg-[#F5C518]" },
              { label: "15–30m late", pct: "14%", w: "14%", color: "bg-[#FF9F0A]" },
              { label: "30–60m late", pct: "14%", w: "14%", color: "bg-[#FF453A]" },
            ].map((b) => (
              <div key={b.label} className="flex items-center gap-2">
                <span className="w-20 text-white/60 shrink-0">{b.label}</span>
                <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div className={`h-full rounded-full ${b.color}`} style={{ width: b.w }} />
                </div>
                <span className="w-7 text-right text-white/75 tabular-nums">{b.pct}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </IPhoneShell>
  );
}

/** Screen 3: Where to Stand (Coach Position) */
export function WhereToStandPhone({ className = "w-[276px] h-[540px]" }: { className?: string }) {
  return (
    <IPhoneShell className={className}>
      <div className="relative w-full h-full flex flex-col">
        <div className="h-[48%] w-full">
          <IndiaMapBackdrop compact />
        </div>
        <div className="relative -mt-6 flex-1 rounded-t-[26px] bg-[#0B0F1A]/95 backdrop-blur-xl border-t border-white/12 p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2.5">
            <TrainyLogoIcon className="w-6 h-6 shrink-0" />
            <div>
              <div className="text-[9px] font-semibold text-white/50 tracking-wide">12951 · WED 9 DEC</div>
              <div className="text-[13px] font-bold text-white leading-tight">Mumbai to New Delhi</div>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <div>
              <div className="text-[9px] font-bold tracking-wider text-[#F5C518]">PLATFORM 5</div>
              <div className="text-[15px] font-bold text-white">Mumbai Central</div>
            </div>
            <div className="rounded-xl bg-[#F5C518] px-2.5 py-1 text-[11px] font-extrabold text-[#141000] font-mono">
              B4 · 23
            </div>
          </div>

          {/* 22-coach dotted rail bar */}
          <div className="flex items-center gap-[3px]">
            {Array.from({ length: 18 }).map((_, i) => (
              <span
                key={i}
                className={`h-1.5 flex-1 rounded-full ${
                  i === 8 ? "bg-[#F5C518] scale-y-125" : "bg-white/18"
                }`}
              />
            ))}
          </div>

          {/* Zoomed coach blocks */}
          <div className="grid grid-cols-5 gap-1.5">
            {["B2", "B3", "B4", "B5", "B6"].map((c) => {
              const active = c === "B4";
              return (
                <div
                  key={c}
                  className={`rounded-xl py-2.5 text-center text-[11px] font-bold font-mono ${
                    active
                      ? "bg-[#F5C518] text-[#141000] shadow-[0_0_20px_rgba(245,197,24,0.35)]"
                      : "bg-white/[0.07] text-white/65 border border-white/10"
                  }`}
                >
                  {c}
                </div>
              );
            })}
          </div>

          <div className="rounded-xl bg-[#F5C518]/10 border border-[#F5C518]/25 px-3 py-2 text-[10.5px] font-medium text-[#F5C518]">
            ● Stand here · Coach 11 of 22 from engine
          </div>
        </div>
      </div>
    </IPhoneShell>
  );
}

/** Screen 4: Train Detail (Big Times & Platform Numbers) */
export function TrainDetailPhone({ className = "w-[276px] h-[540px]" }: { className?: string }) {
  return (
    <IPhoneShell className={className}>
      <div className="relative w-full h-full flex flex-col">
        <div className="h-[46%] w-full">
          <IndiaMapBackdrop compact />
        </div>
        <div className="relative -mt-6 flex-1 rounded-t-[26px] bg-[#0B0F1A]/95 backdrop-blur-xl border-t border-white/12 p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2.5">
            <TrainyLogoIcon className="w-6 h-6 shrink-0" />
            <div>
              <div className="text-[9px] font-semibold text-white/50 tracking-wide">12951 · WED 9 DEC</div>
              <div className="text-[13px] font-bold text-white leading-tight">Mumbai to New Delhi</div>
            </div>
          </div>

          <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-3 flex items-center justify-between">
            <div>
              <div className="text-[12px] font-bold text-white">Arrives in 10h 22m</div>
              <div className="text-[9.5px] text-white/55">Near Godhra · Next Ratlam Jn 00:25</div>
            </div>
            <span className="rounded-full bg-[#30D158]/20 px-2 py-0.5 text-[9.5px] font-bold text-[#30D158]">
              On Time
            </span>
          </div>

          <div className="flex items-end justify-between rounded-2xl bg-white/[0.04] border border-white/[0.08] p-3.5">
            <div>
              <div className="text-[9.5px] font-semibold text-white/55">↗ MMCT · Mumbai Central</div>
              <div className="text-[32px] font-bold leading-none tracking-tight text-white tabular-nums mt-1">
                17:00
              </div>
              <div className="text-[9.5px] text-[#30D158] font-medium mt-1">Departed on time</div>
            </div>
            <div className="w-14 h-14 rounded-2xl bg-[#F5C518]/15 border border-[#F5C518]/40 flex flex-col items-center justify-center">
              <span className="text-[8px] font-bold tracking-wider text-[#F5C518]/80">PF</span>
              <span className="text-[24px] font-bold leading-none text-[#F5C518] font-mono">5</span>
            </div>
          </div>
        </div>
      </div>
    </IPhoneShell>
  );
}

/** Screen 5: Trainy Friends Phone */
export function FriendsPhone({ className = "w-[282px] h-[540px]" }: { className?: string }) {
  return (
    <IPhoneShell className={className}>
      <div className="relative w-full h-full flex flex-col">
        <div className="h-[50%] w-full">
          <IndiaMapBackdrop showFriendPins compact />
        </div>
        <div className="relative -mt-6 flex-1 rounded-t-[26px] bg-[#0B0F1A]/95 backdrop-blur-xl border-t border-white/12 p-4 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[19px] font-bold text-white">Friends</span>
            <div className="w-7 h-7 rounded-full bg-[#F5C518] text-[#141000] text-[10px] font-bold flex items-center justify-center">
              SP
            </div>
          </div>
          <div className="text-[9px] font-bold tracking-widest text-white/45">TRAVELLING NOW</div>
          {[
            {
              init: "AM",
              bg: "bg-orange-500",
              name: "Aarav Mehta",
              status: "On Time",
              statusCol: "text-[#30D158]",
              sub: "12952 Mumbai Rajdhani · Near Kota",
              route: "NDLS 16:55 → MMCT 08:35",
            },
            {
              init: "PN",
              bg: "bg-purple-500",
              name: "Priya Nair",
              status: "18m Late",
              statusCol: "text-[#FF9F0A]",
              sub: "12628 Karnataka Exp · Near Bhopal",
              route: "NDLS 20:20 → SBC 13:40",
            },
          ].map((f) => (
            <div key={f.name} className="rounded-2xl bg-white/[0.06] border border-white/[0.08] p-2.5 flex items-center gap-2.5">
              <div className={`w-9 h-9 rounded-full ${f.bg} text-white text-[11px] font-bold flex items-center justify-center shrink-0`}>
                {f.init}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-white">{f.name}</span>
                  <span className={`font-semibold text-[10px] ${f.statusCol}`}>{f.status}</span>
                </div>
                <div className="text-[9.5px] text-white/60 truncate">{f.sub}</div>
                <div className="text-[9.5px] text-white/45 tabular-nums">{f.route}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </IPhoneShell>
  );
}

/** Trainy Passport Card with Animated India Map Vector & Stamp */
export function PassportCard({ period = "All-time" }: { period?: string }) {
  const statsByPeriod: Record<string, { trips: string; km: string; time: string }> = {
    "All-time": { trips: "26", km: "18,420", time: "11d 4h" },
    "2026": { trips: "9", km: "6,840", time: "4d 6h" },
    "2025": { trips: "17", km: "11,580", time: "6d 22h" },
  };
  const s = statsByPeriod[period] || statsByPeriod["All-time"];

  return (
    <div className="relative w-full max-w-[540px] aspect-[1.55/1] rounded-[24px] overflow-hidden bg-gradient-to-br from-[#6236FF] via-[#4C24E3] to-[#2B1096] p-6 sm:p-7 text-white shadow-[0_24px_56px_rgba(43,16,150,0.28)]">
      {/* Subtle top-left luminance */}
      <div className="pointer-events-none absolute -top-24 -left-24 w-72 h-72 rounded-full bg-white/15 blur-3xl" />

      {/* India Map Vector + Animated Route on right */}
      <svg
        viewBox="0 0 240 240"
        className="pointer-events-none absolute right-2 sm:right-5 top-2 h-[92%] w-auto opacity-95"
        aria-hidden="true"
      >
        <path
          d="M84 14 L108 12 L126 26 L136 48 L158 64 L194 68 L208 82 L190 96 L176 92 L168 110 L156 122 L140 144 L126 168 L116 196 L104 222 L95 212 L84 184 L74 156 L64 138 L46 126 L54 110 L42 100 L50 86 L66 82 L60 62 L76 46 L72 30 Z"
          fill="#FFFFFF"
          fillOpacity="0.16"
        />
        {/* Animated glowing MMCT -> NDLS route */}
        <motion.path
          d="M70 138 Q78 104 98 60"
          fill="none"
          stroke="#FFD60A"
          strokeWidth="3"
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          whileInView={{ pathLength: 1 }}
          viewport={{ once: true, amount: 0.4 }}
          transition={{ duration: 1.3, ease: [0.22, 1, 0.36, 1] }}
        />
        <circle cx="70" cy="138" r="4.5" fill="#FFD60A" />
        <circle cx="98" cy="60" r="4.5" fill="#FFD60A" />

        {/* Dashed Circular Railway Stamp */}
        <g transform="translate(96, 52) rotate(-14)">
          <circle r="34" fill="none" stroke="#FFD60A" strokeOpacity="0.85" strokeWidth="1.4" strokeDasharray="3 3" />
          <text x="0" y="-3" textAnchor="middle" fill="#FFD60A" fontSize="8.5" fontWeight="700" fontFamily="monospace">
            MMCT → NDLS
          </text>
          <text x="0" y="9" textAnchor="middle" fill="#FFD60A" fillOpacity="0.8" fontSize="7" fontFamily="monospace">
            09 DEC 2026
          </text>
        </g>
      </svg>

      {/* Left Content */}
      <div className="relative z-10 h-full flex flex-col justify-between">
        <div>
          <div className="text-[10.5px] font-bold tracking-[0.18em] text-white/70 uppercase">
            RAIL PASSPORT
          </div>
          <div className="text-[28px] sm:text-[32px] font-bold tracking-tight leading-tight mt-0.5">
            {period}
          </div>
        </div>

        <div className="flex items-end gap-6 sm:gap-8">
          <div>
            <div className="text-[24px] sm:text-[28px] font-bold tabular-nums leading-none">{s.trips}</div>
            <div className="text-[9.5px] font-bold tracking-wider text-white/65 mt-1">TRIPS</div>
          </div>
          <div>
            <div className="text-[24px] sm:text-[28px] font-bold tabular-nums leading-none">{s.km}</div>
            <div className="text-[9.5px] font-bold tracking-wider text-white/65 mt-1">KM</div>
          </div>
          <div>
            <div className="text-[24px] sm:text-[28px] font-bold tabular-nums leading-none">{s.time}</div>
            <div className="text-[9.5px] font-bold tracking-wider text-white/65 mt-1">ON TRAINS</div>
          </div>
        </div>
      </div>
    </div>
  );
}
