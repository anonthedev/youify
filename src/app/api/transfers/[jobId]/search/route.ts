import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, transferJobs } from "@/db";
import { getSessionUserId } from "@/lib/session";
import { getValidAccessToken } from "@/lib/oauth/vault";
import { getProviderAdapter, isFileProvider } from "@/lib/providers";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { jobId } = await context.params;
  const query = req.nextUrl.searchParams.get("q")?.trim();
  if (!query || query.length < 2) {
    return NextResponse.json({ candidates: [] });
  }

  const job = await db.query.transferJobs.findFirst({
    where: and(eq(transferJobs.id, jobId), eq(transferJobs.userId, userId)),
  });
  if (!job) {
    return NextResponse.json({ error: "Transfer not found" }, { status: 404 });
  }

  if (isFileProvider(job.targetProvider)) {
    return NextResponse.json({ candidates: [] });
  }

  try {
    const auth = await getValidAccessToken(userId, job.targetProvider);
    const adapter = getProviderAdapter(job.targetProvider);
    const candidates = await adapter.searchTracks(auth, query, 8);
    return NextResponse.json({ candidates });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Manual search failed";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
