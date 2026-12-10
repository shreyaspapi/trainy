import type { ReactNode } from "react";

/** Plain text page used for Privacy and Support. */
export default function LegalPage({ title, updated, children }: { title: string; updated?: string; children: ReactNode }) {
  return (
    <main className="min-h-screen bg-[#05060C] text-white/85">
      <div className="mx-auto max-w-2xl px-4 py-14 sm:px-6 sm:py-20">
        <a href="/" className="text-sm font-semibold text-[#FFD60A] hover:underline">
          Trainy
        </a>
        <h1 className="mt-6 text-4xl font-bold tracking-tight text-white sm:text-5xl">{title}</h1>
        {updated ? <p className="mt-3 text-sm text-white/50">Last updated {updated}</p> : null}
        <div className="mt-10 space-y-8 text-[15px] leading-7 [&_a]:text-[#5B9BFF] [&_a]:underline [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-white [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1">
          {children}
        </div>
      </div>
    </main>
  );
}
