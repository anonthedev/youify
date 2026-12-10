import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  ListChecks,
  Music2,
  Sparkles,
} from "lucide-react";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";

const HOW_TO_STEPS = [
  {
    step: "1",
    name: "Pick your platforms or upload a file",
    text: "Choose YouTube, YouTube Music, Spotify, CSV, or M3U on either side. Paste any public YouTube/YouTube Music playlist link, upload a .csv or .m3u file, or connect your account to pick from your library.",
  },
  {
    step: "2",
    name: "Let Youify match the tracks",
    text: "Youify parses each title, checks duration and artist credits, and scores candidates. You can close this tab and come back to your transfer URL anytime while matching runs.",
  },
  {
    step: "3",
    name: "Review and save to your library",
    text: "Check any songs flagged under Needs Review, swap a match or search manually if needed, name your playlist, and save it to your destination account.",
  },
] as const;

const FAQ_ITEMS = [
  {
    question: "How do I transfer a YouTube playlist to Spotify for free?",
    answer:
      "Open Youify Studio, connect your Spotify account, and paste any public YouTube or YouTube Music playlist link. Youify matches every track in the background, lets you review uncertain songs, and saves the finished playlist straight to your Spotify library at no cost.",
  },
  {
    question: "Can I transfer a Spotify playlist to YouTube or YouTube Music?",
    answer:
      "Yes. Pick Spotify as the source and YouTube or YouTube Music as the destination in Youify Studio. Connect your Spotify and Google accounts, pick a playlist or paste its link, review the matched tracks, and save the playlist directly to YouTube or YouTube Music.",
  },
  {
    question: "Can I import or export CSV and M3U / M3U8 playlists?",
    answer:
      "Yes. Upload or paste any .csv, .m3u, or .m3u8 playlist file to transfer it into Spotify, YouTube, or YouTube Music—no extra API keys needed. You can also export any Spotify, YouTube, or YouTube Music playlist straight to .csv or .m3u8 for backup.",
  },
  {
    question: "Do I need to keep the browser tab open during a transfer?",
    answer:
      "No. Matching and saving both run in the background. Once you start a transfer, you can close the tab and come back to your transfer URL anytime to check progress, review matches, or open the finished playlist.",
  },
  {
    question: "Why do other converters miss Bollywood and regional songs?",
    answer:
      "YouTube uploads for Indian and film music often stuff actor names, movie titles, and tags like 'Full Video 4K' into the title. Searching that text verbatim on Spotify returns covers or nothing at all. Youify reads video descriptions, label credit blocks, duration, and phonetic spellings to find the studio track.",
  },
  {
    question: "Can I review matched tracks before saving the new playlist?",
    answer:
      "Yes. By default, Youify pauses after matching and sorts songs into Matched, Needs Review, and Unmatched. You can inspect match scores, pick from top candidates, run a manual search, or uncheck songs you want to skip. If you prefer one-click transfers, turn on auto-transfer.",
  },
  {
    question:
      "Do I have to connect my Google account to transfer a YouTube playlist?",
    answer:
      "Only if you want to read a private or unlisted YouTube playlist, browse your YouTube library, or save a playlist to YouTube. For public YouTube playlists going to Spotify, paste the link directly and connect only Spotify. You can disconnect any account in one click.",
  },
] as const;

const COMPARISON_ROWS = [
  {
    feature: "Messy YouTube & Bollywood titles",
    youify:
      "Parses descriptions, label credits, duration, and Hinglish spellings",
    typical: "Searches raw video title text verbatim",
  },
  {
    feature: "Uncertain matches",
    youify: "Flags tracks for review with one-click swap and manual search",
    typical: "Saves the first guess straight to your playlist",
  },
  {
    feature: "Large playlists (300+ tracks)",
    youify: "Close the tab and come back to your transfer URL anytime",
    typical: "Requires keeping the browser tab open until finished",
  },
  {
    feature: "Public YouTube links",
    youify: "Paste a link without connecting Google",
    typical: "Requires connecting both accounts upfront",
  },
  {
    feature: "Price",
    youify: "Free",
    typical: "Track limits behind paid monthly plans",
  },
] as const;

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: SITE_NAME,
      url: SITE_URL,
      description: SITE_DESCRIPTION,
    },
    {
      "@type": "WebApplication",
      "@id": `${SITE_URL}/#app`,
      name: SITE_NAME,
      url: SITE_URL,
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Web",
      description: SITE_DESCRIPTION,
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
      },
      featureList: [
        "Transfer playlists between YouTube, YouTube Music, and Spotify",
        "Import and export playlists using CSV and M3U / M3U8 files",
        "Accurate matching for messy video titles and Bollywood soundtracks",
        "Pre-save review with Matched, Needs Review, and Unmatched filters",
        "Background transfers you can leave and return to via URL",
      ],
    },
    {
      "@type": "HowTo",
      name: "How to transfer a playlist between YouTube and Spotify",
      description:
        "Move a playlist between YouTube, YouTube Music, and Spotify with Youify in three steps.",
      totalTime: "PT3M",
      step: HOW_TO_STEPS.map((item) => ({
        "@type": "HowToStep",
        position: Number(item.step),
        name: item.name,
        text: item.text,
        url: `${SITE_URL}/app`,
      })),
    },
    {
      "@type": "FAQPage",
      mainEntity: FAQ_ITEMS.map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: item.answer,
        },
      })),
    },
  ],
};

export default function LandingPage() {
  return (
    <div className="min-h-screen flex flex-col justify-between bg-[radial-gradient(ellipse_at_top,_rgba(255,196,44,0.12),_transparent_50%)]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />

      <header className="max-w-6xl w-full mx-auto px-6 py-6 flex items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-brand-gold text-zinc-950 flex items-center justify-center font-bold">
            <Music2 className="w-5 h-5" />
          </div>
          <span className="font-display text-2xl font-bold tracking-tight text-brand-gold">
            Youify
          </span>
        </Link>

        <nav
          aria-label="Primary"
          className="flex items-center gap-5 sm:gap-6 text-sm"
        >
          <a
            href="#how-it-works"
            className="hidden sm:inline text-zinc-400 hover:text-zinc-100 transition"
          >
            How it works
          </a>
          <a
            href="#compare"
            className="hidden sm:inline text-zinc-400 hover:text-zinc-100 transition"
          >
            Compare
          </a>
          <a
            href="#faq"
            className="hidden sm:inline text-zinc-400 hover:text-zinc-100 transition"
          >
            FAQ
          </a>
          <Link
            href="/privacyPolicy"
            className="text-zinc-400 hover:text-zinc-100 transition"
          >
            Privacy
          </Link>
          <Link
            href="/app"
            className="px-4 py-2 rounded-lg bg-brand-gold text-zinc-950 font-semibold hover:brightness-110 transition"
          >
            Open Studio
          </Link>
        </nav>
      </header>

      <main className="max-w-5xl w-full mx-auto px-6 pt-12 pb-20 space-y-24">
        {/* Hero */}
        <section className="text-center">
          <p className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full border border-zinc-800 bg-zinc-900/70 text-xs text-zinc-300 mb-6">
            <Sparkles className="w-3.5 h-3.5 text-brand-gold" />
            Free playlist transfers for YouTube, YouTube Music, Spotify, CSV &amp; M3U
          </p>

          <h1 className="font-display text-4xl sm:text-6xl font-bold tracking-tight leading-[1.1] text-white">
            Transfer playlists between{" "}
            <span className="text-brand-youtube">YouTube</span>,{" "}
            <span className="text-brand-ytmusic">YouTube Music</span> &amp;{" "}
            <span className="text-brand-spotify">Spotify</span>.
          </h1>

          <p className="mt-6 text-base sm:text-lg text-zinc-400 max-w-2xl mx-auto leading-relaxed">
            Youify moves playlists between YouTube, YouTube Music, Spotify, and
            CSV / M3U files for free. It strips actor names, 4K tags, and upload
            clutter from video titles to match the real studio track, including
            Bollywood and regional songs, and lets you review uncertain matches
            before saving.
          </p>

          <div className="mt-9 flex flex-wrap items-center justify-center gap-4">
            <Link
              href="/app"
              className="inline-flex items-center gap-2 px-7 py-3.5 rounded-xl bg-brand-gold text-zinc-950 font-semibold text-base hover:brightness-110 transition shadow-lg shadow-brand-gold/15"
            >
              Start a transfer
              <ArrowRight className="w-4 h-4" />
            </Link>
            <a
              href="#how-it-works"
              className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl border border-zinc-800 bg-zinc-900/60 text-zinc-200 font-medium text-base hover:border-zinc-700 hover:text-white transition"
            >
              See how it works
            </a>
          </div>

          <p className="mt-4 text-xs text-zinc-500">
            Free to use · Paste public YouTube links without connecting Google
          </p>

          {/* Concrete Before/After Proof */}
          <div className="mt-14 max-w-3xl mx-auto rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 sm:p-6 text-left">
            <p className="text-xs font-medium uppercase tracking-wider text-zinc-500 mb-4">
              How Youify cleans a messy YouTube title
            </p>
            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-4">
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4">
                <span className="text-[11px] font-medium text-brand-youtube">
                  YouTube upload
                </span>
                <p className="mt-1.5 text-sm font-medium text-zinc-200 leading-snug">
                  Kesariya - Brahmāstra | Ranbir Kapoor | Alia Bhatt | Pritam |
                  Arijit Singh | Full Video 4K
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] text-zinc-500">
                  <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 line-through">
                    Ranbir Kapoor
                  </span>
                  <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 line-through">
                    Alia Bhatt
                  </span>
                  <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 line-through">
                    Full Video 4K
                  </span>
                </div>
              </div>

              <div className="hidden md:flex items-center justify-center w-9 h-9 rounded-full border border-zinc-800 bg-zinc-950 text-brand-gold">
                <ArrowRight className="w-4 h-4" />
              </div>

              <div className="rounded-xl border border-brand-spotify/30 bg-brand-spotify/[0.06] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-brand-spotify">
                    Matched on Spotify
                  </span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">
                    98% match
                  </span>
                </div>
                <p className="mt-1.5 text-sm font-semibold text-white">
                  Kesariya (From &quot;Brahmastra&quot;)
                </p>
                <p className="mt-1 text-xs text-zinc-400">
                  Pritam, Arijit Singh, Amitabh Bhattacharya · 4:28
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Core Benefits */}
        <section aria-labelledby="benefits-heading" className="space-y-8">
          <div className="text-center max-w-2xl mx-auto">
            <h2
              id="benefits-heading"
              className="font-display text-2xl sm:text-3xl font-bold text-white"
            >
              Built for messy real-world playlists
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-zinc-400">
              Most converters fail the moment a YouTube playlist has film
              credits, live rips, or 300 songs. Youify is built for those cases.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <article className="p-6 rounded-2xl border border-zinc-800/80 bg-zinc-900/40">
              <Sparkles className="w-5 h-5 text-brand-gold mb-3" />
              <h3 className="font-semibold text-white">
                Untangles Bollywood and messy titles
              </h3>
              <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                Reads YouTube descriptions, label credit blocks, duration, and
                Hinglish spelling variations so you get the original studio
                recording instead of a cover or karaoke upload.
              </p>
            </article>

            <article className="p-6 rounded-2xl border border-zinc-800/80 bg-zinc-900/40">
              <ListChecks className="w-5 h-5 text-sky-400 mb-3" />
              <h3 className="font-semibold text-white">
                Review before saving
              </h3>
              <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                Every song lands in Matched, Needs Review, or Unmatched. Swap a
                suggestion, search manually, or uncheck tracks you want to skip
                before creating the new playlist.
              </p>
            </article>

            <article className="p-6 rounded-2xl border border-zinc-800/80 bg-zinc-900/40">
              <Clock className="w-5 h-5 text-brand-spotify mb-3" />
              <h3 className="font-semibold text-white">
                Close the tab while it runs
              </h3>
              <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                Large playlists take a few minutes to match and save. Start your
                transfer, close this tab, and come back to your transfer URL
                anytime without losing progress.
              </p>
            </article>
          </div>
        </section>

        {/* How It Works */}
        <section
          id="how-it-works"
          aria-labelledby="how-it-works-heading"
          className="space-y-8 scroll-mt-12"
        >
          <div className="text-center max-w-2xl mx-auto">
            <h2
              id="how-it-works-heading"
              className="font-display text-2xl sm:text-3xl font-bold text-white"
            >
              How to transfer a playlist between YouTube and Spotify
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-zinc-400">
              Three steps from playlist link to saved library.
            </p>
          </div>

          <ol className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {HOW_TO_STEPS.map((item) => (
              <li
                key={item.step}
                className="p-6 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 flex flex-col gap-3"
              >
                <span className="w-8 h-8 rounded-lg bg-brand-gold/15 border border-brand-gold/30 text-brand-gold text-sm font-bold flex items-center justify-center">
                  {item.step}
                </span>
                <h3 className="font-semibold text-white">{item.name}</h3>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  {item.text}
                </p>
              </li>
            ))}
          </ol>
        </section>

        {/* Comparison Table */}
        <section
          id="compare"
          aria-labelledby="compare-heading"
          className="space-y-6 scroll-mt-12"
        >
          <div className="text-center max-w-2xl mx-auto">
            <h2
              id="compare-heading"
              className="font-display text-2xl sm:text-3xl font-bold text-white"
            >
              How Youify compares to typical playlist converters
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-zinc-400">
              Built for accuracy and control rather than one-shot text searches.
            </p>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/40">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-zinc-800 text-xs uppercase tracking-wider text-zinc-400">
                  <th className="py-4 px-5 font-semibold">Feature</th>
                  <th className="py-4 px-5 font-semibold text-brand-gold">
                    Youify
                  </th>
                  <th className="py-4 px-5 font-semibold">
                    Typical converters
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.feature}>
                    <th className="py-4 px-5 font-medium text-zinc-200 align-top">
                      {row.feature}
                    </th>
                    <td className="py-4 px-5 text-zinc-200 align-top">
                      {row.youify}
                    </td>
                    <td className="py-4 px-5 text-zinc-500 align-top">
                      {row.typical}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Supported Platforms */}
          <div className="flex flex-wrap items-center justify-center gap-4 pt-2 text-xs text-zinc-500">
            <span className="inline-flex items-center gap-1.5 text-zinc-200">
              <CheckCircle2 className="w-3.5 h-3.5 text-brand-spotify" />
              Spotify
            </span>
            <span className="inline-flex items-center gap-1.5 text-zinc-200">
              <CheckCircle2 className="w-3.5 h-3.5 text-brand-youtube" />
              YouTube
            </span>
            <span className="inline-flex items-center gap-1.5 text-zinc-200">
              <CheckCircle2 className="w-3.5 h-3.5 text-brand-ytmusic" />
              YouTube Music
            </span>
            <span className="inline-flex items-center gap-1.5 text-zinc-200">
              <CheckCircle2 className="w-3.5 h-3.5 text-sky-400" />
              CSV &amp; M3U / M3U8
            </span>
          </div>
        </section>

        {/* FAQ */}
        <section
          id="faq"
          aria-labelledby="faq-heading"
          className="space-y-8 scroll-mt-12"
        >
          <div className="text-center max-w-2xl mx-auto">
            <h2
              id="faq-heading"
              className="font-display text-2xl sm:text-3xl font-bold text-white"
            >
              Frequently asked questions
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {FAQ_ITEMS.map((item) => (
              <article
                key={item.question}
                className="p-6 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 space-y-2.5"
              >
                <h3 className="font-semibold text-white text-base">
                  {item.question}
                </h3>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  {item.answer}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-8 sm:p-10 text-center space-y-4">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Move your playlist in a few minutes
          </h2>
          <p className="text-sm sm:text-base text-zinc-400 max-w-xl mx-auto">
            Paste a public YouTube playlist link or connect your library to
            start matching tracks right away.
          </p>
          <div className="pt-2">
            <Link
              href="/app"
              className="inline-flex items-center gap-2 px-7 py-3.5 rounded-xl bg-brand-gold text-zinc-950 font-semibold text-base hover:brightness-110 transition"
            >
              Open Youify Studio
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-900">
        <div className="max-w-5xl mx-auto px-6 py-8 text-center text-xs text-zinc-500 space-y-3">
          <div className="flex flex-wrap items-center justify-center gap-5 text-zinc-400">
            <Link href="/app" className="hover:text-zinc-200 transition">
              Studio
            </Link>
            <Link
              href="/privacyPolicy"
              className="hover:text-zinc-200 transition"
            >
              Privacy Policy
            </Link>
            <a href="/pricing.md" className="hover:text-zinc-200 transition">
              Pricing
            </a>
            <a href="/llms.txt" className="hover:text-zinc-200 transition">
              llms.txt
            </a>
          </div>
          <p className="max-w-3xl mx-auto leading-relaxed">
            Youify&apos;s use and transfer to any other app of information
            received from Google APIs adheres to the{" "}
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
        </div>
      </footer>
    </div>
  );
}
