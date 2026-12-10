"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Link2,
  ListMusic,
  Loader2,
  LogOut,
  Music2,
  RefreshCw,
  Sparkles,
  Unplug,
  Upload,
} from "lucide-react";
import type { ProviderId } from "@/db/schema";
import {
  MAX_IMPORT_BYTES,
  parsePlaylistFile,
} from "@/lib/formats/playlist-files";

type ActiveProvider = ProviderId;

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

const ALL_PROVIDERS: ActiveProvider[] = [
  "youtube",
  "youtube_music",
  "spotify",
  "csv",
  "m3u",
];

const PROVIDER_META: Record<
  ActiveProvider,
  {
    name: string;
    shortName: string;
    accent: string;
    badgeBg: string;
    placeholder: string;
    authProvider: "spotify" | "youtube" | null;
    isFile: boolean;
  }
> = {
  youtube: {
    name: "YouTube",
    shortName: "YouTube",
    accent: "text-brand-youtube",
    badgeBg: "bg-brand-youtube/15 text-brand-youtube border-brand-youtube/30",
    placeholder: "https://www.youtube.com/playlist?list=PL...",
    authProvider: "youtube",
    isFile: false,
  },
  youtube_music: {
    name: "YouTube Music",
    shortName: "YT Music",
    accent: "text-brand-ytmusic",
    badgeBg: "bg-brand-ytmusic/15 text-brand-ytmusic border-brand-ytmusic/30",
    placeholder: "https://music.youtube.com/playlist?list=PL...",
    authProvider: "youtube",
    isFile: false,
  },
  spotify: {
    name: "Spotify",
    shortName: "Spotify",
    accent: "text-brand-spotify",
    badgeBg: "bg-brand-spotify/15 text-brand-spotify border-brand-spotify/30",
    placeholder: "https://open.spotify.com/playlist/...",
    authProvider: "spotify",
    isFile: false,
  },
  csv: {
    name: "CSV File",
    shortName: "CSV",
    accent: "text-sky-400",
    badgeBg: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    placeholder: "title,artist,album,isrc\nKesariya,Arijit Singh,Brahmastra,INS182201453",
    authProvider: null,
    isFile: true,
  },
  m3u: {
    name: "M3U Playlist",
    shortName: "M3U",
    accent: "text-violet-400",
    badgeBg: "bg-violet-500/15 text-violet-300 border-violet-500/30",
    placeholder: "#EXTM3U\n#EXTINF:268,Arijit Singh - Kesariya\n/Music/Kesariya.mp3",
    authProvider: null,
    isFile: true,
  },
};

function providerLabel(id: string): string {
  return PROVIDER_META[id as ActiveProvider]?.name ?? id;
}

function statusLabel(job: TransferJobSummary): { text: string; tone: string } {
  const isExport =
    job.targetProvider === "csv" || job.targetProvider === "m3u";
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
        text: isExport
          ? `Ready to download (${job.writtenTracks})`
          : `Completed (${job.writtenTracks})`,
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
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [connections, setConnections] = useState<SafeConnection[]>([]);
  const [jobs, setJobs] = useState<TransferJobSummary[]>([]);
  const [loadingSession, setLoadingSession] = useState(true);

  const [sourceProvider, setSourceProvider] =
    useState<ActiveProvider>("youtube_music");
  const [targetProvider, setTargetProvider] =
    useState<ActiveProvider>("spotify");
  const [inputMode, setInputMode] = useState<"url" | "picker">("url");
  const [fileInputMode, setFileInputMode] = useState<"upload" | "paste">(
    "upload"
  );
  const [playlistUrl, setPlaylistUrl] = useState("");
  const [fileContent, setFileContent] = useState("");
  const [fileName, setFileName] = useState("");
  const [isDraggingFile, setIsDraggingFile] = useState(false);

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
      ? `Connected ${searchParams.get("connected")}.`
      : null
  );

  const connMap = new Map(connections.map((c) => [c.provider, c]));
  const sourceMeta = PROVIDER_META[sourceProvider];
  const targetMeta = PROVIDER_META[targetProvider];

  const isSourceConnected = sourceMeta.authProvider
    ? connMap.has(sourceMeta.authProvider)
    : true;
  const isTargetConnected = targetMeta.authProvider
    ? connMap.has(targetMeta.authProvider)
    : true;

  const parsedFilePreview = useMemo(() => {
    if (!sourceMeta.isFile || !fileContent.trim()) return null;
    return parsePlaylistFile(
      sourceProvider as "csv" | "m3u",
      fileContent,
      fileName || undefined
    );
  }, [sourceMeta.isFile, sourceProvider, fileContent, fileName]);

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
    const authKey = PROVIDER_META[sourceProvider].authProvider;
    if (!authKey || !connMap.has(authKey)) {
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
    if (!sourceMeta.isFile && inputMode === "picker") {
      loadSourcePlaylists();
    }
  }, [sourceMeta.isFile, inputMode, loadSourcePlaylists]);

  const resetSourceInputs = () => {
    setPlaylistUrl("");
    setFileContent("");
    setFileName("");
    setSelectedPlaylist(null);
    setUserPlaylists([]);
  };

  const handleSelectSource = (next: ActiveProvider) => {
    if (next === targetProvider) {
      setTargetProvider(sourceProvider);
    }
    setSourceProvider(next);
    resetSourceInputs();
  };

  const handleSelectTarget = (next: ActiveProvider) => {
    if (next === sourceProvider) {
      setSourceProvider(targetProvider);
      resetSourceInputs();
    }
    setTargetProvider(next);
  };

  const handleSwapDirection = () => {
    setSourceProvider(targetProvider);
    setTargetProvider(sourceProvider);
    resetSourceInputs();
  };

  const handleReadFile = async (file: File) => {
    setBannerError(null);
    if (file.size > MAX_IMPORT_BYTES) {
      setBannerError("File is too large. Please keep playlist files under 2 MB.");
      return;
    }
    const text = await file.text();
    setFileContent(text);
    setFileName(file.name);
    const parsed = parsePlaylistFile(
      sourceProvider as "csv" | "m3u",
      text,
      file.name
    );
    if (!targetName && parsed.name) {
      setTargetName(parsed.name);
    }
  };

  const handleDisconnect = async (provider: "spotify" | "youtube") => {
    await fetch(`/api/auth/disconnect/${provider}`, { method: "POST" });
    setBannerSuccess(
      `Disconnected ${provider === "youtube" ? "YouTube & YouTube Music" : "Spotify"}.`
    );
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

    if (sourceMeta.isFile) {
      if (!fileContent.trim()) {
        setBannerError(
          `Upload or paste a ${sourceMeta.name} playlist first.`
        );
        return;
      }
      if (!parsedFilePreview || parsedFilePreview.tracks.length === 0) {
        setBannerError(
          `Could not find any tracks in that ${sourceMeta.name}. Check the format and try again.`
        );
        return;
      }
    } else {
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
    }

    setSubmitting(true);
    try {
      const payload = sourceMeta.isFile
        ? {
            sourceProvider,
            targetProvider,
            fileContent,
            fileName: fileName || undefined,
            sourcePlaylistName: parsedFilePreview?.name,
            targetPlaylistName: targetName.trim() || undefined,
            targetPlaylistPublic: targetPublic,
            autoTransfer: targetMeta.isFile ? false : autoTransfer,
          }
        : {
            sourceProvider,
            targetProvider,
            playlistUrlOrId:
              inputMode === "picker"
                ? selectedPlaylist?.id ?? ""
                : playlistUrl.trim(),
            sourcePlaylistName: selectedPlaylist?.name,
            targetPlaylistName: targetName.trim() || undefined,
            targetPlaylistPublic: targetPublic,
            autoTransfer: targetMeta.isFile ? false : autoTransfer,
          };

      const res = await fetch("/api/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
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

  const canSubmit =
    !submitting &&
    isTargetConnected &&
    (sourceMeta.isFile
      ? Boolean(parsedFilePreview && parsedFilePreview.tracks.length > 0)
      : true);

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
        <h1 className="sr-only">Youify Transfer Studio</h1>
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
            Connected Accounts &amp; Formats
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {(
              [
                {
                  id: "spotify" as const,
                  title: "Spotify",
                  subtitle: "Read & create Spotify playlists",
                  accent: "text-brand-spotify",
                },
                {
                  id: "youtube" as const,
                  title: "YouTube & YouTube Music",
                  subtitle: "One Google sign-in covers both",
                  accent: "text-brand-youtube",
                },
              ] as const
            ).map((account) => {
              const conn = connMap.get(account.id);
              return (
                <div
                  key={account.id}
                  className="p-4 rounded-2xl border border-zinc-800 bg-zinc-900/50 flex flex-col justify-between gap-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-sm font-semibold ${account.accent}`}>
                      {account.title}
                    </span>
                    {conn ? (
                      <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 shrink-0">
                        <CheckCircle2 className="w-3 h-3" /> Connected
                      </span>
                    ) : (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400 shrink-0">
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
                          {account.subtitle}
                        </p>
                      </div>
                      <button
                        onClick={() => handleDisconnect(account.id)}
                        title={`Disconnect ${account.title}`}
                        className="p-2 rounded-lg border border-zinc-800 text-zinc-400 hover:text-red-400 hover:border-red-500/40 transition"
                      >
                        <Unplug className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <p className="text-xs text-zinc-500">{account.subtitle}</p>
                      <a
                        href={`/api/auth/connect/${account.id}?returnTo=/app`}
                        className="block w-full text-center py-2 rounded-xl bg-zinc-100 text-zinc-950 text-xs font-semibold hover:bg-white transition"
                      >
                        Connect {account.id === "youtube" ? "Google / YouTube" : "Spotify"}
                      </a>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Universal File Formats Card */}
            <div className="p-4 rounded-2xl border border-zinc-800 bg-zinc-900/50 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-sky-400">
                  CSV &amp; M3U Files
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 shrink-0">
                  <CheckCircle2 className="w-3 h-3" /> Ready
                </span>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-zinc-300">
                  No sign-in required
                </p>
                <p className="text-[11px] text-zinc-500">
                  Import `.csv` or `.m3u` / `.m3u8` files, or export any playlist as a backup.
                </p>
              </div>
            </div>
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* 2. New Transfer Form */}
          <section className="lg:col-span-7 p-6 rounded-2xl border border-zinc-800 bg-zinc-900/40">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-xl font-semibold text-white">
                  New Playlist Transfer
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  You can close this tab and come back to this URL anytime.
                </p>
              </div>
            </div>

            {/* Direction Selector Bar */}
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 p-3 rounded-xl bg-zinc-950 border border-zinc-800 mb-6">
              <div>
                <label
                  htmlFor="source-provider"
                  className="block text-[10px] uppercase tracking-wider text-zinc-500 mb-1"
                >
                  From
                </label>
                <select
                  id="source-provider"
                  value={sourceProvider}
                  onChange={(e) =>
                    handleSelectSource(e.target.value as ActiveProvider)
                  }
                  className={`w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-2 text-sm font-semibold focus:outline-none focus:border-brand-gold ${sourceMeta.accent}`}
                >
                  {ALL_PROVIDERS.map((p) => (
                    <option key={p} value={p} className="bg-zinc-950 text-white">
                      {PROVIDER_META[p].name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleSwapDirection}
                className="mt-4 p-2.5 rounded-xl bg-zinc-900 border border-zinc-700 hover:border-brand-gold text-zinc-200 transition"
                title="Swap direction"
              >
                <ArrowLeftRight className="w-4 h-4" />
              </button>

              <div>
                <label
                  htmlFor="target-provider"
                  className="block text-[10px] uppercase tracking-wider text-zinc-500 mb-1"
                >
                  To
                </label>
                <select
                  id="target-provider"
                  value={targetProvider}
                  onChange={(e) =>
                    handleSelectTarget(e.target.value as ActiveProvider)
                  }
                  className={`w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-2 text-sm font-semibold focus:outline-none focus:border-brand-gold ${targetMeta.accent}`}
                >
                  {ALL_PROVIDERS.map((p) => (
                    <option key={p} value={p} className="bg-zinc-950 text-white">
                      {PROVIDER_META[p].name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <form onSubmit={handleStartTransfer} className="space-y-5">
              {sourceMeta.isFile ? (
                /* CSV / M3U File Input */
                <div className="space-y-3">
                  <div className="flex gap-2 p-1 rounded-xl bg-zinc-950 border border-zinc-800 w-fit">
                    <button
                      type="button"
                      onClick={() => setFileInputMode("upload")}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                        fileInputMode === "upload"
                          ? "bg-zinc-800 text-white"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload {sourceMeta.shortName} File
                    </button>
                    <button
                      type="button"
                      onClick={() => setFileInputMode("paste")}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                        fileInputMode === "paste"
                          ? "bg-zinc-800 text-white"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Paste Text
                    </button>
                  </div>

                  {fileInputMode === "upload" ? (
                    <div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept={
                          sourceProvider === "csv"
                            ? ".csv,.tsv,.txt,text/csv,text/plain"
                            : ".m3u,.m3u8,.txt,audio/x-mpegurl,application/x-mpegurl"
                        }
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleReadFile(file);
                        }}
                        className="hidden"
                      />
                      <div
                        onClick={() => fileInputRef.current?.click()}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDraggingFile(true);
                        }}
                        onDragLeave={() => setIsDraggingFile(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setIsDraggingFile(false);
                          const file = e.dataTransfer.files?.[0];
                          if (file) void handleReadFile(file);
                        }}
                        className={`cursor-pointer rounded-2xl border-2 border-dashed p-6 text-center transition ${
                          isDraggingFile
                            ? "border-brand-gold bg-brand-gold/10"
                            : "border-zinc-800 bg-zinc-950 hover:border-zinc-700"
                        }`}
                      >
                        {sourceProvider === "csv" ? (
                          <FileSpreadsheet className="w-7 h-7 text-sky-400 mx-auto mb-2" />
                        ) : (
                          <FileText className="w-7 h-7 text-violet-400 mx-auto mb-2" />
                        )}
                        <p className="text-sm font-medium text-white">
                          {fileName
                            ? `Loaded: ${fileName}`
                            : `Drop a ${sourceProvider === "csv" ? ".csv" : ".m3u / .m3u8"} file here, or click to browse`}
                        </p>
                        <p className="text-xs text-zinc-500 mt-1">
                          {sourceProvider === "csv"
                            ? "Works with Exportify, Soundiiz, TuneMyMusic, or any Title/Artist CSV spreadsheet (up to 1,000 tracks)."
                            : "Works with VLC, Rekordbox, Serato, Plex, Jellyfin, and local player .m3u / .m3u8 playlists (up to 1,000 tracks)."}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                        Paste {sourceMeta.name} Contents
                      </label>
                      <textarea
                        rows={6}
                        value={fileContent}
                        onChange={(e) => setFileContent(e.target.value)}
                        placeholder={sourceMeta.placeholder}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-mono text-white placeholder:text-zinc-600 focus:outline-none focus:border-brand-gold"
                      />
                    </div>
                  )}

                  {parsedFilePreview && (
                    <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/80 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-emerald-300">
                          {parsedFilePreview.tracks.length} tracks detected
                          {parsedFilePreview.truncated
                            ? " (capped at 1,000)"
                            : ""}
                        </span>
                        <span className="text-zinc-500 truncate max-w-[55%]">
                          {parsedFilePreview.name}
                        </span>
                      </div>
                      {parsedFilePreview.tracks.length > 0 && (
                        <ul className="space-y-1 text-[11px] text-zinc-400">
                          {parsedFilePreview.tracks.slice(0, 3).map((t) => (
                            <li key={t.sourceId} className="truncate">
                              • <span className="text-zinc-200">{t.title}</span>
                              {t.artists.length > 0
                                ? ` — ${t.artists.join(", ")}`
                                : ""}
                              {t.isrc ? ` · ISRC ${t.isrc}` : ""}
                            </li>
                          ))}
                          {parsedFilePreview.tracks.length > 3 && (
                            <li className="text-zinc-500">
                              + {parsedFilePreview.tracks.length - 3} more tracks
                            </li>
                          )}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                /* Streaming Source (URL / Library Picker) */
                <>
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
                        {sourceMeta.name} Playlist Link or ID
                      </label>
                      <input
                        type="text"
                        value={playlistUrl}
                        onChange={(e) => setPlaylistUrl(e.target.value)}
                        placeholder={sourceMeta.placeholder}
                        className="w-full px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-brand-gold"
                      />
                      {(sourceProvider === "youtube" ||
                        sourceProvider === "youtube_music") &&
                        !isSourceConnected && (
                          <p className="mt-1.5 text-[11px] text-zinc-500">
                            Public {sourceMeta.name} playlists work without
                            connecting Google. Connect YouTube for
                            private/unlisted playlists.
                          </p>
                        )}
                    </div>
                  ) : (
                    <div>
                      {!isSourceConnected ? (
                        <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-950 text-center space-y-2">
                          <p className="text-xs text-zinc-400">
                            Connect {sourceMeta.name} to browse your playlists.
                          </p>
                          <a
                            href={`/api/auth/connect/${sourceMeta.authProvider}?returnTo=/app`}
                            className="inline-block px-4 py-2 rounded-lg bg-zinc-100 text-zinc-950 text-xs font-semibold"
                          >
                            Connect {sourceMeta.name}
                          </a>
                        </div>
                      ) : loadingPlaylists ? (
                        <div className="p-6 flex items-center justify-center gap-2 text-xs text-zinc-400">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Loading your {sourceMeta.name} playlists...
                        </div>
                      ) : userPlaylists.length === 0 ? (
                        <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-950 text-xs text-zinc-400 text-center">
                          No playlists found in your {sourceMeta.name} account.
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
                </>
              )}

              {/* Destination options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    {targetMeta.isFile
                      ? "Export Filename (optional)"
                      : "New Playlist Name (optional)"}
                  </label>
                  <input
                    type="text"
                    value={targetName}
                    onChange={(e) => setTargetName(e.target.value)}
                    placeholder="Defaults to source playlist name"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-brand-gold"
                  />
                </div>

                {!targetMeta.isFile ? (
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
                        <span className="text-zinc-500">
                          (skip review step)
                        </span>
                      </span>
                    </label>
                  </div>
                ) : (
                  <div className="flex items-end pb-2 text-xs text-zinc-400">
                    Exports track titles, artists, albums, durations, and ISRCs
                    (when available) directly to{" "}
                    {targetProvider === "csv" ? ".csv" : ".m3u8"}.
                  </div>
                )}
              </div>

              {!isTargetConnected && !loadingSession && targetMeta.authProvider && (
                <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200 flex items-center justify-between gap-3">
                  <span>
                    Connect {targetMeta.name} first so Youify can create the
                    destination playlist.
                  </span>
                  <a
                    href={`/api/auth/connect/${targetMeta.authProvider}?returnTo=/app`}
                    className="shrink-0 px-3 py-1.5 rounded-lg bg-brand-gold text-zinc-950 font-semibold"
                  >
                    Connect
                  </a>
                </div>
              )}

              <button
                type="submit"
                disabled={!canSubmit}
                className="w-full py-3.5 rounded-xl bg-brand-gold text-zinc-950 font-semibold text-sm flex items-center justify-center gap-2 hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {targetMeta.isFile
                      ? "Preparing export..."
                      : "Starting transfer..."}
                  </>
                ) : targetMeta.isFile ? (
                  <>
                    <Download className="w-4 h-4" />
                    Export to {targetMeta.shortName}
                    <ArrowRight className="w-4 h-4" />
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
                  Start a transfer or file export on the left. You can close
                  this tab and come back to this URL anytime.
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
                          <p className="text-[11px] text-zinc-500 mt-0.5">
                            {providerLabel(job.sourceProvider)} →{" "}
                            {providerLabel(job.targetProvider)} •{" "}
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
