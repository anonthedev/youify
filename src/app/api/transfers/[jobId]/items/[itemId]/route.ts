import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  trackMatchCache,
  transferItems,
  transferJobs,
  type CachedTargetMatch,
  type ProviderId,
} from "@/db";
import { getSessionUserId } from "@/lib/session";

const candidateSchema = z.object({
  id: z.string().min(1),
  uri: z.string().optional(),
  title: z.string().min(1),
  artists: z.array(z.string()),
  album: z.string().optional(),
  durationMs: z.number().optional(),
  thumbnailUrl: z.string().optional(),
  url: z.string().optional(),
});

const patchItemSchema = z.object({
  included: z.boolean().optional(),
  selectedCandidate: candidateSchema.optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ jobId: string; itemId: string }> }
) {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { jobId, itemId } = await context.params;
  const numericItemId = Number(itemId);
  if (!Number.isInteger(numericItemId) || numericItemId <= 0) {
    return NextResponse.json({ error: "Invalid item ID" }, { status: 400 });
  }

  const job = await db.query.transferJobs.findFirst({
    where: and(eq(transferJobs.id, jobId), eq(transferJobs.userId, userId)),
  });
  if (!job) {
    return NextResponse.json({ error: "Transfer not found" }, { status: 404 });
  }

  const parsed = patchItemSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid item update" }, { status: 400 });
  }

  const existing = await db.query.transferItems.findFirst({
    where: and(
      eq(transferItems.id, numericItemId),
      eq(transferItems.jobId, jobId)
    ),
  });
  if (!existing) {
    return NextResponse.json({ error: "Item not found" }, { status: 404 });
  }

  const updateFields: Partial<typeof transferItems.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (typeof parsed.data.included === "boolean") {
    updateFields.included = parsed.data.included;
  }

  if (parsed.data.selectedCandidate) {
    const c = parsed.data.selectedCandidate;
    updateFields.selectedTargetId = c.id;
    updateFields.selectedTargetUri = c.uri ?? null;
    updateFields.selectedTargetTitle = c.title;
    updateFields.selectedTargetArtists = c.artists;
    updateFields.selectedTargetAlbum = c.album ?? null;
    updateFields.selectedTargetThumbnailUrl = c.thumbnailUrl ?? null;
    updateFields.selectedTargetUrl = c.url ?? null;
    updateFields.matchStatus = "matched";
    updateFields.matchScore = 100;
    updateFields.matchReason = "manually selected";
    updateFields.included = parsed.data.included ?? true;
    updateFields.writeStatus = "pending";
    updateFields.writeError = null;

    // Also teach the shared match cache from the user's confirmed manual pick!
    const existingCache = await db.query.trackMatchCache.findFirst({
      where: and(
        eq(trackMatchCache.sourceProvider, job.sourceProvider),
        eq(trackMatchCache.sourceTrackId, existing.sourceTrackId)
      ),
    });

    if (existingCache) {
      const nextMatches: Partial<Record<ProviderId, CachedTargetMatch>> = {
        ...(existingCache.targetMatches ?? {}),
        [job.targetProvider]: {
          targetTrackId: c.id,
          targetUri: c.uri,
          title: c.title,
          artists: c.artists,
          album: c.album,
          durationMs: c.durationMs,
          thumbnailUrl: c.thumbnailUrl,
          url: c.url,
          score: 95,
          reason: "user verified",
          cachedAt: new Date().toISOString(),
        },
      };

      await db
        .update(trackMatchCache)
        .set({ targetMatches: nextMatches, updatedAt: new Date() })
        .where(eq(trackMatchCache.id, existingCache.id));
    }
  }

  const [updated] = await db
    .update(transferItems)
    .set(updateFields)
    .where(eq(transferItems.id, numericItemId))
    .returning();

  return NextResponse.json({ item: updated });
}
