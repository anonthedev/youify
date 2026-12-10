import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, transferItems, transferJobs } from "@/db";
import { getOrCreateSessionUser, getSessionUserId } from "@/lib/session";
import { listConnectedProviders } from "@/lib/oauth/vault";
import {
  formatProviderName,
  getProviderAdapter,
  isFileProvider,
  isYouTubeFamilyProvider,
  toAuthProvider,
} from "@/lib/providers";
import {
  MAX_IMPORT_BYTES,
  parsePlaylistFile,
} from "@/lib/formats/playlist-files";
import { createSortableId } from "@/lib/ids";
import { inngest } from "@/inngest/client";
import { getServerEnv } from "@/lib/env";

const providerEnum = z.enum([
  "spotify",
  "youtube",
  "youtube_music",
  "csv",
  "m3u",
]);

const createTransferSchema = z.object({
  sourceProvider: providerEnum,
  targetProvider: providerEnum,
  playlistUrlOrId: z.string().optional(),
  fileContent: z.string().max(MAX_IMPORT_BYTES).optional(),
  fileName: z.string().max(200).optional(),
  sourcePlaylistName: z.string().max(150).optional(),
  targetPlaylistName: z.string().max(150).optional(),
  targetPlaylistDescription: z.string().max(500).optional(),
  targetPlaylistPublic: z.boolean().default(false),
  autoTransfer: z.boolean().default(false),
});

export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json({ jobs: [] });
  }

  const jobs = await db.query.transferJobs.findMany({
    where: eq(transferJobs.userId, userId),
    orderBy: [desc(transferJobs.createdAt)],
    limit: 30,
  });

  return NextResponse.json({ jobs });
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = createTransferSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid transfer payload." },
      { status: 400 }
    );
  }

  const data = parsed.data;
  if (data.sourceProvider === data.targetProvider) {
    return NextResponse.json(
      { error: "Source and destination platforms must be different." },
      { status: 400 }
    );
  }

  const sourceIsFile = isFileProvider(data.sourceProvider);
  const targetIsFile = isFileProvider(data.targetProvider);
  const env = getServerEnv();
  const canReadPublicYoutubeWithoutAuth =
    isYouTubeFamilyProvider(data.sourceProvider) && Boolean(env.YOUTUBE_API_KEY);

  // Allow anonymous session creation for zero-auth flows (e.g., public YouTube -> CSV/M3U or CSV <-> M3U)
  const canRunWithoutExistingSession =
    targetIsFile && (sourceIsFile || canReadPublicYoutubeWithoutAuth);

  const userId = canRunWithoutExistingSession
    ? await getOrCreateSessionUser()
    : await getSessionUserId();

  if (!userId) {
    return NextResponse.json(
      { error: "Connect Spotify or YouTube first to start a transfer." },
      { status: 401 }
    );
  }

  const connections = await listConnectedProviders(userId);
  const connectedSet = new Set(connections.map((c) => c.provider));

  const targetAuthProvider = toAuthProvider(data.targetProvider);
  if (targetAuthProvider && !connectedSet.has(targetAuthProvider)) {
    return NextResponse.json(
      {
        error: `Please connect your ${formatProviderName(data.targetProvider)} account before transferring into it.`,
      },
      { status: 400 }
    );
  }

  const sourceAuthProvider = toAuthProvider(data.sourceProvider);
  if (
    sourceAuthProvider &&
    !connectedSet.has(sourceAuthProvider) &&
    !canReadPublicYoutubeWithoutAuth
  ) {
    return NextResponse.json(
      {
        error: `Please connect your ${formatProviderName(data.sourceProvider)} account to read this playlist.`,
      },
      { status: 400 }
    );
  }

  const jobId = createSortableId("trf");

  if (sourceIsFile) {
    const rawContent = data.fileContent ?? "";
    if (!rawContent.trim()) {
      return NextResponse.json(
        {
          error: `Please upload or paste a ${formatProviderName(data.sourceProvider)} playlist first.`,
        },
        { status: 400 }
      );
    }

    const parsedFile = parsePlaylistFile(
      data.sourceProvider as "csv" | "m3u",
      rawContent,
      data.fileName ?? data.sourcePlaylistName
    );

    if (parsedFile.tracks.length === 0) {
      return NextResponse.json(
        {
          error: `No tracks were found in that ${formatProviderName(data.sourceProvider)} file. Check the format and try again.`,
        },
        { status: 400 }
      );
    }

    const sourceName = data.sourcePlaylistName?.trim() || parsedFile.name;
    const targetName =
      data.targetPlaylistName?.trim() ||
      (targetIsFile ? sourceName : `${sourceName} (Youify)`);

    await db.insert(transferJobs).values({
      id: jobId,
      userId,
      sourceProvider: data.sourceProvider,
      targetProvider: data.targetProvider,
      sourcePlaylistId: `file:${jobId}`,
      sourcePlaylistName: sourceName,
      sourcePlaylistUrl: null,
      targetPlaylistName: targetName,
      targetPlaylistDescription: data.targetPlaylistDescription?.trim() || null,
      targetPlaylistPublic: data.targetPlaylistPublic,
      targetPlaylistUrl: targetIsFile
        ? `/api/transfers/${jobId}/export?format=${data.targetProvider}`
        : null,
      autoTransfer: data.autoTransfer,
      status: targetIsFile ? "completed" : "queued",
      totalTracks: parsedFile.tracks.length,
      processedTracks: targetIsFile ? parsedFile.tracks.length : 0,
      matchedTracks: targetIsFile ? parsedFile.tracks.length : 0,
      writtenTracks: targetIsFile ? parsedFile.tracks.length : 0,
    });

    const rows = parsedFile.tracks.map((track, idx) => ({
      jobId,
      position: idx,
      sourceTrackId: track.sourceId,
      sourceTitle: track.title,
      sourceArtists: track.artists,
      sourceAlbum: track.album ?? null,
      sourceDurationMs: track.durationMs ?? null,
      sourceIsrc: track.isrc ?? null,
      sourceThumbnailUrl: null,
      sourceMeta: track.rawMetadata?.description
        ? { descriptionSnippet: track.rawMetadata.description }
        : {},
      matchStatus: targetIsFile ? ("matched" as const) : ("pending" as const),
      writeStatus: targetIsFile ? ("written" as const) : ("pending" as const),
      included: true,
    }));

    for (let i = 0; i < rows.length; i += 200) {
      await db.insert(transferItems).values(rows.slice(i, i + 200));
    }

    // File-to-file conversion (CSV <-> M3U) completes synchronously with zero external API calls
    if (targetIsFile) {
      return NextResponse.json({ jobId }, { status: 201 });
    }
  } else {
    const playlistInput = data.playlistUrlOrId?.trim() ?? "";
    if (playlistInput.length < 3) {
      return NextResponse.json(
        { error: "Please provide a valid playlist URL or ID." },
        { status: 400 }
      );
    }

    const sourceAdapter = getProviderAdapter(data.sourceProvider);
    const playlistId = sourceAdapter.parsePlaylistUrl(playlistInput);
    if (!playlistId) {
      return NextResponse.json(
        {
          error: `Could not parse a valid ${sourceAdapter.displayName} playlist URL or ID.`,
        },
        { status: 400 }
      );
    }

    await db.insert(transferJobs).values({
      id: jobId,
      userId,
      sourceProvider: data.sourceProvider,
      targetProvider: data.targetProvider,
      sourcePlaylistId: playlistId,
      sourcePlaylistName:
        data.sourcePlaylistName?.trim() || "Loading playlist...",
      sourcePlaylistUrl: playlistInput.startsWith("http")
        ? playlistInput
        : null,
      targetPlaylistName: data.targetPlaylistName?.trim() || "",
      targetPlaylistDescription: data.targetPlaylistDescription?.trim() || null,
      targetPlaylistPublic: data.targetPlaylistPublic,
      autoTransfer: data.autoTransfer,
      status: "queued",
    });
  }

  try {
    await inngest.send({
      name: "transfer/match.requested",
      data: { jobId, userId },
    });
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : "Failed to enqueue background job. Is `pnpm dev:inngest` running?";
    await db
      .update(transferJobs)
      .set({ status: "failed", errorMessage: msg, updatedAt: new Date() })
      .where(eq(transferJobs.id, jobId));
    return NextResponse.json({ error: msg, jobId }, { status: 503 });
  }

  return NextResponse.json({ jobId }, { status: 201 });
}
