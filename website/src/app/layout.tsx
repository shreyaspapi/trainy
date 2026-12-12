import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Inter, JetBrains_Mono, Noto_Sans_Devanagari } from "next/font/google";
import "./globals.css";
import { APP_STORE_ID, APP_STORE_URL, FAQS, PRICING_PLANS, SITE_URL } from "@/data/trainy";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  weight: ["700"],
  variable: "--font-devanagari",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#05060C",
  colorScheme: "dark light",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // Safari on iPhone shows its "Open in the App Store" banner.
  itunes: { appId: APP_STORE_ID },
  title: {
    default: "Trainy · Know Your Train Before the Platform Board | Indian Railways App for iPhone and Android",
    template: "%s | Trainy",
  },
  description:
    "The calm app for Indian Railways, on iPhone and in beta on Android. Track live train position on a map of India, know your platform number and coach position, forecast delays from recent runs, share trips with family, and build your Trainy Passport. Zero ads, no login needed.",
  keywords: [
    "Trainy",
    "Indian Railways live train tracking app",
    "PNR status iPhone app",
    "Indian Railways coach position",
    "train platform number alert",
    "Indian train delay prediction",
    "iOS Live Activity train tracker India",
    "where is my train alternative iPhone",
    "Trainy Passport",
  ],
  authors: [{ name: "Trainy" }],
  creator: "Trainy",
  publisher: "Trainy",
  applicationName: "Trainy",
  category: "Travel",
  alternates: {
    canonical: "/",
    types: {
      "text/markdown": "/llms.txt",
      "application/json": "/product.json",
    },
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-snippet": -1,
      "max-image-preview": "large",
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    locale: "en_IN",
    url: SITE_URL,
    siteName: "Trainy",
    title: "Trainy · Know Your Train Before the Platform Board",
    description:
      "Live India rail map, platform numbers, coach spots, delay forecasts, Lock Screen Live Activities, and family sharing for Indian Railways, on iPhone and Android.",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Trainy, the live Indian Railways app for iPhone and Android",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Trainy · Know Your Train Before the Platform Board",
    description:
      "Live Indian Railways tracker for iPhone and Android: live map, PF numbers, coach position, delay forecasts, and Passport. Zero ads.",
    images: ["/og-image.png"],
  },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-48.png", sizes: "48x48", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

function buildJsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${SITE_URL}/#organization`,
        name: "Trainy",
        url: SITE_URL,
        logo: {
          "@type": "ImageObject",
          url: `${SITE_URL}/icon-512.png`,
        },
        description:
          "Independent maker of Trainy, a calm companion app for Indian Railways travelers.",
        areaServed: "IN",
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        url: SITE_URL,
        name: "Trainy",
        description:
          "Live train tracking, platform alerts, coach position, delay forecasts, and Trainy Passport for Indian Railways.",
        publisher: { "@id": `${SITE_URL}/#organization` },
        inLanguage: "en-IN",
      },
      {
        "@type": "MobileApplication",
        "@id": `${SITE_URL}/#app`,
        name: "Trainy",
        operatingSystem: "iOS 26, Android 8 or later (beta)",
        applicationCategory: "TravelApplication",
        applicationSubCategory: "Indian Railways Live Train Tracker",
        description:
          "A native app for Indian Railways, on iPhone and in beta on Android: follow a train by 10-digit PNR or train number, watch it move on a live map of India, know your platform number and coach stop position, forecast arrival delays, and share live trips with family.",
        url: SITE_URL,
        installUrl: APP_STORE_URL,
        downloadUrl: APP_STORE_URL,
        sameAs: [APP_STORE_URL],
        screenshot: `${SITE_URL}/og-image.png`,
        softwareVersion: "1.0",
        countriesSupported: "IN",
        featureList: [
          "Live Map of India showing active trains and shared family journeys",
          "Instant 10-digit PNR, train number, and station-to-station lookup with zero login",
          "Confirmed platform numbers and platform change alerts",
          "Exact coach position from the locomotive (Where to Stand)",
          "Historical arrival delay forecasts based on recent runs",
          "Lock Screen Live Activities and Dynamic Island on iPhone, Live Updates on Android 16",
          "Trainy Friends automatic family arrival and milestone alerts",
          "Trainy Passport lifetime Indian Railways travel log and Split-Flap Delay Report",
          "Live station boards across 8,600+ Indian Railways stations",
        ],
        offers: [
          {
            "@type": "Offer",
            name: "Free",
            price: "0",
            priceCurrency: "INR",
            availability: "https://schema.org/PreOrder",
            description: "Live train tracking, map view, PNR lookup, and station search with zero ads.",
          },
          ...PRICING_PLANS.map((plan) => ({
            "@type": "Offer",
            name: `Trainy Pro ${plan.name}`,
            price: String(plan.numericPrice),
            priceCurrency: "INR",
            availability: "https://schema.org/PreOrder",
            description: plan.desc,
          })),
        ],
        publisher: { "@id": `${SITE_URL}/#organization` },
      },
      {
        "@type": "FAQPage",
        "@id": `${SITE_URL}/#faq`,
        mainEntity: FAQS.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.a,
          },
        })),
      },
    ],
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const jsonLd = buildJsonLd();
  const cfBeaconToken =
    process.env.NEXT_PUBLIC_CF_BEACON_TOKEN ?? "197607c0d24745c5ae701a0fc9070c61";
  const gaId = process.env.NEXT_PUBLIC_GA_ID;
  const clarityId = process.env.NEXT_PUBLIC_CLARITY_ID;

  return (
    <html
      lang="en-IN"
      className={`${inter.variable} ${jetbrainsMono.variable} ${notoDevanagari.variable}`}
    >
      <head>
        <link rel="alternate" type="text/markdown" href="/llms.txt" title="Trainy LLM Summary" />
        <link rel="alternate" type="text/markdown" href="/llms-full.txt" title="Trainy Full AI Documentation" />
        <link rel="alternate" type="application/json" href="/product.json" title="Trainy Structured Product Data" />
        {/* Rybbit analytics (cookieless) */}
        <script src="https://rybbit.cogwheel.app/api/script.js?siteId=02fbde7d298e" defer />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body className="font-sans bg-[#05060C] text-white antialiased selection:bg-[#3B9BFF]/30 selection:text-white">
        {children}

        {/* Cloudflare Web Analytics (free, zero cookies, privacy-first) */}
        {cfBeaconToken && (
          <script
            defer
            src="https://static.cloudflareinsights.com/beacon.min.js"
            data-cf-beacon={JSON.stringify({ token: cfBeaconToken })}
          />
        )}

        {/* Google Analytics 4 */}
        {gaId && (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${gaId}`}
              strategy="afterInteractive"
            />
            <Script id="ga4-init" strategy="afterInteractive">
              {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${gaId}');`}
            </Script>
          </>
        )}

        {/* Microsoft Clarity (free live visitors, click heatmaps & session replays) */}
        {clarityId && (
          <Script id="clarity-init" strategy="afterInteractive">
            {`(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","${clarityId}");`}
          </Script>
        )}
      </body>
    </html>
  );
}
