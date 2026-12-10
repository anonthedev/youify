"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Loader2,
  Music2,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  XCircle,
} from "lucide-react";
import type {
  NormalizedTrackMeta,
  ProviderId,
  ScoredCandidate,
} from "@/db/schema";

interface TransferJob {
  id: string;
  sourceProvider: ProviderId;
  targetProvider: ProviderId;
  sourcePlaylistName: string;
  sourcePlaylistUrl: string | null;
  targetPlaylistId: string | null;
  targetPlaylistName: string;
  targetPlaylistDescription: string | null;
  targetPlaylistPublic: boolean;
  targetPlaylistUrl: string | null;
  autoTransfer: boolean;
  status: string;
  totalTracks: number;
  processedTracks: number;
  matchedTracks: number;
  needsReviewTracks: number;
  unmatchedTracks: number;
  writtenTracks: number;
  failedTracks: number;
  errorMessage: string | null;
}

interface TransferItemRow {
  id: number;
  position: number;
  sourceTrackId: string;
  sourceTitle: string;
  sourceArtists: string[];
  sourceAlbum: string | null;
  sourceDurationMs: number | null;
  sourceThumbnailUrl: string | null;
  sourceMeta: {
    channelTitle?: string;
    normalized?: NormalizedTrackMeta;
  } | null;
  matchStatus: "pending" | "matched" | "needs_review" | "unmatched" | "skipped";
  matchScore: number | null;
  matchReason: string | null;
  selectedTargetId: string | null;
  selectedTargetUri: string | null;
  selectedTargetTitle: string | null;
  selectedTargetArtists: string[] | null;
  selectedTargetAlbum: string | null;
  selectedTargetThumbnailUrl: string | null;
  selectedTargetUrl: string | null;
  candidates: ScoredCandidate[];
  writeStatus: "pending" | "written" | "failed" | "skipped";
  writeError: string | null;
  included: boolean;
}

type FilterTab = "all" | "matched" | "needs_review" | "unmatched";

function formatProviderLabel(provider: ProviderId | string): string {
  switch (provider) {
    case "spotify":
      return "Spotify";
    case "youtube":
      return "YouTube";
    case "youtube_music":
      return "YouTube Music";
    case "csv":
      return "CSV";
    case "m3u":
      return "M3U";
    default:
      return provider;
  }
}

function formatDuration(ms?: number | null): string {
  if (!ms || ms <= 0) return "--:--";
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export default function TransferReviewClient({ jobId }: { jobId: string }) {
  const [job, setJob] = useState<TransferJob | null>(null);
  const [items, setItems] = useState<TransferItemRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<FilterTab>("all");
  const [expandedItemId, setExpandedItemId] = useState<number | null>(null);
  const [manualQuery, setManualQuery] = useState("");
  const [manualResults, setManualResults] = useState<ScoredCandidate[]>([]);
  const [searchingManual, setSearchingManual] = useState(false);

  const [playlistName, setPlaylistName] = useState("");
  const [playlistPublic, setPlaylistPublic] = useState(false);
  const [startingWrite, setStartingWrite] = useState(false);
  const [queuedPolls, setQueuedPolls] = useState(0);

  const fetchJob = useCallback(async () => {
    try {
      const res = await fetch(`/api/transfers/${jobId}`, { cache: "no-store" });
      const data = (await res.json()) as {
        job?: TransferJob;
        items?: TransferItemRow[];
        error?: string;
      };
      if (!res.ok || !data.job) {
        throw new Error(data.error ?? "Failed to load transfer job.");
      }
      setJob(data.job);
      setItems(data.items ?? []);
      setPlaylistName((prev) => prev || data.job!.targetPlaylistName);
      setPlaylistPublic(data.job.targetPlaylistPublic);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load transfer.");
    } finally {
      setLoading(false);
    }
  }, [jobId]);

  useEffect(() => {
    fetchJob();
  }, [fetchJob]);

  const isRunning = Boolean(
    job && ["queued", "fetching", "matching", "writing"].includes(job.status)
  );

  useEffect(() => {
    if (!isRunning) {
      setQueuedPolls(0);
      return;
    }
    const interval = setInterval(() => {
      if (job?.status === "queued") {
        setQueuedPolls((n) => n + 1);
      } else {
        setQueuedPolls(0);
      }
      void fetchJob();
    }, 2000);
    return () => clearInterval(interval);
  }, [isRunning, job?.status, fetchJob]);

  const counts = useMemo(() => {
    let matched = 0;
    let review = 0;
    let unmatched = 0;
    let selectedWritable = 0;

    for (const item of items) {
      if (item.matchStatus === "matched") matched++;
      else if (item.matchStatus === "needs_review") review++;
      else if (
        item.matchStatus === "unmatched" ||
        item.matchStatus === "skipped"
      )
        unmatched++;

      if (item.included && item.selectedTargetId) selectedWritable++;
    }
    return { matched, review, unmatched, selectedWritable };
  }, [items]);

  const filteredItems = useMemo(() => {
    if (tab === "all") return items;
    if (tab === "unmatched") {
      return items.filter(
        (i) => i.matchStatus === "unmatched" || i.matchStatus === "skipped"
      );
    }
    return items.filter((i) => i.matchStatus === tab);
  }, [items, tab]);

  const handleToggleInclude = async (item: TransferItemRow) => {
    const nextIncluded = !item.included;
    setItems((prev) =>
      prev.map((row) =>
        row.id === item.id ? { ...row, included: nextIncluded } : row
      )
    );
    await fetch(`/api/transfers/${jobId}/items/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ included: nextIncluded }),
    });
  };

  const handleSelectCandidate = async (
    itemId: number,
    candidate: ScoredCandidate
  ) => {
    const res = await fetch(`/api/transfers/${jobId}/items/${itemId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        included: true,
        selectedCandidate: {
          id: candidate.id,
          uri: candidate.uri,
          title: candidate.title,
          artists: candidate.artists,
          album: candidate.album,
          durationMs: candidate.durationMs,
          thumbnailUrl: candidate.thumbnailUrl,
          url: candidate.url,
        },
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as { item: TransferItemRow };
      setItems((prev) =>
        prev.map((row) => (row.id === itemId ? data.item : row))
      );
      setExpandedItemId(null);
      setManualResults([]);
      setManualQuery("");
    }
  };

  const handleManualSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (manualQuery.trim().length < 2) return;
    setSearchingManual(true);
    try {
      const res = await fetch(
        `/api/transfers/${jobId}/search?q=${encodeURIComponent(manualQuery.trim())}`
      );
      const data = (await res.json()) as {
        candidates?: ScoredCandidate[];
        error?: string;
      };
      setManualResults(data.candidates ?? []);
    } finally {
      setSearchingManual(false);
    }
  };

  const handleStartWrite = async (retryFailed = false) => {
    if (!job) return;
    setStartingWrite(true);
    setError(null);
    try {
      // Save playlist name/privacy edits first
      if (!retryFailed && playlistName.trim()) {
        await fetch(`/api/transfers/${jobId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetPlaylistName: playlistName.trim(),
            targetPlaylistPublic: playlistPublic,
          }),
        });
      }

      const res = await fetch(`/api/transfers/${jobId}/start-write`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ retryFailed }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Failed to start transfer");
      await fetchJob();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to start writing playlist."
      );
    } finally {
      setStartingWrite(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center gap-2 text-zinc-400">
        <Loader2 className="w-5 h-5 animate-spin text-brand-gold" />
        Loading transfer...
      </div>
    );
  }

  if (!job) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-6">
        <p className="text-red-300">{error ?? "Transfer not found."}</p>
        <Link
          href="/app"
          className="px-4 py-2 rounded-lg bg-zinc-800 text-sm text-white"
        >
          Back to Studio
        </Link>
      </div>
    );
  }

  const isFileExportJob =
    job.targetProvider === "csv" || job.targetProvider === "m3u";
  const includedCount = items.filter((i) => i.included).length;

  const progressPct =
    job.status === "writing"
      ? counts.selectedWritable > 0
        ? Math.round(
            ((job.writtenTracks + job.failedTracks) / counts.selectedWritable) *
              100
          )
        : 0
      : job.totalTracks > 0
        ? Math.round((job.processedTracks / job.totalTracks) * 100)
        : 0;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 pb-20">
      <header className="border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <Link
            href="/app"
            className="inline-flex items-center gap-2 text-sm text-zinc-300 hover:text-white transition"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Studio
          </Link>

          <div className="text-xs text-zinc-400">
            {formatProviderLabel(job.sourceProvider)} →{" "}
            {formatProviderLabel(job.targetProvider)}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-8 space-y-6">
        {/* Top Summary & Actions Card */}
        <section className="p-6 rounded-2xl border border-zinc-800 bg-zinc-900/50 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-2xl font-bold text-white">
                  {job.sourcePlaylistName}
                </h1>
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-zinc-800 text-zinc-300 uppercase tracking-wide">
                  {job.status.replaceAll("_", " ")}
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                {isFileExportJob ? (
                  <>
                    {job.totalTracks} tracks fetched • {includedCount} selected
                    for export
                  </>
                ) : (
                  <>
                    {job.totalTracks} tracks • {counts.matched} matched •{" "}
                    {counts.review} needs review • {counts.unmatched}{" "}
                    unmatched/skipped
                  </>
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {isFileExportJob && !isRunning && items.length > 0 && (
                <>
                  <a
                    href={`/api/transfers/${job.id}/export?format=csv`}
                    className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm transition ${
                      job.targetProvider === "csv"
                        ? "bg-brand-gold text-zinc-950 hover:brightness-110"
                        : "border border-zinc-700 bg-zinc-900 text-zinc-100 hover:border-brand-gold"
                    }`}
                  >
                    <Download className="w-4 h-4" />
                    Download .CSV
                  </a>
                  <a
                    href={`/api/transfers/${job.id}/export?format=m3u`}
                    className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm transition ${
                      job.targetProvider === "m3u"
                        ? "bg-brand-gold text-zinc-950 hover:brightness-110"
                        : "border border-zinc-700 bg-zinc-900 text-zinc-100 hover:border-brand-gold"
                    }`}
                  >
                    <Download className="w-4 h-4" />
                    Download .M3U8
                  </a>
                </>
              )}

              {!isFileExportJob && !isRunning && counts.selectedWritable > 0 && (
                <div className="flex items-center gap-1.5">
                  <a
                    href={`/api/transfers/${job.id}/export?format=csv`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-800 bg-zinc-950 text-xs text-zinc-300 hover:border-zinc-600 hover:text-white transition"
                    title="Export selected matches as CSV"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSV
                  </a>
                  <a
                    href={`/api/transfers/${job.id}/export?format=m3u`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-800 bg-zinc-950 text-xs text-zinc-300 hover:border-zinc-600 hover:text-white transition"
                    title="Export selected matches as M3U8"
                  >
                    <Download className="w-3.5 h-3.5" />
                    M3U8
                  </a>
                </div>
              )}

              {!isFileExportJob && job.targetPlaylistUrl && (
                <a
                  href={job.targetPlaylistUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-spotify text-zinc-950 font-semibold text-sm hover:brightness-110 transition shrink-0"
                >
                  Open on {formatProviderLabel(job.targetProvider)}
                  <ExternalLink className="w-4 h-4" />
                </a>
              )}
            </div>
          </div>

          {/* Live Progress Bar when running */}
          {isRunning && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-zinc-300">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-gold" />
                  {job.status === "writing"
                    ? `Writing tracks to ${formatProviderLabel(job.targetProvider)} (${job.writtenTracks}/${counts.selectedWritable})...`
                    : job.status === "fetching"
                      ? `Fetching playlist metadata from ${formatProviderLabel(job.sourceProvider)}...`
                      : `Matching tracks (${job.processedTracks}/${job.totalTracks})...`}
                </span>
                <span>{progressPct}%</span>
              </div>
              <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-brand-gold transition-all duration-500"
                  style={{ width: `${Math.max(4, progressPct)}%` }}
                />
              </div>
              <p className="text-[11px] text-zinc-500">
                You can close this tab and come back to this URL anytime.
              </p>
              {job.status === "queued" && queuedPolls >= 8 && (
                <p className="text-xs text-amber-300">
                  Still waiting for the background worker to pick up this job.
                  In local dev, make sure{" "}
                  <code className="px-1.5 py-0.5 rounded bg-zinc-800 text-amber-200">
                    pnpm dev:inngest
                  </code>{" "}
                  is running alongside{" "}
                  <code className="px-1.5 py-0.5 rounded bg-zinc-800 text-amber-200">
                    pnpm dev
                  </code>
                  .
                </p>
              )}
            </div>
          )}

          {(error || job.errorMessage) && (
            <div className="p-3.5 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-200">
              {error ?? job.errorMessage}
            </div>
          )}

          {/* Review Controls & Transfer Launch */}
          {(job.status === "ready_for_review" ||
            job.status === "completed_with_errors") && (
            <div className="pt-4 border-t border-zinc-800 flex flex-col md:flex-row items-stretch md:items-end justify-between gap-4">
              {job.status === "ready_for_review" ? (
                <>
                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        Destination Playlist Name
                      </label>
                      <input
                        type="text"
                        value={playlistName}
                        onChange={(e) => setPlaylistName(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-brand-gold"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-xs text-zinc-300 self-end pb-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={playlistPublic}
                        onChange={(e) => setPlaylistPublic(e.target.checked)}
                        className="accent-brand-gold"
                      />
                      Public playlist
                    </label>
                  </div>

                  <button
                    onClick={() => handleStartWrite(false)}
                    disabled={startingWrite || counts.selectedWritable === 0}
                    className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-brand-gold text-zinc-950 font-semibold text-sm hover:brightness-110 disabled:opacity-40 transition"
                  >
                    {startingWrite ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    Transfer {counts.selectedWritable} Tracks
                  </button>
                </>
              ) : (
                <div className="w-full flex items-center justify-between gap-4">
                  <p className="text-xs text-orange-300">
                    {job.writtenTracks} tracks transferred, {job.failedTracks}{" "}
                    failed.
                  </p>
                  <button
                    onClick={() => handleStartWrite(true)}
                    disabled={startingWrite}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-orange-500 text-zinc-950 font-semibold text-xs"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry Failed Tracks
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* 3-Tier Filter Tabs (hidden on direct file exports) */}
        {!isFileExportJob && (
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: "all", label: `All (${items.length})` },
                { key: "matched", label: `Matched (${counts.matched})` },
                {
                  key: "needs_review",
                  label: `Needs Review (${counts.review})`,
                },
                { key: "unmatched", label: `Unmatched (${counts.unmatched})` },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-medium border transition ${
                  tab === t.key
                    ? "border-brand-gold bg-brand-gold/15 text-brand-gold"
                    : "border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}

        {/* Track Rows */}
        <section className="space-y-2.5">
          {filteredItems.map((item) => {
            const isExpanded = expandedItemId === item.id;
            const norm = item.sourceMeta?.normalized;

            return (
              <div
                key={item.id}
                className={`rounded-2xl border p-4 transition ${
                  item.matchStatus === "needs_review"
                    ? "border-amber-500/35 bg-amber-500/[0.04]"
                    : item.matchStatus === "unmatched" ||
                        item.matchStatus === "skipped"
                      ? "border-zinc-800/80 bg-zinc-900/30"
                      : "border-zinc-800 bg-zinc-900/50"
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center gap-4">
                  {/* Checkbox + Source Track */}
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <input
                      type="checkbox"
                      checked={item.included}
                      disabled={
                        isFileExportJob
                          ? item.matchStatus === "skipped"
                          : !item.selectedTargetId
                      }
                      onChange={() => handleToggleInclude(item)}
                      className="mt-1.5 accent-brand-gold cursor-pointer disabled:opacity-30"
                    />
                    {item.sourceThumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.sourceThumbnailUrl}
                        alt=""
                        className="w-12 h-12 rounded-lg object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-lg bg-zinc-800 flex items-center justify-center shrink-0">
                        <Music2 className="w-4 h-4 text-zinc-500" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-white truncate">
                        {item.sourceTitle}
                      </p>
                      <p className="text-xs text-zinc-400 truncate">
                        {item.sourceArtists?.join(", ") ||
                          item.sourceMeta?.channelTitle ||
                          "Unknown"}{" "}
                        • {formatDuration(item.sourceDurationMs)}
                      </p>
                      {norm && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
                          <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300">
                            Parsed: {norm.title}
                          </span>
                          {norm.singers.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                              Singers: {norm.singers.join(", ")}
                            </span>
                          )}
                          {norm.filmOrAlbum && (
                            <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                              Film/Album: {norm.filmOrAlbum}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Target Match (or Export Info for file exports) */}
                  {isFileExportJob ? (
                    <div className="flex items-center justify-between gap-3 shrink-0 text-xs text-zinc-400">
                      <span className="truncate max-w-[200px]">
                        {item.sourceAlbum ?? ""}
                      </span>
                      {item.matchStatus === "skipped" ? (
                        <span className="px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-500 text-[11px]">
                          Unavailable
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[11px]">
                          Included
                        </span>
                      )}
                    </div>
                  ) : (
                  <div className="flex items-center justify-between gap-3 flex-1 min-w-0 lg:border-l lg:border-zinc-800 lg:pl-4">
                    {item.selectedTargetId ? (
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {item.selectedTargetThumbnailUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.selectedTargetThumbnailUrl}
                            alt=""
                            className="w-11 h-11 rounded-lg object-cover shrink-0"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <a
                              href={item.selectedTargetUrl ?? "#"}
                              target="_blank"
                              rel="noreferrer"
                              className="text-sm font-medium text-white hover:text-brand-gold truncate"
                            >
                              {item.selectedTargetTitle}
                            </a>
                            {item.matchScore !== null && (
                              <span
                                className={`shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                  item.matchScore >= 78
                                    ? "bg-emerald-500/15 text-emerald-300"
                                    : "bg-amber-500/15 text-amber-300"
                                }`}
                              >
                                {item.matchScore}%
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-zinc-400 truncate">
                            {item.selectedTargetArtists?.join(", ")}
                            {item.selectedTargetAlbum
                              ? ` • ${item.selectedTargetAlbum}`
                              : ""}
                          </p>
                          <p className="text-[10px] text-zinc-500 truncate">
                            {item.matchReason}
                            {item.writeStatus === "written" && " • Written ✓"}
                            {item.writeStatus === "failed" &&
                              ` • Failed: ${item.writeError}`}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-zinc-400">
                        {item.matchStatus === "pending" ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-500" />
                            Matching shortly...
                          </>
                        ) : (
                          <>
                            {item.matchStatus === "skipped" ? (
                              <AlertTriangle className="w-4 h-4 text-zinc-500 shrink-0" />
                            ) : (
                              <XCircle className="w-4 h-4 text-red-400 shrink-0" />
                            )}
                            <span>
                              {item.matchReason ?? "No confident match"}
                            </span>
                          </>
                        )}
                      </div>
                    )}

                    {/* Write Status / Swap Button */}
                    <div className="flex items-center gap-2 shrink-0">
                      {item.writeStatus === "written" && (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      )}
                      {job.status === "ready_for_review" && (
                        <button
                          type="button"
                          onClick={() => {
                            setExpandedItemId(isExpanded ? null : item.id);
                            setManualResults([]);
                            setManualQuery(norm?.title ?? item.sourceTitle);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-700 text-xs text-zinc-200 hover:border-brand-gold transition"
                        >
                          Swap
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                  )}
                </div>

                {/* Expandable Candidate Picker + Manual Search */}
                {isExpanded && (
                  <div className="mt-4 pt-4 border-t border-zinc-800 space-y-4">
                    {item.candidates.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                          <Sparkles className="w-3 h-3 text-brand-gold" />
                          Top Suggested Candidates
                        </p>
                        {item.candidates.map((cand) => {
                          const isCurrent = cand.id === item.selectedTargetId;
                          return (
                            <button
                              key={cand.id}
                              type="button"
                              onClick={() =>
                                handleSelectCandidate(item.id, cand)
                              }
                              className={`w-full flex items-center justify-between gap-3 p-2.5 rounded-xl border text-left transition ${
                                isCurrent
                                  ? "border-brand-gold bg-brand-gold/10"
                                  : "border-zinc-800 bg-zinc-950 hover:border-zinc-600"
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-medium text-white truncate">
                                  {cand.title}
                                </p>
                                <p className="text-[11px] text-zinc-400 truncate">
                                  {cand.artists.join(", ")}
                                  {cand.album ? ` • ${cand.album}` : ""} •{" "}
                                  {formatDuration(cand.durationMs)}
                                </p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-[11px] text-zinc-400">
                                  {cand.score}%
                                </span>
                                {isCurrent && (
                                  <Check className="w-4 h-4 text-brand-gold" />
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Manual Search */}
                    <form
                      onSubmit={handleManualSearch}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={manualQuery}
                        onChange={(e) => setManualQuery(e.target.value)}
                        placeholder={`Search ${formatProviderLabel(job.targetProvider)} manually...`}
                        className="flex-1 px-3.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-brand-gold"
                      />
                      <button
                        type="submit"
                        disabled={searchingManual}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-100 text-zinc-950 text-xs font-semibold"
                      >
                        {searchingManual ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Search className="w-3.5 h-3.5" />
                        )}
                        Search
                      </button>
                    </form>

                    {manualResults.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-[11px] text-zinc-400">
                          Manual Search Results
                        </p>
                        {manualResults.map((cand) => (
                          <button
                            key={cand.id}
                            type="button"
                            onClick={() => handleSelectCandidate(item.id, cand)}
                            className="w-full flex items-center justify-between gap-3 p-2.5 rounded-xl border border-zinc-800 bg-zinc-950 hover:border-brand-gold text-left transition"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-medium text-white truncate">
                                {cand.title}
                              </p>
                              <p className="text-[11px] text-zinc-400 truncate">
                                {cand.artists.join(", ")}
                                {cand.album ? ` • ${cand.album}` : ""} •{" "}
                                {formatDuration(cand.durationMs)}
                              </p>
                            </div>
                            <span className="text-[11px] text-brand-gold font-medium">
                              Select
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      </main>
    </div>
  );
}
