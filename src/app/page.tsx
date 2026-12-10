import Link from "next/link";
import {
  ArrowRight,
  Clock,
  Lock,
  Music2,
  Sparkles,
  CheckCircle2,
} from "lucide-react";

export default function LandingPage() {
  return (
    <div className="min-h-screen flex flex-col justify-between bg-[radial-gradient(ellipse_at_top,_rgba(255,196,44,0.12),_transparent_55%)]">
      <header className="max-w-6xl w-full mx-auto px-6 py-6 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-brand-gold text-zinc-950 flex items-center justify-center font-bold">
            <Music2 className="w-5 h-5" />
          </div>
          <span className="font-display text-2xl font-bold tracking-tight text-brand-gold">
            Youify
          </span>
        </Link>
        <div className="flex items-center gap-4">
          <Link
            href="/privacyPolicy"
            className="text-sm text-zinc-400 hover:text-zinc-200 transition"
          >
            Privacy
          </Link>
          <Link
            href="/app"
            className="px-4 py-2 rounded-lg bg-brand-gold text-zinc-950 text-sm font-semibold hover:brightness-110 transition"
          >
            Open Studio
          </Link>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-16 text-center">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-zinc-800 bg-zinc-900/70 text-xs text-zinc-300 mb-6">
          <Sparkles className="w-3.5 h-3.5 text-brand-gold" />
          v2 Revamp — Background Jobs, Encrypted Vault &amp; Bollywood-Aware Matching
        </div>

        <h1 className="font-display text-4xl sm:text-6xl font-bold tracking-tight leading-tight text-white">
          Move your playlists between{" "}
          <span className="text-brand-youtube">YouTube</span> &amp;{" "}
          <span className="text-brand-spotify">Spotify</span>
          <br />
          without losing a single track.
        </h1>

        <p className="mt-6 text-lg text-zinc-400 max-w-2xl mx-auto">
          Built to untangle messy YouTube titles—including classic Bollywood film
          songs stuffed with actor names—run transfers in the background even
          after you close the tab, and let you review uncertain matches before
          writing.
        </p>

        <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
          <Link
            href="/app"
            className="inline-flex items-center gap-2 px-7 py-3.5 rounded-xl bg-brand-gold text-zinc-950 font-semibold text-base hover:brightness-110 transition shadow-lg shadow-brand-gold/15"
          >
            Start Transferring
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="mt-20 grid grid-cols-1 md:grid-cols-3 gap-5 text-left">
          <div className="p-6 rounded-2xl border border-zinc-800/80 bg-zinc-900/40">
            <Sparkles className="w-5 h-5 text-brand-gold mb-3" />
            <h3 className="font-semibold text-white">
              Smart Bollywood &amp; Messy Title Matching
            </h3>
            <p className="mt-2 text-sm text-zinc-400">
              Reads YouTube Topic descriptions, label credit blocks, durations,
              Hinglish phonetics, and optional LLM normalization to separate
              singers, composers, and film titles from actor spam.
            </p>
          </div>

          <div className="p-6 rounded-2xl border border-zinc-800/80 bg-zinc-900/40">
            <Clock className="w-5 h-5 text-brand-spotify mb-3" />
            <h3 className="font-semibold text-white">
              Background Queue (Close the Tab)
            </h3>
            <p className="mt-2 text-sm text-zinc-400">
              Powered by Inngest + Postgres. Large 300+ song playlists match and
              write in checkpointed batches with automatic rate-limit retries and
              a shared cross-user match cache.
            </p>
          </div>

          <div className="p-6 rounded-2xl border border-zinc-800/80 bg-zinc-900/40">
            <Lock className="w-5 h-5 text-sky-400 mb-3" />
            <h3 className="font-semibold text-white">
              Server-Side Encrypted OAuth
            </h3>
            <p className="mt-2 text-sm text-zinc-400">
              OAuth 2.0 + PKCE runs strictly on the server. Tokens are encrypted
              with AES-256-GCM at rest and never touch localStorage or client
              JavaScript.
            </p>
          </div>
        </div>

        <div className="mt-10 inline-flex flex-wrap items-center justify-center gap-3 text-xs text-zinc-500">
          <span className="inline-flex items-center gap-1.5 text-zinc-300">
            <CheckCircle2 className="w-3.5 h-3.5 text-brand-spotify" /> Spotify
          </span>
          <span className="inline-flex items-center gap-1.5 text-zinc-300">
            <CheckCircle2 className="w-3.5 h-3.5 text-brand-youtube" /> YouTube
            / YT Music
          </span>
          <span className="px-2.5 py-0.5 rounded-full border border-zinc-800 bg-zinc-900">
            Apple Music — Next
          </span>
          <span className="px-2.5 py-0.5 rounded-full border border-zinc-800 bg-zinc-900">
            TIDAL — Next
          </span>
        </div>
      </main>

      <footer className="max-w-5xl mx-auto px-6 py-6 text-center text-xs text-zinc-500 space-y-2">
        <p>
          Youify&apos;s use and transfer to any other app of information received
          from Google APIs adheres to the{" "}
          <a
            target="_blank"
            rel="noreferrer"
            href="https://developers.google.com/terms/api-services-user-data-policy#additional_requirements_for_specific_api_scopes"
            className="underline text-zinc-400 hover:text-zinc-200"
          >
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements.
        </p>
      </footer>
    </div>
  );
}
