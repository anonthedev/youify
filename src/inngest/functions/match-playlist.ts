import { asc, eq, sql } from "drizzle-orm";
import { NonRetriableError, RetryAfterError } from "inngest";
import { db, transferItems, transferJobs, type ProviderId } from "@/db";
import { inngest } from "@/inngest/client";
import { getValidAccessToken } from "@/lib/oauth/vault";
import {
  getProviderAdapter,
  isFileProvider,
  isYouTubeFamilyProvider,
  QuotaExceededError,
  RateLimitError,
  type CanonicalTrack,
  type ProviderAuthContext,
} from "@/lib/providers";
import { matchTracksBatch } from "@/lib/matching/engine";

const MATCH_BATCH_SIZE = 15;

async function resolveProviderAuth(
  userId: string,
  provider: ProviderId,
  allowPublicApiKeyFallback: boolean
): Promise<ProviderAuthContext> {
  try {
    return await getValidAccessToken(userId, provider);
  } catch (err) {
    if (allowPublicApiKeyFallback && isYouTubeFamilyProvider(provider)) {
      return {};
    }
    throw err;
  }
}

export const matchPlaylistFn = inngest.createFunction(
  {
    id: "transfer-match-playlist",
    retries: 4,
    concurrency: [{ limit: 5 }],
    onFailure: async ({ event, error }) => {
      const jobId = event.data.event.data.jobId;
      await db
        .update(transferJobs)
        .set({
          status: "failed",
          errorMessage: error.message.slice(0, 500),
          updatedAt: new Date(),
        })
        .where(eq(transferJobs.id, jobId));
    },
  },
  { event: "transfer/match.requested" },
  async ({ event, step }) => {
    const { jobId, userId } = event.data;

    // Step 1: Fetch source playlist & seed transfer_items
    const fetchResult = await step.run("fetch-source-playlist", async () => {
      const job = await db.query.transferJobs.findFirst({
        where: eq(transferJobs.id, jobId),
      });
      if (!job || job.userId !== userId) {
        throw new NonRetriableError("Transfer job not found.");
      }

      // Uploaded CSV/M3U files already have their tracks seeded in transfer_items
      if (isFileProvider(job.sourceProvider)) {
        const existingItems = await db.query.transferItems.findMany({
          where: eq(transferItems.jobId, jobId),
          columns: { id: true },
        });
        const total = existingItems.length;

        await db
          .update(transferJobs)
          .set({
            totalTracks: total,
            processedTracks: 0,
            matchedTracks: 0,
            needsReviewTracks: 0,
            unmatchedTracks: 0,
            status: total > 0 ? "matching" : "ready_for_review",
            errorMessage: null,
            updatedAt: new Date(),
          })
          .where(eq(transferJobs.id, jobId));

        return {
          totalTracks: total,
          sourceProvider: job.sourceProvider,
          targetProvider: job.targetProvider,
          autoTransfer: job.autoTransfer,
          exportOnly: false,
        };
      }

      await db
        .update(transferJobs)
        .set({ status: "fetching", errorMessage: null, updatedAt: new Date() })
        .where(eq(transferJobs.id, jobId));

      const sourceAdapter = getProviderAdapter(job.sourceProvider);
      const sourceAuth = await resolveProviderAuth(
        userId,
        job.sourceProvider,
        true
      );

      let playlistData;
      try {
        playlistData = await sourceAdapter.getPlaylist(
          sourceAuth,
          job.sourcePlaylistId
        );
      } catch (err) {
        if (err instanceof RateLimitError) {
          throw new RetryAfterError(err.message, `${err.retryAfterSec}s`);
        }
        if (err instanceof QuotaExceededError) {
          throw new NonRetriableError(err.message);
        }
        throw err;
      }

      const targetIsFile = isFileProvider(job.targetProvider);

      // Clear any previous items if this step retried partway
      await db.delete(transferItems).where(eq(transferItems.jobId, jobId));

      let availableCount = 0;
      if (playlistData.tracks.length > 0) {
        const rows = playlistData.tracks.map((track, idx) => {
          if (!track.unavailable) availableCount++;
          return {
            jobId,
            position: idx,
            sourceTrackId: track.sourceId,
            sourceTitle: track.title,
            sourceArtists: track.artists,
            sourceAlbum: track.album ?? null,
            sourceDurationMs: track.durationMs ?? null,
            sourceIsrc: track.isrc ?? null,
            sourceThumbnailUrl: track.thumbnailUrl ?? null,
            sourceMeta: {
              channelTitle: track.rawMetadata?.channelTitle,
              descriptionSnippet: track.rawMetadata?.description,
            },
            matchStatus: track.unavailable
              ? ("skipped" as const)
              : targetIsFile
                ? ("matched" as const)
                : ("pending" as const),
            writeStatus: track.unavailable
              ? ("skipped" as const)
              : targetIsFile
                ? ("written" as const)
                : ("pending" as const),
            included: !track.unavailable,
          };
        });

        // Insert in chunks of 200 for Postgres parameter efficiency
        for (let i = 0; i < rows.length; i += 200) {
          await db.insert(transferItems).values(rows.slice(i, i + 200));
        }
      }

      const nextTargetName =
        job.targetPlaylistName.trim().length > 0
          ? job.targetPlaylistName
          : targetIsFile
            ? playlistData.playlist.name
            : `${playlistData.playlist.name} (Youify)`;

      if (targetIsFile) {
        await db
          .update(transferJobs)
          .set({
            sourcePlaylistName: playlistData.playlist.name,
            sourcePlaylistUrl: playlistData.playlist.url ?? job.sourcePlaylistUrl,
            targetPlaylistName: nextTargetName,
            targetPlaylistUrl: `/api/transfers/${jobId}/export?format=${job.targetProvider}`,
            totalTracks: playlistData.tracks.length,
            processedTracks: playlistData.tracks.length,
            matchedTracks: availableCount,
            needsReviewTracks: 0,
            unmatchedTracks: playlistData.tracks.length - availableCount,
            writtenTracks: availableCount,
            status: "completed",
            updatedAt: new Date(),
          })
          .where(eq(transferJobs.id, jobId));

        return {
          totalTracks: playlistData.tracks.length,
          sourceProvider: job.sourceProvider,
          targetProvider: job.targetProvider,
          autoTransfer: false,
          exportOnly: true,
        };
      }

      await db
        .update(transferJobs)
        .set({
          sourcePlaylistName: playlistData.playlist.name,
          sourcePlaylistUrl: playlistData.playlist.url ?? job.sourcePlaylistUrl,
          targetPlaylistName: nextTargetName,
          totalTracks: playlistData.tracks.length,
          processedTracks: 0,
          matchedTracks: 0,
          needsReviewTracks: 0,
          unmatchedTracks: 0,
          status: playlistData.tracks.length > 0 ? "matching" : "ready_for_review",
          updatedAt: new Date(),
        })
        .where(eq(transferJobs.id, jobId));

      return {
        totalTracks: playlistData.tracks.length,
        sourceProvider: job.sourceProvider,
        targetProvider: job.targetProvider,
        autoTransfer: job.autoTransfer,
        exportOnly: false,
      };
    });

    if (fetchResult.totalTracks === 0 || fetchResult.exportOnly) {
      return { jobId, totalTracks: fetchResult.totalTracks };
    }

    // Step 2: Match tracks in checkpointed batches (each step survives tab close & retries 429 cleanly)
    const batchCount = Math.ceil(fetchResult.totalTracks / MATCH_BATCH_SIZE);

    for (let batchIdx = 0; batchIdx < batchCount; batchIdx++) {
      const offset = batchIdx * MATCH_BATCH_SIZE;

      await step.run(`match-batch-${batchIdx + 1}`, async () => {
        const items = await db.query.transferItems.findMany({
          where: eq(transferItems.jobId, jobId),
          orderBy: [asc(transferItems.position)],
          limit: MATCH_BATCH_SIZE,
          offset,
        });

        if (items.length === 0) return;

        const targetAuth = await resolveProviderAuth(
          userId,
          fetchResult.targetProvider,
          false
        );

        const canonicalTracks: CanonicalTrack[] = items.map((item) => ({
          sourceProvider: fetchResult.sourceProvider,
          sourceId: item.sourceTrackId,
          title: item.sourceTitle,
          artists: item.sourceArtists ?? [],
          album: item.sourceAlbum ?? undefined,
          durationMs: item.sourceDurationMs ?? undefined,
          isrc: item.sourceIsrc ?? undefined,
          thumbnailUrl: item.sourceThumbnailUrl ?? undefined,
          unavailable: item.matchStatus === "skipped",
          rawMetadata: {
            channelTitle: item.sourceMeta?.channelTitle,
            description: item.sourceMeta?.descriptionSnippet,
            isTopicChannel: item.sourceMeta?.channelTitle?.endsWith(" - Topic"),
          },
        }));

        let outcomes;
        try {
          outcomes = await matchTracksBatch({
            tracks: canonicalTracks,
            targetProvider: fetchResult.targetProvider,
            targetAuth,
          });
        } catch (err) {
          if (err instanceof RateLimitError) {
            throw new RetryAfterError(err.message, `${err.retryAfterSec}s`);
          }
          if (err instanceof QuotaExceededError) {
            throw new NonRetriableError(err.message);
          }
          throw err;
        }

        let matchedDelta = 0;
        let reviewDelta = 0;
        let unmatchedDelta = 0;

        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          const outcome = outcomes[i];
          if (!outcome) continue;

          if (outcome.matchStatus === "matched") matchedDelta++;
          else if (outcome.matchStatus === "needs_review") reviewDelta++;
          else unmatchedDelta++;

          const best = outcome.bestCandidate;

          await db
            .update(transferItems)
            .set({
              sourceMeta: {
                ...(item.sourceMeta ?? {}),
                normalized: outcome.normalized,
              },
              matchStatus: outcome.matchStatus,
              matchScore: best?.score ?? outcome.candidates[0]?.score ?? 0,
              matchReason:
                best?.reason ??
                outcome.normalized.nonSongReason ??
                "No confident match found",
              selectedTargetId: best?.id ?? null,
              selectedTargetUri: best?.uri ?? null,
              selectedTargetTitle: best?.title ?? null,
              selectedTargetArtists: best?.artists ?? null,
              selectedTargetAlbum: best?.album ?? null,
              selectedTargetThumbnailUrl: best?.thumbnailUrl ?? null,
              selectedTargetUrl: best?.url ?? null,
              candidates: outcome.candidates,
              included:
                outcome.matchStatus === "matched" ||
                outcome.matchStatus === "needs_review",
              updatedAt: new Date(),
            })
            .where(eq(transferItems.id, item.id));
        }

        await db
          .update(transferJobs)
          .set({
            processedTracks: sql`LEAST(${transferJobs.totalTracks}, ${offset + items.length})`,
            matchedTracks: sql`${transferJobs.matchedTracks} + ${matchedDelta}`,
            needsReviewTracks: sql`${transferJobs.needsReviewTracks} + ${reviewDelta}`,
            unmatchedTracks: sql`${transferJobs.unmatchedTracks} + ${unmatchedDelta}`,
            updatedAt: new Date(),
          })
          .where(eq(transferJobs.id, jobId));
      });
    }

    // Step 3: Finalize matching (or auto-dispatch write job for fire-and-forget mode)
    const shouldAutoWrite = await step.run("finalize-matching", async () => {
      const job = await db.query.transferJobs.findFirst({
        where: eq(transferJobs.id, jobId),
      });
      if (!job) return false;

      const hasWritableMatches = job.matchedTracks > 0 || job.needsReviewTracks > 0;
      const autoWrite = job.autoTransfer && hasWritableMatches;

      await db
        .update(transferJobs)
        .set({
          processedTracks: job.totalTracks,
          status: autoWrite ? "writing" : "ready_for_review",
          updatedAt: new Date(),
        })
        .where(eq(transferJobs.id, jobId));

      return autoWrite;
    });

    if (shouldAutoWrite) {
      await step.sendEvent("trigger-auto-write", {
        name: "transfer/write.requested",
        data: { jobId, userId },
      });
    }

    return { jobId, totalTracks: fetchResult.totalTracks, autoWrite: shouldAutoWrite };
  }
);
