import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { db, transferItems, transferJobs } from "@/db";
import { getSessionUserId } from "@/lib/session";
import { isFileProvider } from "@/lib/providers";
import {
  sanitizeDownloadFilename,
  serializePlaylistToCsv,
  serializePlaylistToM3u,
  type ExportableTrack,
} from "@/lib/formats/playlist-files";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { jobId } = await context.params;
  const formatParam = req.nextUrl.searchParams.get("format")?.toLowerCase();
  const format: "csv" | "m3u" = formatParam === "m3u" || formatParam === "m3u8" ? "m3u" : "csv";
  const scopeParam = req.nextUrl.searchParams.get("scope")?.toLowerCase();

  const job = await db.query.transferJobs.findFirst({
    where: and(eq(transferJobs.id, jobId), eq(transferJobs.userId, userId)),
  });

  if (!job) {
    return NextResponse.json({ error: "Transfer not found" }, { status: 404 });
  }

  const items = await db.query.transferItems.findMany({
    where: eq(transferItems.jobId, jobId),
    orderBy: [asc(transferItems.position)],
  });

  // For file-export jobs (target is csv/m3u) or explicit scope=source, export source tracks.
  // For streaming-to-streaming jobs, default to exporting the selected matched target tracks.
  const useSourceTracks =
    isFileProvider(job.targetProvider) || scopeParam === "source";

  const exportTracks: ExportableTrack[] = [];
  for (const item of items) {
    if (!useSourceTracks) {
      if (!item.included || !item.selectedTargetId || !item.selectedTargetTitle) {
        continue;
      }
      exportTracks.push({
        position: exportTracks.length + 1,
        title: item.selectedTargetTitle,
        artists: item.selectedTargetArtists ?? [],
        album: item.selectedTargetAlbum,
        durationMs: item.sourceDurationMs,
        isrc: item.sourceIsrc,
        url: item.selectedTargetUrl,
      });
    } else {
      if (item.matchStatus === "skipped" || !item.included) {
        continue;
      }
      const sourceUrl =
        job.sourceProvider === "spotify"
          ? `https://open.spotify.com/track/${item.sourceTrackId}`
          : job.sourceProvider === "youtube_music"
            ? `https://music.youtube.com/watch?v=${item.sourceTrackId}`
            : job.sourceProvider === "youtube"
              ? `https://www.youtube.com/watch?v=${item.sourceTrackId}`
              : null;

      exportTracks.push({
        position: exportTracks.length + 1,
        title: item.sourceTitle,
        artists: item.sourceArtists ?? [],
        album: item.sourceAlbum,
        durationMs: item.sourceDurationMs,
        isrc: item.sourceIsrc,
        url: sourceUrl,
      });
    }
  }

  const playlistTitle =
    job.targetPlaylistName?.trim() || job.sourcePlaylistName || "Youify Playlist";

  const makeDisposition = (ext: "csv" | "m3u8") => {
    const utf8Name = sanitizeDownloadFilename(playlistTitle, ext);
    const asciiFallback =
      utf8Name.replace(/[^\x20-\x7E]/g, "").replace(/"/g, "").trim() ||
      `youify-playlist.${ext}`;
    return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(
      utf8Name
    )}`;
  };

  if (format === "m3u") {
    const body = serializePlaylistToM3u(playlistTitle, exportTracks);
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": "audio/x-mpegurl; charset=utf-8",
        "Content-Disposition": makeDisposition("m3u8"),
        "Cache-Control": "no-store",
      },
    });
  }

  const body = serializePlaylistToCsv(exportTracks);
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": makeDisposition("csv"),
      "Cache-Control": "no-store",
    },
  });
}
