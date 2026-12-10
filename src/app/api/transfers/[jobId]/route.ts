import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, transferItems, transferJobs } from "@/db";
import { getSessionUserId } from "@/lib/session";

const updateJobSchema = z.object({
  targetPlaylistName: z.string().min(1).max(150).optional(),
  targetPlaylistDescription: z.string().max(500).nullable().optional(),
  targetPlaylistPublic: z.boolean().optional(),
});

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { jobId } = await context.params;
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

  return NextResponse.json({ job, items });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { jobId } = await context.params;
  const parsed = updateJobSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });
  }

  const [updated] = await db
    .update(transferJobs)
    .set({
      ...parsed.data,
      updatedAt: new Date(),
    })
    .where(and(eq(transferJobs.id, jobId), eq(transferJobs.userId, userId)))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Transfer not found" }, { status: 404 });
  }

  return NextResponse.json({ job: updated });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { jobId } = await context.params;
  await db
    .delete(transferJobs)
    .where(and(eq(transferJobs.id, jobId), eq(transferJobs.userId, userId)));

  return NextResponse.json({ ok: true });
}
