import { getPlatformSettings } from "@/lib/platform";
import { CORE_CAPABILITIES, WASMAN } from "@/lib/capabilities";

// Settings are read from the database, so auth pages must render per request rather than at build time.
export const dynamic = "force-dynamic";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const settings = await getPlatformSettings();

  return (
    <div className="min-h-screen bg-slate-100 lg:grid lg:grid-cols-[1.05fr_1fr]">
      <aside className="hidden flex-col bg-navy-900 px-10 py-12 text-white lg:flex xl:px-14">
        <a href="/" className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-600 text-base font-bold text-white">
            W
          </span>
          <div>
            <p className="text-lg font-semibold">{settings.platformName}</p>
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-400">
              {WASMAN.category}
            </p>
          </div>
        </a>

        <div className="mt-16 max-w-xl">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-brand-500">{WASMAN.tagline}</p>
          <h1 className="mt-4 text-4xl font-semibold leading-tight tracking-tight">{WASMAN.headline}</h1>
          <p className="mt-5 text-sm leading-6 text-slate-300">{WASMAN.summary}</p>

          <ul className="mt-7 space-y-3 text-sm text-slate-200">
            {WASMAN.benefits.map((benefit) => (
              <li key={benefit} className="flex items-center gap-3">
                <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
                {benefit}
              </li>
            ))}
          </ul>

          <div className="mt-9 flex flex-wrap gap-2">
            {CORE_CAPABILITIES.map((capability) => (
              <span
                key={capability.key}
                className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] text-slate-300"
              >
                {capability.name}
              </span>
            ))}
          </div>
        </div>

        <p className="mt-auto pt-12 text-xs text-slate-500">Powered by Deeps Systems · Papua New Guinea</p>
      </aside>

      <div className="flex min-h-screen flex-col">
        {settings.maintenanceMode ? (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm font-medium text-amber-900">
            Maintenance mode is active. Some features may be temporarily unavailable.
          </div>
        ) : null}

        <header className="flex h-16 items-center px-6 lg:hidden">
          <a href="/" className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-brand-600 text-sm font-bold text-white">
              W
            </span>
            <span className="text-base font-semibold text-slate-900">{settings.platformName}</span>
          </a>
        </header>

        <main className="flex flex-1 items-start justify-center px-4 py-8 sm:px-6 lg:py-16">
          <div className="w-full max-w-2xl">{children}</div>
        </main>

        <footer className="px-6 py-6 text-center text-xs text-slate-400">
          <p>{WASMAN.tagline}</p>
          <p className="mt-1">Powered by Deeps Systems</p>
        </footer>
      </div>
    </div>
  );
}
