import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db.execute(sql`select 1`);
    return NextResponse.json({
      ok: true,
      db: "connected",
      providers: {
        spotify: Boolean(
          process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET
        ),
        youtube: Boolean(
          process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
        ),
        youtubeApiKey: Boolean(process.env.YOUTUBE_API_KEY),
        openrouterLlm: Boolean(process.env.OPENROUTER_API_KEY),
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Database connection failed";
    return NextResponse.json(
      { ok: false, db: "error", error: message },
      { status: 503 }
    );
  }
}
