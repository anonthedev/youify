import { describe, expect, it, vi, afterEach } from "vitest";
import { parseTrackMetadata } from "@/lib/matching/parser";
import { buildSearchQueries, scoreCandidate } from "@/lib/matching/scorer";
import { combinedStringSimilarity } from "@/lib/matching/text";
import { normalizeTracksWithLlm } from "@/lib/matching/llm";
import { resetServerEnvCache } from "@/lib/env";
import type { CanonicalTrack, CandidateTrack } from "@/lib/providers/types";

describe("Bollywood-aware YouTube metadata parser & reranker", () => {
  it("strips actor names and extracts song, film, singer, and composer from classic Bollywood pipe titles", () => {
    const track: CanonicalTrack = {
      sourceProvider: "youtube",
      sourceId: "yt_lag_ja_gale",
      title:
        "Lag Ja Gale Se Phir | Woh Kaun Thi (1964) | Sadhana | Manoj Kumar | Lata Mangeshkar | Madan Mohan | HD 4K",
      artists: ["Shemaroo Filmi Gaane"],
      durationMs: 258_000,
      rawMetadata: { channelTitle: "Shemaroo Filmi Gaane" },
    };

    const meta = parseTrackMetadata(track);

    expect(meta.isSingleSong).toBe(true);
    expect(meta.title).toBe("Lag Ja Gale Se Phir");
    expect(meta.filmOrAlbum).toBe("Woh Kaun Thi");
    expect(meta.singers).toContain("Lata Mangeshkar");
    expect(meta.composers).toContain("Madan Mohan");
    // Actors must NOT pollute singers or composers
    expect(meta.singers.join(" ").toLowerCase()).not.toContain("sadhana");
    expect(meta.singers.join(" ").toLowerCase()).not.toContain("manoj");
    expect(meta.year).toBe(1964);
    expect(meta.version).toBe("original");

    const queries = buildSearchQueries(meta, "spotify");
    expect(queries[0]).toContain("Lag Ja Gale Se Phir");
    expect(queries[0]).toContain("Lata Mangeshkar");
  });

  it("extracts exact credits from Saregama / T-Series description blocks", () => {
    const track: CanonicalTrack = {
      sourceProvider: "youtube",
      sourceId: "yt_chura_liya",
      title: "Chura Liya Hai Tumne Jo Dil Ko (HD) | Zeenat Aman | Superhit Old Song",
      artists: ["Saregama Music"],
      durationMs: 288_000,
      rawMetadata: {
        channelTitle: "Saregama Music",
        description: `Watch the evergreen classic song from Yaadon Ki Baaraat!
Song: Chura Liya Hai Tumne Jo Dil Ko
Movie: Yaadon Ki Baaraat (1973)
Singer: Asha Bhosle, Mohammed Rafi
Music: R.D. Burman
Lyrics: Majrooh Sultanpuri`,
      },
    };

    const meta = parseTrackMetadata(track);
    expect(meta.parserSource).toBe("label_credits");
    expect(meta.title).toBe("Chura Liya Hai Tumne Jo Dil Ko");
    expect(meta.filmOrAlbum).toBe("Yaadon Ki Baaraat");
    expect(meta.singers).toEqual(["Asha Bhosle", "Mohammed Rafi"]);
    expect(meta.composers).toEqual(["R.D. Burman"]);
    expect(meta.year).toBe(1973);
  });

  it("parses YouTube auto-generated Topic descriptions deterministically", () => {
    const track: CanonicalTrack = {
      sourceProvider: "youtube",
      sourceId: "yt_topic_1",
      title: "Mere Sapno Ki Rani",
      artists: ["Kishore Kumar"],
      durationMs: 300_000,
      rawMetadata: {
        channelTitle: "Kishore Kumar - Topic",
        isTopicChannel: true,
        description: `Provided to YouTube by Saregama India Ltd

Mere Sapno Ki Rani · Kishore Kumar · S. D. Burman

Aradhana

℗ 1969 Saregama India Ltd

Released on: 1969-09-27`,
      },
    };

    const meta = parseTrackMetadata(track);
    expect(meta.parserSource).toBe("topic_description");
    expect(meta.title).toBe("Mere Sapno Ki Rani");
    expect(meta.singers).toContain("Kishore Kumar");
    expect(meta.composers).toContain("S. D. Burman");
    expect(meta.filmOrAlbum).toBe("Aradhana");
    expect(meta.year).toBe(1969);
  });

  it("flags 1-hour jukeboxes and compilations as non-songs, while allowing long Qawwali/Ghazal tracks", () => {
    const jukebox: CanonicalTrack = {
      sourceProvider: "youtube",
      sourceId: "yt_jukebox",
      title: "Kishore Kumar Evergreen Hits Audio Jukebox | Top 20 Romantic Songs",
      artists: ["Saregama Music"],
      durationMs: 3_600_000,
    };

    const jukeboxMeta = parseTrackMetadata(jukebox);
    expect(jukeboxMeta.isSingleSong).toBe(false);
    expect(jukeboxMeta.nonSongReason).toBeTruthy();

    const qawwali: CanonicalTrack = {
      sourceProvider: "youtube",
      sourceId: "yt_nusrat_18m",
      title: "Phiroon Dhoondta Maikada Tauba Tauba",
      artists: ["Nusrat Fateh Ali Khan"],
      durationMs: 18 * 60 * 1000 + 43 * 1000,
      rawMetadata: { channelTitle: "Nusrat Fateh Ali Khan" },
    };

    const qawwaliMeta = parseTrackMetadata(qawwali);
    expect(qawwaliMeta.isSingleSong).toBe(true);
    expect(qawwaliMeta.title).toBe("Phiroon Dhoondta Maikada Tauba Tauba");
    expect(qawwaliMeta.singers).toContain("Nusrat Fateh Ali Khan");

    const fanUpload: CanonicalTrack = {
      sourceProvider: "youtube",
      sourceId: "yt_fan_upload",
      title: "Tumhare Hi Hone se Aabad Hai Dil Full song Zain Zohaib",
      artists: ["Miss B"],
      durationMs: 310_000,
      rawMetadata: { channelTitle: "Miss B" },
    };

    const fanMeta = parseTrackMetadata(fanUpload);
    expect(fanMeta.isSingleSong).toBe(true);
    expect(fanMeta.singers).not.toContain("Miss B");

    const hindiSongFirst: CanonicalTrack = {
      sourceProvider: "youtube",
      sourceId: "yt_hindi_dash",
      title: "बेच दी क्यों जिंदगी दो-चार आने के लिए - राजेश सिंह",
      artists: ["Swara Sudha Sansthan"],
      durationMs: 755_000,
      rawMetadata: { channelTitle: "Swara Sudha Sansthan" },
    };

    const hindiMeta = parseTrackMetadata(hindiSongFirst);
    expect(hindiMeta.title).toContain("बेच दी क्यों जिंदगी");
    expect(hindiMeta.singers).toContain("राजेश सिंह");
  });

  it("matches Hinglish transliteration variants cleanly", () => {
    expect(combinedStringSimilarity("Mohd. Rafi", "Mohammed Rafi")).toBeGreaterThan(0.9);
    expect(combinedStringSimilarity("Pyaar Deewana Hota Hai", "Pyar Diwana Hota Hai")).toBeGreaterThan(0.92);
    expect(combinedStringSimilarity("Aayegi", "Ayegi")).toBeGreaterThan(0.9);
  });

  it("ranks the original Bollywood soundtrack far above lo-fi remixes and karaoke covers", () => {
    const track: CanonicalTrack = {
      sourceProvider: "youtube",
      sourceId: "yt_lag_ja_gale_rank",
      title:
        "Lag Ja Gale Se Phir | Woh Kaun Thi (1964) | Sadhana | Lata Mangeshkar | Madan Mohan",
      artists: ["Shemaroo Filmi Gaane"],
      durationMs: 258_000,
    };
    const meta = parseTrackMetadata(track);

    const originalCandidate: CandidateTrack = {
      provider: "spotify",
      id: "sp_orig",
      uri: "spotify:track:sp_orig",
      title: "Lag Ja Gale Se Phir",
      artists: ["Madan Mohan", "Lata Mangeshkar"],
      album: "Woh Kaun Thi (Original Motion Picture Soundtrack)",
      durationMs: 257_000,
    };

    const lofiCandidate: CandidateTrack = {
      provider: "spotify",
      id: "sp_lofi",
      uri: "spotify:track:sp_lofi",
      title: "Lag Ja Gale (Lo-Fi Flip)",
      artists: ["DJ Chill Beats"],
      album: "Bollywood Lofi Chill 2024",
      durationMs: 165_000,
    };

    const karaokeCandidate: CandidateTrack = {
      provider: "spotify",
      id: "sp_karaoke",
      uri: "spotify:track:sp_karaoke",
      title: "Lag Ja Gale Se Phir (Karaoke Version)",
      artists: ["Bollywood Karaoke"],
      album: "Retro Karaoke Hits",
      durationMs: 256_000,
    };

    const origScore = scoreCandidate(meta, track.durationMs, originalCandidate);
    const lofiScore = scoreCandidate(meta, track.durationMs, lofiCandidate);
    const karaokeScore = scoreCandidate(meta, track.durationMs, karaokeCandidate);

    expect(origScore.score).toBeGreaterThanOrEqual(85);
    expect(lofiScore.score).toBeLessThan(50);
    expect(karaokeScore.score).toBeLessThan(65);
    expect(origScore.score).toBeGreaterThan(lofiScore.score + 35);
    expect(origScore.score).toBeGreaterThan(karaokeScore.score + 20);
  });

  it("handles standard Western 'Artist - Song' titles properly", () => {
    const track: CanonicalTrack = {
      sourceProvider: "youtube",
      sourceId: "yt_western",
      title: "Daft Punk - Instant Crush (Official Video) ft. Julian Casablancas",
      artists: ["Daft Punk"],
      durationMs: 339_000,
    };

    const meta = parseTrackMetadata(track);
    expect(meta.singers).toContain("Daft Punk");
    expect(meta.title).toContain("Instant Crush");
    expect(meta.version).toBe("original");
  });
});

describe("OpenRouter primary LLM extractor & fallback", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetServerEnvCache();
  });

  const baseEnv = () => {
    process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test";
    process.env.SESSION_SECRET = "1234567890abcdef1234567890abcdef";
    process.env.TOKEN_ENCRYPTION_KEY = "1234567890abcdef1234567890abcdef";
    process.env.OPENROUTER_API_KEY = "sk-or-test-key";
    process.env.OPENROUTER_MODEL = "google/gemini-2.5-flash-lite";
    delete process.env.GEMINI_API_KEY;
    resetServerEnvCache();
  };

  it("extracts metadata via OpenRouter google/gemini-2.5-flash-lite", async () => {
    baseEnv();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  items: [
                    {
                      id: "yt_1",
                      isSingleSong: true,
                      nonSongReason: null,
                      title: "Phiroon Dhoondta Maikada Tauba Tauba",
                      singers: ["Nusrat Fateh Ali Khan"],
                      composers: [],
                      filmOrAlbum: null,
                      year: null,
                      searchAliases: [],
                      version: "original",
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const res = await normalizeTracksWithLlm([
      {
        sourceProvider: "youtube",
        sourceId: "yt_1",
        title: "Phiroon Dhoondta Maikada Tauba Tauba",
        artists: ["Nusrat Fateh Ali Khan"],
        durationMs: 1_123_000,
      },
    ]);

    expect(fetchSpy).toHaveBeenCalledWith(
      "https://openrouter.ai/api/v1/chat/completions",
      expect.objectContaining({ method: "POST" })
    );
    const meta = res.get("yt_1");
    expect(meta?.parserSource).toBe("llm");
    expect(meta?.singers).toEqual(["Nusrat Fateh Ali Khan"]);
  });

  it("returns empty map on OpenRouter 402 budget / 429 rate-limit so deterministic fallback kicks in", async () => {
    baseEnv();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Insufficient credits", { status: 402 })
    );

    const res = await normalizeTracksWithLlm([
      {
        sourceProvider: "youtube",
        sourceId: "yt_budget",
        title: "Lag Ja Gale | Woh Kaun Thi | Lata Mangeshkar",
        artists: ["Saregama"],
      },
    ]);

    expect(res.size).toBe(0);
  });
});
