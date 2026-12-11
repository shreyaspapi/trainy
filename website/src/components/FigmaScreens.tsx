/* eslint-disable @next/next/no-img-element -- static export, images are pre-sized WebP */

/**
 * The app screens exported directly from the Figma "Trainy" page with the
 * iPhone 17 bezel, converted to crisp 2x WebP so the landing page matches the
 * latest app design pixel-for-pixel.
 */

type PhoneProps = {
  className?: string;
  /**
   * "high": above the fold, fetch first. "eager": fetch now at normal priority
   * (hero phases that are hidden until a tab is picked). Omit for lazy.
   */
  priority?: "high" | "eager";
};

function Screen({
  src,
  alt,
  className = "",
  priority,
}: {
  src: string;
  alt: string;
  className?: string;
  priority?: PhoneProps["priority"];
}) {
  return (
    <img
      src={src}
      alt={alt}
      width={623}
      height={1284}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority === "high" ? "high" : "auto"}
      decoding="async"
      draggable={false}
      className={`select-none object-contain drop-shadow-[0_28px_60px_rgba(0,0,0,0.55)] ${className}`}
    />
  );
}

export function LiveMapPhone({ className = "w-[310px] h-[640px]", priority }: PhoneProps) {
  return (
    <Screen
      src="/screens/live-map.webp"
      alt="Trainy's My Trains screen: a live map of India with the Mumbai to New Delhi route and a list of followed trains with countdowns and platforms."
      className={className}
      priority={priority}
    />
  );
}

export function TrainDetailPhone({ className = "w-[276px] h-[540px]", priority }: PhoneProps) {
  return (
    <Screen
      src="/screens/train-detail.webp"
      alt="Trainy's train detail for 12951 Mumbai to New Delhi: departs 17:00 from platform 5, arrives 08:32 on platform 3."
      className={className}
      priority={priority}
    />
  );
}

export function WhereToStandPhone({ className = "w-[276px] h-[540px]", priority }: PhoneProps) {
  return (
    <Screen
      src="/screens/where-to-stand.webp"
      alt="Trainy's Where to Stand screen with live route map on top, Platform 5 at Mumbai Central, and coach B4 highlighted in yellow."
      className={className}
      priority={priority}
    />
  );
}

export function ForecastPhone({ className = "w-[276px] h-[540px]", priority }: PhoneProps) {
  return (
    <Screen
      src="/screens/arrival-forecast.webp"
      alt="Trainy's Arrival Forecast screen with live route map on top, 57% late rate, 19 min average delay, and color-coded delay bars."
      className={className}
      priority={priority}
    />
  );
}

export function FriendsPhone({ className = "w-[282px] h-[540px]", priority }: PhoneProps) {
  return (
    <Screen
      src="/screens/friends.webp"
      alt="Trainy's Friends screen: Aarav, Priya and Rohan's trains on the map with their live status."
      className={className}
      priority={priority}
    />
  );
}

export function PassportPhone({ className = "w-[282px] h-[540px]", priority }: PhoneProps) {
  return (
    <Screen
      src="/screens/passport-phone.webp"
      alt="Trainy's Passport screen: All-Time Trainy Passport with 24 trips, 18,420 km, 13d 6h on trains, 41 stations, 14 states, and the Friends this year leaderboard."
      className={className}
      priority={priority}
    />
  );
}

export function NotificationsPhone({ className = "w-[310px] h-[640px]", priority }: PhoneProps) {
  return (
    <Screen
      src="/screens/hero-notifications.webp"
      alt="Trainy Lock Screen Live Activity showing 12951 Mumbai Rajdhani arriving at New Delhi Platform 3 in 14 minutes, plus platform change notifications."
      className={className}
      priority={priority}
    />
  );
}

export function PassportCard({ className = "w-full max-w-[560px]" }: { className?: string }) {
  return (
    <img
      src="/screens/passport-card.webp"
      alt="Trainy Rail Passport, all-time: 26 trips, 18,420 km, 11 days 4 hours on trains, with the Mumbai to New Delhi route on a map of India."
      width={1240}
      height={800}
      loading="lazy"
      decoding="async"
      draggable={false}
      className={`select-none h-auto drop-shadow-[0_24px_50px_rgba(42,14,143,0.35)] ${className}`}
    />
  );
}
