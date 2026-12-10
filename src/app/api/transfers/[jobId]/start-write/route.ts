import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, transferItems, transferJobs } from "@/db";
import { getSessionUserId } from "@/lib/session";
import { inngest } from "@/inngest/client";

export async function POST(
  req: NextRequest,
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

  const body = (await req.json().catch(() => ({}))) as {
    retryFailed?: boolean;
  };

  if (body.retryFailed) {
    await db
      .update(transferItems)
      .set({ writeStatus: "pending", writeError: null, updatedAt: new Date() })
      .where(
        and(
          eq(transferItems.jobId, jobId),
          eq(transferItems.writeStatus, "failed")
        )
      );
    await db
      .update(transferJobs)
      .set({ failedTracks: 0, status: "writing", updatedAt: new Date() })
      .where(eq(transferJobs.id, jobId));
  } else {
    await db
      .update(transferJobs)
      .set({ status: "writing", errorMessage: null, updatedAt: new Date() })
      .where(eq(transferJobs.id, jobId));
  }

  await inngest.send({
    name: "transfer/write.requested",
    data: { jobId, userId },
  });

  return NextResponse.json({ ok: true, jobId });
}
