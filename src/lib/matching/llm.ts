import { z } from "zod";
import type { NormalizedTrackMeta } from "@/db/schema";
import type { CanonicalTrack } from "@/lib/providers/types";
import { getServerEnv } from "@/lib/env";

const llmItemSchema = z.object({
  id: z.string(),
  isSingleSong: z.boolean().default(true),
  nonSongReason: z.string().nullable().optional(),
  title: z.string().min(1),
  singers: z.array(z.string()).default([]),
  composers: z.array(z.string()).default([]),
  filmOrAlbum: z.string().nullable().optional(),
  year: z.number().int().min(1900).max(2035).nullable().optional(),
  searchAliases: z.array(z.string()).default([]),
  version: z
    .enum([
      "original",
      "remix",
      "lofi",
      "unplugged",
      "live",
      "cover",
      "instrumental",
      "reprise",
      "acoustic",
      "sped_up",
    ])
    .default("original"),
});

const llmResponseSchema = z.object({
  items: z.array(llmItemSchema),
});

const SYSTEM_PROMPT = `You are a music metadata extraction specialist for a playlist converter (YouTube / YouTube Music / CSV / M3U -> Spotify / YouTube Music).
You excel at messy YouTube titles and local M3U filenames including classic & modern Bollywood, Qawwali, Ghazal, Sufi, regional Indian, and Western tracks.

Rules:
1. Extract the clean official track "title" as listed on Spotify and YouTube Music. If an M3U entry flipped "Title - Artist" vs "Artist - Title" (check "description" for the raw line), put the real song title in "title" and the real artist in "singers".
2. Put vocalists in "singers" using canonical spelling (e.g., "Mohammed Rafi", "Lata Mangeshkar", "Kishore Kumar", "Asha Bhosle", "Nusrat Fateh Ali Khan", "Attaullah Khan Esakhelvi", "Zain Zohaib", "Arijit Singh").
3. Put music directors/composers in "composers" (e.g., "Madan Mohan", "R.D. Burman", "S.D. Burman", "Laxmikant-Pyarelal", "A.R. Rahman").
4. NEVER put movie actors/actresses (e.g., Sadhana, Manoj Kumar, Rajesh Khanna, Shah Rukh Khan) or fan re-uploader YouTube channels (e.g., "Miss B", "Old Is Gold", "Saregama", "T-Series") into "singers" or "composers".
5. Extract the film or album name into "filmOrAlbum" when known or present.
6. Long Qawwali, Ghazal, Sufi, classical, or live tracks (even 15-45 minutes) ARE single songs ("isSingleSong": true). Only set "isSingleSong": false for multi-song jukeboxes/compilations, full movies, trailers, podcasts, or non-music videos.
7. If the video title/singer is in non-Latin script (Devanagari, Urdu, Arabic, Tamil, Punjabi, etc.), put the clean Romanized/Latin transliteration in "title" and "singers" (since Spotify indexes most Indian/Pakistani songs in Latin script) AND put the original script title in "searchAliases" (along with any common alternate spelling).
8. Strip noise tags like "HD", "4K", "Full Song", "Official Video", "Lyrical", "Audio", "Evergreen Hits".
9. Set "version" accurately ("original" unless explicitly remix, lofi, unplugged, live, cover, instrumental, reprise, acoustic, or sped_up).

Respond ONLY with valid JSON matching:
{
  "items": [
    {
      "id": "string (exact input id)",
      "isSingleSong": true,
      "nonSongReason": null,
      "title": "clean track title",
      "singers": ["Primary Singer"],
      "composers": [],
      "filmOrAlbum": "Movie or Album name or null",
      "year": 1964,
      "searchAliases": ["optional alternate/native-script title"],
      "version": "original"
    }
  ]
}`;

function stripCodeFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

function parseLlmJson(rawText: string): Map<string, NormalizedTrackMeta> {
  const result = new Map<string, NormalizedTrackMeta>();
  const cleaned = stripCodeFences(rawText);
  const parsed = llmResponseSchema.safeParse(JSON.parse(cleaned));
  if (!parsed.success) {
    console.warn(
      "[youify/llm] Schema validation failed, falling back to deterministic parser:",
      parsed.error.issues[0]?.message
    );
    return result;
  }

  for (const item of parsed.data.items) {
    result.set(item.id, {
      isSingleSong: item.isSingleSong,
      nonSongReason: item.nonSongReason ?? null,
      title: item.title.trim(),
      singers: item.singers.map((s) => s.trim()).filter(Boolean),
      composers: item.composers.map((c) => c.trim()).filter(Boolean),
      filmOrAlbum: item.filmOrAlbum?.trim() || null,
      year: item.year ?? null,
      searchAliases: item.searchAliases.map((a) => a.trim()).filter(Boolean),
      version: item.version,
      parserSource: "llm",
    });
  }
  return result;
}

async function callOpenRouter(
  payloadJson: string,
  apiKey: string,
  model: string,
  appUrl: string
): Promise<string | null> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": appUrl,
      "X-Title": "Youify",
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: `Extract clean music metadata for these YouTube videos:\n${payloadJson}`,
        },
      ],
    }),
    signal: AbortSignal.timeout(25_000),
    cache: "no-store",
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.warn(
      `[youify/llm] OpenRouter failed (HTTP ${res.status}), falling back to deterministic engine: ${errText.slice(0, 200)}`
    );
    return null;
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content ?? null;
}

async function callGeminiDirect(
  payloadJson: string,
  apiKey: string,
  model: string
): Promise<string | null> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            {
              text: `${SYSTEM_PROMPT}\n\nExtract clean music metadata for these YouTube videos:\n${payloadJson}`,
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
      },
    }),
    signal: AbortSignal.timeout(25_000),
    cache: "no-store",
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.warn(
      `[youify/llm] Gemini direct failed (HTTP ${res.status}), falling back to deterministic engine: ${errText.slice(0, 200)}`
    );
    return null;
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
}

export function isLlmConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.OPENROUTER_API_KEY || env.GEMINI_API_KEY);
}

/**
 * Primary metadata extractor for YouTube tracks using OpenRouter (google/gemini-2.5-flash-lite).
 * If OpenRouter fails (rate limit, budget exhausted, timeout, invalid response) or is unset,
 * falls back to direct Gemini (if configured) and ultimately returns an empty/partial map so
 * callers seamlessly fall back to the deterministic engine.
 */
export async function normalizeTracksWithLlm(
  tracks: CanonicalTrack[]
): Promise<Map<string, NormalizedTrackMeta>> {
  const result = new Map<string, NormalizedTrackMeta>();
  if (tracks.length === 0) return result;

  const env = getServerEnv();
  if (!env.OPENROUTER_API_KEY && !env.GEMINI_API_KEY) {
    return result;
  }

  const payload = tracks.map((t) => ({
    id: t.sourceId,
    title: t.title,
    ...(t.artists.length > 0 ? { artists: t.artists } : {}),
    channel: t.rawMetadata?.channelTitle ?? "",
    durationSec: t.durationMs ? Math.round(t.durationMs / 1000) : null,
    description: (t.rawMetadata?.description ?? "").slice(0, 450),
  }));

  const payloadJson = JSON.stringify(payload);

  try {
    let rawText: string | null = null;

    if (env.OPENROUTER_API_KEY) {
      rawText = await callOpenRouter(
        payloadJson,
        env.OPENROUTER_API_KEY,
        env.OPENROUTER_MODEL,
        env.APP_URL
      );
    }

    if (!rawText && env.GEMINI_API_KEY) {
      rawText = await callGeminiDirect(
        payloadJson,
        env.GEMINI_API_KEY,
        env.GEMINI_MODEL
      );
    }

    if (!rawText) return result;
    return parseLlmJson(rawText);
  } catch (err) {
    console.warn(
      "[youify/llm] Unexpected LLM error, falling back to deterministic engine:",
      err instanceof Error ? err.message : err
    );
    return result;
  }
}
