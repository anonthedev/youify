import type {
  NormalizedTrackMeta,
  ProviderId,
  ScoredCandidate,
} from "@/db/schema";
import type { CandidateTrack } from "@/lib/providers/types";
import { combinedStringSimilarity, detectVersion } from "./text";

/**
 * Generates an ordered waterfall of search queries optimized for both
 * Western and Bollywood/film music catalogs.
 */
export function buildSearchQueries(
  meta: NormalizedTrackMeta,
  targetProvider: ProviderId
): string[] {
  const queries: string[] = [];
  const seen = new Set<string>();

  const push = (q: string) => {
    const clean = q.replace(/\s+/g, " ").trim();
    const key = clean.toLowerCase();
    if (clean.length >= 2 && !seen.has(key)) {
      seen.add(key);
      queries.push(clean);
    }
  };

  const title = meta.title;
  const primarySinger = meta.singers[0];
  const primaryComposer = meta.composers[0];
  const film = meta.filmOrAlbum;
  const versionSuffix =
    meta.version !== "original" ? ` ${meta.version.replace("_", " ")}` : "";

  if (targetProvider === "youtube" || targetProvider === "youtube_music") {
    // Prefer Topic / Official Audio tracks on YouTube & YouTube Music
    if (primarySinger) {
      if (targetProvider === "youtube_music") {
        push(`${title} ${primarySinger}${versionSuffix} topic`);
        push(`${title} ${primarySinger}${versionSuffix} official audio`);
      } else {
        push(`${title} ${primarySinger}${versionSuffix} topic audio`);
      }
      push(`${title} ${primarySinger}${versionSuffix}`);
    }
    if (film) {
      push(`${title} ${film}${versionSuffix}`);
    }
    push(`${title}${versionSuffix} audio`);
    return queries.slice(0, 4);
  }

  // Targeting Spotify
  if (primarySinger && film) {
    // For Bollywood songs, Title + Film + Singer narrows down to the exact soundtrack recording
    push(`${title} ${primarySinger}${versionSuffix}`);
    push(`${title} ${film}${versionSuffix}`);
    push(`${title} ${film} ${primarySinger}`);
  } else if (primarySinger) {
    push(`${title} ${primarySinger}${versionSuffix}`);
  } else if (film) {
    push(`${title} ${film}${versionSuffix}`);
  }

  if (primaryComposer) {
    push(`${title} ${primaryComposer}${versionSuffix}`);
  }

  // Last-resort broad query + any transliterated/native-script alias from LLM
  push(`${title}${versionSuffix}`);
  for (const alias of meta.searchAliases ?? []) {
    if (primarySinger) push(`${alias} ${primarySinger}`);
    push(alias);
  }

  return queries.slice(0, 4);
}

/**
 * Multi-signal 0-100 reranker:
 * - Title similarity (35 pts, with Hinglish phonetic normalization)
 * - Individual artist / composer match (25 pts)
 * - Film / Album match (15 pts — key Bollywood disambiguator)
 * - Duration proximity (15 pts)
 * - Version guard & source quality (10 pts + mismatch penalties)
 */
export function scoreCandidate(
  meta: NormalizedTrackMeta,
  sourceDurationMs: number | undefined,
  candidate: CandidateTrack
): ScoredCandidate {
  const reasons: string[] = [];

  // 1. Title similarity (0 - 35) — checks primary title and any LLM transliteration aliases
  let titleSim = combinedStringSimilarity(meta.title, candidate.title);
  for (const alias of meta.searchAliases ?? []) {
    titleSim = Math.max(titleSim, combinedStringSimilarity(alias, candidate.title));
  }
  let score = titleSim * 35;
  if (titleSim >= 0.85) reasons.push("strong title");

  // 2. Individual artist / composer matching (0 - 25)
  const expectedPeople = [...meta.singers, ...meta.composers];
  let bestArtistSim = 0;
  let matchedPeopleCount = 0;

  const candidatePeople = [
    ...candidate.artists,
    ...(candidate.channelTitle
      ? [candidate.channelTitle.replace(/\s*-\s*Topic$/i, "")]
      : []),
  ];

  if (expectedPeople.length > 0 && candidatePeople.length > 0) {
    for (const expected of expectedPeople) {
      let bestForPerson = 0;
      for (const cand of candidatePeople) {
        bestForPerson = Math.max(
          bestForPerson,
          combinedStringSimilarity(expected, cand)
        );
      }
      if (bestForPerson >= 0.72) matchedPeopleCount++;
      bestArtistSim = Math.max(bestArtistSim, bestForPerson);
    }

    const coverageBonus =
      expectedPeople.length > 1
        ? (matchedPeopleCount / expectedPeople.length) * 5
        : 0;
    score += bestArtistSim * 20 + coverageBonus;
    if (bestArtistSim >= 0.8) reasons.push("artist match");
  } else {
    // If source had no extractable artist, don't unfairly zero out the whole track; rely more on title+album+duration
    score += titleSim * 12;
  }

  // 3. Album / Film disambiguator (0 - 15)
  if (meta.filmOrAlbum && candidate.album) {
    const albumSim = combinedStringSimilarity(meta.filmOrAlbum, candidate.album);
    score += albumSim * 15;
    if (albumSim >= 0.72) reasons.push("film/album match");
  } else if (
    meta.filmOrAlbum &&
    (candidate.provider === "youtube" || candidate.provider === "youtube_music")
  ) {
    // On YouTube / YouTube Music, film name often appears inside the video title
    const inTitle = combinedStringSimilarity(meta.filmOrAlbum, candidate.title);
    score += Math.min(1, inTitle * 1.4) * 10;
  } else {
    // Neutral partial credit when film/album isn't present on either side
    score += 5;
  }

  // 4. Duration proximity (0 - 15)
  if (sourceDurationMs && candidate.durationMs) {
    const diffSec = Math.abs(sourceDurationMs - candidate.durationMs) / 1000;
    if (diffSec <= 8) {
      score += 15;
      reasons.push("exact duration");
    } else if (diffSec <= 20) {
      score += 11;
    } else if (diffSec <= 40) {
      score += 6;
    } else if (diffSec <= 75) {
      score += 1;
    } else {
      score -= 12;
      reasons.push(`duration mismatch (${Math.round(diffSec)}s)`);
    }
  } else {
    score += 7;
  }

  // 5. Version-type guard & quality signals (0 - 10, heavy penalty on mismatch)
  const candidateVersion = detectVersion(
    `${candidate.title} ${candidate.album ?? ""}`
  );

  if (meta.version === candidateVersion) {
    score += 8;
  } else if (meta.version === "original") {
    // Strongly penalize unwanted remixes, karaoke, covers, lofi, sped-up versions
    if (
      candidateVersion === "instrumental" ||
      candidateVersion === "lofi" ||
      candidateVersion === "sped_up" ||
      candidateVersion === "cover"
    ) {
      score -= 26;
      reasons.push(`penalized ${candidateVersion}`);
    } else {
      score -= 16;
      reasons.push(`version mismatch (${candidateVersion})`);
    }
  } else {
    score -= 10;
  }

  // Bonus for official Topic audio when targeting YouTube or YouTube Music
  if (
    (candidate.provider === "youtube" ||
      candidate.provider === "youtube_music") &&
    candidate.isTopicChannel
  ) {
    score += candidate.provider === "youtube_music" ? 8 : 5;
    reasons.push("official topic audio");
  } else if (
    candidate.provider === "youtube_music" &&
    /\b(official\s+(music\s+)?video|trailer|behind\s+the\s+scenes|reaction)\b/i.test(
      candidate.title
    )
  ) {
    // Slightly prefer clean audio uploads over music videos when targeting YouTube Music
    score -= 4;
  }

  // Guard: if title similarity is very low, cap the total score so artist+duration alone never produces a false positive
  if (titleSim < 0.35) {
    score = Math.min(score, 42);
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));

  return {
    provider: candidate.provider,
    id: candidate.id,
    uri: candidate.uri,
    title: candidate.title,
    artists: candidate.artists,
    album: candidate.album,
    durationMs: candidate.durationMs,
    isrc: candidate.isrc,
    thumbnailUrl: candidate.thumbnailUrl,
    url: candidate.url,
    score: finalScore,
    reason: reasons.length > 0 ? reasons.join(", ") : "fuzzy match",
  };
}
