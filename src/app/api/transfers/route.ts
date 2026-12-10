import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, transferJobs } from "@/db";
import { getSessionUserId } from "@/lib/session";
import { listConnectedProviders } from "@/lib/oauth/vault";
import { getProviderAdapter } from "@/lib/providers";
import { createSortableId } from "@/lib/ids";
import { inngest } from "@/inngest/client";
import { getServerEnv } from "@/lib/env";

const createTransferSchema = z.object({
  sourceProvider: z.enum(["spotify", "youtube"]),
  targetProvider: z.enum(["spotify", "youtube"]),
  playlistUrlOrId: z.string().min(3),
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
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json(
      { error: "Connect Spotify or YouTube first to start a transfer." },
      { status: 401 }
    );
  }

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

  const sourceAdapter = getProviderAdapter(data.sourceProvider);
  const playlistId = sourceAdapter.parsePlaylistUrl(data.playlistUrlOrId);
  if (!playlistId) {
    return NextResponse.json(
      {
        error: `Could not parse a valid ${sourceAdapter.displayName} playlist URL or ID.`,
      },
      { status: 400 }
    );
  }

  const connections = await listConnectedProviders(userId);
  const connectedSet = new Set(connections.map((c) => c.provider));

  if (!connectedSet.has(data.targetProvider)) {
    return NextResponse.json(
      {
        error: `Please connect your ${data.targetProvider} account before transferring into it.`,
      },
      { status: 400 }
    );
  }

  const env = getServerEnv();
  const canReadPublicYoutubeWithoutAuth =
    data.sourceProvider === "youtube" && Boolean(env.YOUTUBE_API_KEY);

  if (
    !connectedSet.has(data.sourceProvider) &&
    !canReadPublicYoutubeWithoutAuth
  ) {
    return NextResponse.json(
      {
        error: `Please connect your ${data.sourceProvider} account to read this playlist.`,
      },
      { status: 400 }
    );
  }

  const jobId = createSortableId("trf");

  await db.insert(transferJobs).values({
    id: jobId,
    userId,
    sourceProvider: data.sourceProvider,
    targetProvider: data.targetProvider,
    sourcePlaylistId: playlistId,
    sourcePlaylistName: data.sourcePlaylistName?.trim() || "Loading playlist...",
    sourcePlaylistUrl: data.playlistUrlOrId.startsWith("http")
      ? data.playlistUrlOrId
      : null,
    targetPlaylistName: data.targetPlaylistName?.trim() || "",
    targetPlaylistDescription: data.targetPlaylistDescription?.trim() || null,
    targetPlaylistPublic: data.targetPlaylistPublic,
    autoTransfer: data.autoTransfer,
    status: "queued",
  });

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
