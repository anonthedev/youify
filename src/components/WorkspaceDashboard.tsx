"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Clock,
  Link2,
  ListMusic,
  Loader2,
  LogOut,
  Music2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Unplug,
  AlertCircle,
} from "lucide-react";

type ActiveProvider = "spotify" | "youtube";

interface SafeConnection {
  provider: string;
  providerAccountId: string;
  displayName: string | null;
  avatarUrl: string | null;
  connectedAt: string;
  hasRefreshToken: boolean;
}

interface UserPlaylist {
  provider: ActiveProvider;
  id: string;
  name: string;
  description?: string;
  thumbnailUrl?: string;
  trackCount?: number;
  url?: string;
}

interface TransferJobSummary {
  id: string;
  sourceProvider: string;
  targetProvider: string;
  sourcePlaylistName: string;
  targetPlaylistName: string;
  status: string;
  totalTracks: number;
  processedTracks: number;
  matchedTracks: number;
  needsReviewTracks: number;
  unmatchedTracks: number;
  writtenTracks: number;
  failedTracks: number;
  targetPlaylistUrl: string | null;
  createdAt: string;
}

const PROVIDER_META: Record<
  ActiveProvider,
  { name: string; accent: string; badgeBg: string; placeholder: string }
> = {
  youtube: {
    name: "YouTube",
    accent: "text-brand-youtube",
    badgeBg: "bg-brand-youtube/15 text-brand-youtube border-brand-youtube/30",
    placeholder: "https://www.youtube.com/playlist?list=PL...",
  },
  spotify: {
    name: "Spotify",
    accent: "text-brand-spotify",
    badgeBg: "bg-brand-spotify/15 text-brand-spotify border-brand-spotify/30",
    placeholder: "https://open.spotify.com/playlist/...",
  },
};

function statusLabel(job: TransferJobSummary): { text: string; tone: string } {
  switch (job.status) {
    case "queued":
      return { text: "Queued", tone: "bg-zinc-800 text-zinc-300" };
    case "fetching":
      return { text: "Fetching playlist", tone: "bg-sky-500/15 text-sky-300" };
    case "matching":
      return {
        text: `Matching ${job.processedTracks}/${job.totalTracks}`,
        tone: "bg-amber-500/15 text-amber-300",
      };
    case "ready_for_review":
      return {
        text: "Ready for review",
        tone: "bg-brand-gold/20 text-brand-gold",
      };
    case "writing":
      return {
        text: `Writing ${job.writtenTracks} tracks`,
        tone: "bg-indigo-500/15 text-indigo-300",
      };
    case "completed":
      return {
        text: `Completed (${job.writtenTracks})`,
        tone: "bg-emerald-500/15 text-emerald-300",
      };
    case "completed_with_errors":
      return {
        text: `Done (${job.failedTracks} failed)`,
        tone: "bg-orange-500/15 text-orange-300",
      };
    case "failed":
      return { text: "Failed", tone: "bg-red-500/15 text-red-300" };
    default:
      return { text: job.status, tone: "bg-zinc-800 text-zinc-300" };
  }
}

export default function WorkspaceDashboard() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [connections, setConnections] = useState<SafeConnection[]>([]);
  const [jobs, setJobs] = useState<TransferJobSummary[]>([]);
  const [loadingSession, setLoadingSession] = useState(true);

  const [sourceProvider, setSourceProvider] =
    useState<ActiveProvider>("youtube");
  const [targetProvider, setTargetProvider] =
    useState<ActiveProvider>("spotify");
  const [inputMode, setInputMode] = useState<"url" | "picker">("url");
  const [playlistUrl, setPlaylistUrl] = useState("");
  const [selectedPlaylist, setSelectedPlaylist] = useState<UserPlaylist | null>(
    null
  );
  const [userPlaylists, setUserPlaylists] = useState<UserPlaylist[]>([]);
  const [loadingPlaylists, setLoadingPlaylists] = useState(false);

  const [targetName, setTargetName] = useState("");
  const [targetPublic, setTargetPublic] = useState(false);
  const [autoTransfer, setAutoTransfer] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(
    searchParams?.get("error") ?? null
  );
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(
    searchParams?.get("connected")
      ? `Connected ${searchParams.get("connected")} securely.`
      : null
  );

  const connMap = new Map(connections.map((c) => [c.provider, c]));
  const isSourceConnected = connMap.has(sourceProvider);
  const isTargetConnected = connMap.has(targetProvider);

  const loadWorkspace = useCallback(async () => {
    try {
      const [sessRes, jobsRes] = await Promise.all([
        fetch("/api/auth/session", { cache: "no-store" }),
        fetch("/api/transfers", { cache: "no-store" }),
      ]);
      if (sessRes.ok) {
        const sData = (await sessRes.json()) as {
          connections: SafeConnection[];
        };
        setConnections(sData.connections ?? []);
      }
      if (jobsRes.ok) {
        const jData = (await jobsRes.json()) as { jobs: TransferJobSummary[] };
        setJobs(jData.jobs ?? []);
      }
    } finally {
      setLoadingSession(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  // Auto-refresh active background jobs every 4 seconds
  useEffect(() => {
    const hasActive = jobs.some((j) =>
      ["queued", "fetching", "matching", "writing"].includes(j.status)
    );
    if (!hasActive) return;
    const timer = setInterval(loadWorkspace, 4000);
    return () => clearInterval(timer);
  }, [jobs, loadWorkspace]);

  const loadSourcePlaylists = useCallback(async () => {
    if (!connMap.has(sourceProvider)) {
      setUserPlaylists([]);
      return;
    }
    setLoadingPlaylists(true);
    setBannerError(null);
    try {
      const res = await fetch(`/api/playlists/${sourceProvider}`);
      const data = (await res.json()) as {
        playlists?: UserPlaylist[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "Failed to load playlists");
      setUserPlaylists(data.playlists ?? []);
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : "Could not load playlists."
      );
    } finally {
      setLoadingPlaylists(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceProvider, connections.length]);

  useEffect(() => {
    if (inputMode === "picker") {
      loadSourcePlaylists();
    }
  }, [inputMode, loadSourcePlaylists]);

  const handleSwapDirection = () => {
    setSourceProvider(targetProvider);
    setTargetProvider(sourceProvider);
    setPlaylistUrl("");
    setSelectedPlaylist(null);
    setUserPlaylists([]);
  };

  const handleDisconnect = async (provider: ActiveProvider) => {
    await fetch(`/api/auth/disconnect/${provider}`, { method: "POST" });
    setBannerSuccess(`Disconnected ${PROVIDER_META[provider].name}.`);
    await loadWorkspace();
  };

  const handleSignOut = async () => {
    await fetch("/api/auth/session", { method: "DELETE" });
    setConnections([]);
    setJobs([]);
    setBannerSuccess("Signed out of Youify.");
  };

  const handleStartTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerError(null);

    const playlistUrlOrId =
      inputMode === "picker" ? selectedPlaylist?.id ?? "" : playlistUrl.trim();

    if (!playlistUrlOrId) {
      setBannerError(
        inputMode === "picker"
          ? "Pick a playlist from your library first."
          : "Paste a playlist URL or ID first."
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceProvider,
          targetProvider,
          playlistUrlOrId,
          sourcePlaylistName: selectedPlaylist?.name,
          targetPlaylistName: targetName.trim() || undefined,
          targetPlaylistPublic: targetPublic,
          autoTransfer,
        }),
      });
      const data = (await res.json()) as { jobId?: string; error?: string };
      if (!res.ok || !data.jobId) {
        throw new Error(data.error ?? "Failed to start transfer job.");
      }
      router.push(`/transfers/${data.jobId}`);
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : "Failed to start transfer."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* Top Navbar */}
      <header className="border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-brand-gold text-zinc-950 flex items-center justify-center">
              <Music2 className="w-4 h-4" />
            </div>
            <span className="font-display text-xl font-bold text-brand-gold">
              Youify
            </span>
          </Link>

          <div className="flex items-center gap-3">
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-zinc-400">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              Server-side encrypted vault
            </span>
            {connections.length > 0 && (
              <button
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-800 text-xs text-zinc-300 hover:bg-zinc-900 transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-8 space-y-8">
        {/* Alerts */}
        {bannerError && (
          <div className="flex items-start gap-3 p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-sm text-red-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
            <span className="flex-1">{bannerError}</span>
            <button
              onClick={() => setBannerError(null)}
              className="text-xs underline text-red-300"
            >
              Dismiss
            </button>
          </div>
        )}
        {bannerSuccess && (
          <div className="flex items-start gap-3 p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-sm text-emerald-200">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            <span className="flex-1">{bannerSuccess}</span>
            <button
              onClick={() => setBannerSuccess(null)}
              className="text-xs underline text-emerald-300"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* 1. Connected Music Platforms */}
        <section>
          <h2 className="text-sm font-medium uppercase tracking-wider text-zinc-400 mb-3">
            Connected Accounts
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {(["spotify", "youtube"] as const).map((provider) => {
              const conn = connMap.get(provider);
              const meta = PROVIDER_META[provider];
              return (
                <div
                  key={provider}
                  className="p-4 rounded-2xl border border-zinc-800 bg-zinc-900/50 flex flex-col justify-between gap-4"
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-sm font-semibold ${meta.accent}`}
                    >
                      {meta.name}
                    </span>
                    {conn ? (
                      <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">
                        <CheckCircle2 className="w-3 h-3" /> Connected
                      </span>
                    ) : (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400">
                        Not connected
                      </span>
                    )}
                  </div>

                  {conn ? (
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">
                          {conn.displayName ?? conn.providerAccountId}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          Tokens encrypted server-side
                        </p>
                      </div>
                      <button
                        onClick={() => handleDisconnect(provider)}
                        title={`Disconnect ${meta.name}`}
                        className="p-2 rounded-lg border border-zinc-800 text-zinc-400 hover:text-red-400 hover:border-red-500/40 transition"
                      >
                        <Unplug className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <a
                      href={`/api/auth/connect/${provider}?returnTo=/app`}
                      className="w-full text-center py-2 rounded-xl bg-zinc-100 text-zinc-950 text-xs font-semibold hover:bg-white transition"
                    >
                      Connect {meta.name}
                    </a>
                  )}
                </div>
              );
            })}

            {/* Phase 4 Placeholders */}
            {(
              [
                { name: "Apple Music", note: "MusicKit JS + Batch ISRC" },
                { name: "TIDAL", note: "Open API v2 + PKCE + ISRC" },
              ] as const
            ).map((upcoming) => (
              <div
                key={upcoming.name}
                className="p-4 rounded-2xl border border-zinc-800/60 border-dashed bg-zinc-900/20 flex flex-col justify-between gap-3 opacity-70"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-zinc-300">
                    {upcoming.name}
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400">
                    Phase 4
                  </span>
                </div>
                <p className="text-xs text-zinc-500">{upcoming.note}</p>
              </div>
            ))}
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* 2. New Transfer Form */}
          <section className="lg:col-span-7 p-6 rounded-2xl border border-zinc-800 bg-zinc-900/40">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h1 className="text-xl font-semibold text-white">
                  New Playlist Transfer
                </h1>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Runs in the background via Inngest—safe to leave the page.
                </p>
              </div>
            </div>

            {/* Direction Bar */}
            <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-zinc-950 border border-zinc-800 mb-6">
              <div className="flex-1 text-center">
                <span className="block text-[10px] uppercase tracking-wider text-zinc-500">
                  From
                </span>
                <span
                  className={`text-sm font-semibold ${PROVIDER_META[sourceProvider].accent}`}
                >
                  {PROVIDER_META[sourceProvider].name}
                </span>
              </div>

              <button
                type="button"
                onClick={handleSwapDirection}
                className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-700 hover:border-brand-gold text-zinc-200 transition"
                title="Swap direction"
              >
                <ArrowLeftRight className="w-4 h-4" />
              </button>

              <div className="flex-1 text-center">
                <span className="block text-[10px] uppercase tracking-wider text-zinc-500">
                  To
                </span>
                <span
                  className={`text-sm font-semibold ${PROVIDER_META[targetProvider].accent}`}
                >
                  {PROVIDER_META[targetProvider].name}
                </span>
              </div>
            </div>

            <form onSubmit={handleStartTransfer} className="space-y-5">
              {/* Source selection tabs */}
              <div className="flex gap-2 p-1 rounded-xl bg-zinc-950 border border-zinc-800 w-fit">
                <button
                  type="button"
                  onClick={() => setInputMode("url")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                    inputMode === "url"
                      ? "bg-zinc-800 text-white"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Paste URL / ID
                </button>
                <button
                  type="button"
                  onClick={() => setInputMode("picker")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                    inputMode === "picker"
                      ? "bg-zinc-800 text-white"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <ListMusic className="w-3.5 h-3.5" />
                  Pick From Library
                </button>
              </div>

              {inputMode === "url" ? (
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    {PROVIDER_META[sourceProvider].name} Playlist Link or ID
                  </label>
                  <input
                    type="text"
                    value={playlistUrl}
                    onChange={(e) => setPlaylistUrl(e.target.value)}
                    placeholder={PROVIDER_META[sourceProvider].placeholder}
                    className="w-full px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-brand-gold"
                  />
                  {sourceProvider === "youtube" && !isSourceConnected && (
                    <p className="mt-1.5 text-[11px] text-zinc-500">
                      Public YouTube playlists work without connecting Google.
                      Connect YouTube for private/unlisted playlists.
                    </p>
                  )}
                </div>
              ) : (
                <div>
                  {!isSourceConnected ? (
                    <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-950 text-center space-y-2">
                      <p className="text-xs text-zinc-400">
                        Connect {PROVIDER_META[sourceProvider].name} to browse
                        your playlists.
                      </p>
                      <a
                        href={`/api/auth/connect/${sourceProvider}?returnTo=/app`}
                        className="inline-block px-4 py-2 rounded-lg bg-zinc-100 text-zinc-950 text-xs font-semibold"
                      >
                        Connect {PROVIDER_META[sourceProvider].name}
                      </a>
                    </div>
                  ) : loadingPlaylists ? (
                    <div className="p-6 flex items-center justify-center gap-2 text-xs text-zinc-400">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Loading your {PROVIDER_META[sourceProvider].name}{" "}
                      playlists...
                    </div>
                  ) : userPlaylists.length === 0 ? (
                    <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-950 text-xs text-zinc-400 text-center">
                      No playlists found in your{" "}
                      {PROVIDER_META[sourceProvider].name} account.
                    </div>
                  ) : (
                    <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                      {userPlaylists.map((pl) => {
                        const active = selectedPlaylist?.id === pl.id;
                        return (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => {
                              setSelectedPlaylist(pl);
                              if (!targetName) setTargetName(pl.name);
                            }}
                            className={`w-full flex items-center gap-3 p-2.5 rounded-xl border text-left transition ${
                              active
                                ? "border-brand-gold bg-brand-gold/10"
                                : "border-zinc-800 bg-zinc-950 hover:border-zinc-700"
                            }`}
                          >
                            {pl.thumbnailUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={pl.thumbnailUrl}
                                alt=""
                                className="w-10 h-10 rounded-lg object-cover shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-lg bg-zinc-800 flex items-center justify-center shrink-0">
                                <Music2 className="w-4 h-4 text-zinc-500" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-white truncate">
                                {pl.name}
                              </p>
                              <p className="text-xs text-zinc-500">
                                {pl.trackCount ?? "?"} tracks
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Destination options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    New Playlist Name (optional)
                  </label>
                  <input
                    type="text"
                    value={targetName}
                    onChange={(e) => setTargetName(e.target.value)}
                    placeholder="Defaults to source playlist name"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-brand-gold"
                  />
                </div>

                <div className="flex flex-col justify-end gap-2 pb-1">
                  <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={targetPublic}
                      onChange={(e) => setTargetPublic(e.target.checked)}
                      className="rounded border-zinc-700 bg-zinc-950 accent-brand-gold"
                    />
                    Make new playlist public
                  </label>
                  <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoTransfer}
                      onChange={(e) => setAutoTransfer(e.target.checked)}
                      className="rounded border-zinc-700 bg-zinc-950 accent-brand-gold"
                    />
                    <span>
                      Auto-transfer immediately{" "}
                      <span className="text-zinc-500">(skip review step)</span>
                    </span>
                  </label>
                </div>
              </div>

              {!isTargetConnected && !loadingSession && (
                <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200 flex items-center justify-between gap-3">
                  <span>
                    Connect {PROVIDER_META[targetProvider].name} first so Youify
                    can create the destination playlist.
                  </span>
                  <a
                    href={`/api/auth/connect/${targetProvider}?returnTo=/app`}
                    className="shrink-0 px-3 py-1.5 rounded-lg bg-brand-gold text-zinc-950 font-semibold"
                  >
                    Connect
                  </a>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !isTargetConnected}
                className="w-full py-3.5 rounded-xl bg-brand-gold text-zinc-950 font-semibold text-sm flex items-center justify-center gap-2 hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Queueing background job...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    {autoTransfer
                      ? "Match & Transfer in Background"
                      : "Match Tracks & Review"}
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          </section>

          {/* 3. Recent Transfers */}
          <section className="lg:col-span-5 p-6 rounded-2xl border border-zinc-800 bg-zinc-900/40">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-zinc-400" />
                Recent Transfers
              </h2>
              <button
                onClick={loadWorkspace}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition"
                title="Refresh"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            {loadingSession ? (
              <p className="text-xs text-zinc-500 py-6 text-center">
                Loading transfers...
              </p>
            ) : jobs.length === 0 ? (
              <div className="py-10 text-center space-y-1">
                <p className="text-sm text-zinc-400">No transfers yet.</p>
                <p className="text-xs text-zinc-500">
                  Start a job on the left—you can close this tab anytime and
                  come back to your progress here.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {jobs.map((job) => {
                  const badge = statusLabel(job);
                  return (
                    <Link
                      key={job.id}
                      href={`/transfers/${job.id}`}
                      className="block p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/70 hover:border-zinc-700 transition"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-white truncate">
                            {job.targetPlaylistName || job.sourcePlaylistName}
                          </p>
                          <p className="text-[11px] text-zinc-500 mt-0.5 capitalize">
                            {job.sourceProvider} → {job.targetProvider} •{" "}
                            {job.totalTracks} tracks
                          </p>
                        </div>
                        <span
                          className={`shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-full ${badge.tone}`}
                        >
                          {badge.text}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
