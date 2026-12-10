import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { NonRetriableError, RetryAfterError } from "inngest";
import { db, transferItems, transferJobs } from "@/db";
import { inngest } from "@/inngest/client";
import { getValidAccessToken } from "@/lib/oauth/vault";
import {
  getProviderAdapter,
  isFileProvider,
  QuotaExceededError,
  RateLimitError,
} from "@/lib/providers";

export const writePlaylistFn = inngest.createFunction(
  {
    id: "transfer-write-playlist",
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
  { event: "transfer/write.requested" },
  async ({ event, step }) => {
    const { jobId, userId } = event.data;

    // Step 1: Ensure destination playlist exists (idempotent on retries)
    const playlistInfo = await step.run("create-target-playlist", async () => {
      const job = await db.query.transferJobs.findFirst({
        where: eq(transferJobs.id, jobId),
      });
      if (!job || job.userId !== userId) {
        throw new NonRetriableError("Transfer job not found.");
      }

      if (isFileProvider(job.targetProvider)) {
        throw new NonRetriableError(
          "File exports do not require writing to a remote playlist."
        );
      }

      await db
        .update(transferJobs)
        .set({ status: "writing", errorMessage: null, updatedAt: new Date() })
        .where(eq(transferJobs.id, jobId));

      if (job.targetPlaylistId) {
        return {
          targetProvider: job.targetProvider,
          targetPlaylistId: job.targetPlaylistId,
        };
      }

      const targetAdapter = getProviderAdapter(job.targetProvider);
      const targetAuth = await getValidAccessToken(userId, job.targetProvider);

      let created;
      try {
        created = await targetAdapter.createPlaylist(targetAuth, {
          name: job.targetPlaylistName,
          description:
            job.targetPlaylistDescription ??
            `Transferred from ${job.sourcePlaylistName} with Youify`,
          isPublic: job.targetPlaylistPublic,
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

      await db
        .update(transferJobs)
        .set({
          targetPlaylistId: created.id,
          targetPlaylistUrl: created.url,
          updatedAt: new Date(),
        })
        .where(eq(transferJobs.id, jobId));

      return {
        targetProvider: job.targetProvider,
        targetPlaylistId: created.id,
      };
    });

    // Step 2: Load pending included items
    const pendingItems = await step.run("load-writable-items", async () => {
      const items = await db.query.transferItems.findMany({
        where: and(
          eq(transferItems.jobId, jobId),
          eq(transferItems.included, true),
          eq(transferItems.writeStatus, "pending"),
          isNotNull(transferItems.selectedTargetId)
        ),
        orderBy: [asc(transferItems.position)],
        columns: {
          id: true,
          selectedTargetId: true,
          selectedTargetUri: true,
        },
      });

      return items.map((i) => ({
        itemId: i.id,
        targetId: i.selectedTargetId!,
        targetUri: i.selectedTargetUri ?? undefined,
      }));
    });

    // Chunk size tuned per provider (Spotify = 100/req, YouTube = 10 sequential inserts per step)
    const chunkSize = playlistInfo.targetProvider === "spotify" ? 100 : 10;
    const totalChunks = Math.ceil(pendingItems.length / chunkSize);

    for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx++) {
      const chunk = pendingItems.slice(
        chunkIdx * chunkSize,
        (chunkIdx + 1) * chunkSize
      );

      await step.run(`write-chunk-${chunkIdx + 1}`, async () => {
        const targetAdapter = getProviderAdapter(playlistInfo.targetProvider);
        const targetAuth = await getValidAccessToken(
          userId,
          playlistInfo.targetProvider
        );

        let results;
        try {
          results = await targetAdapter.addTracks(
            targetAuth,
            playlistInfo.targetPlaylistId,
            chunk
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

        let writtenDelta = 0;
        let failedDelta = 0;

        for (const r of results) {
          if (r.ok) writtenDelta++;
          else failedDelta++;

          await db
            .update(transferItems)
            .set({
              writeStatus: r.ok ? "written" : "failed",
              writeError: r.error ?? null,
              updatedAt: new Date(),
            })
            .where(eq(transferItems.id, r.itemId));
        }

        await db
          .update(transferJobs)
          .set({
            writtenTracks: sql`${transferJobs.writtenTracks} + ${writtenDelta}`,
            failedTracks: sql`${transferJobs.failedTracks} + ${failedDelta}`,
            updatedAt: new Date(),
          })
          .where(eq(transferJobs.id, jobId));
      });
    }

    // Step 3: Mark job completed
    await step.run("finalize-write", async () => {
      const job = await db.query.transferJobs.findFirst({
        where: eq(transferJobs.id, jobId),
      });
      if (!job) return;

      await db
        .update(transferJobs)
        .set({
          status:
            job.failedTracks > 0 ? "completed_with_errors" : "completed",
          updatedAt: new Date(),
        })
        .where(eq(transferJobs.id, jobId));
    });

    return { jobId, written: pendingItems.length };
  }
);
