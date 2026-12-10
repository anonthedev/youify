import { and, eq, inArray } from "drizzle-orm";
import {
  db,
  trackMatchCache,
  type CachedTargetMatch,
  type MatchStatus,
  type NormalizedTrackMeta,
  type ProviderId,
  type ScoredCandidate,
} from "@/db";
import {
  getProviderAdapter,
  isFileProvider,
  isYouTubeFamilyProvider,
  type CandidateTrack,
  type CanonicalTrack,
  type ProviderAuthContext,
} from "@/lib/providers";
import { parseTrackMetadata } from "./parser";
import { isLlmConfigured, normalizeTracksWithLlm } from "./llm";
import { buildSearchQueries, scoreCandidate } from "./scorer";

export const HIGH_CONFIDENCE_THRESHOLD = 78;
export const REVIEW_THRESHOLD = 50;

export interface TrackMatchOutcome {
  sourceTrackId: string;
  normalized: NormalizedTrackMeta;
  matchStatus: MatchStatus;
  bestCandidate: ScoredCandidate | null;
  candidates: ScoredCandidate[];
  fromCache: boolean;
}

export async function matchTracksBatch(params: {
  tracks: CanonicalTrack[];
  targetProvider: ProviderId;
  targetAuth: ProviderAuthContext;
}): Promise<TrackMatchOutcome[]> {
  const { tracks, targetProvider, targetAuth } = params;
  if (tracks.length === 0) return [];

  const sourceProvider = tracks[0].sourceProvider;
  const targetAdapter = getProviderAdapter(targetProvider);
  const useDbCache = !isFileProvider(sourceProvider);
  const cacheSourceProvider: ProviderId = isYouTubeFamilyProvider(sourceProvider)
    ? "youtube"
    : sourceProvider;

  // 1. Check shared DB match cache for this batch
  const sourceIds = tracks.map((t) => t.sourceId);
  const cachedRows = useDbCache
    ? await db.query.trackMatchCache.findMany({
        where: and(
          eq(trackMatchCache.sourceProvider, cacheSourceProvider),
          inArray(trackMatchCache.sourceTrackId, sourceIds)
        ),
      })
    : [];
  const cacheBySourceId = new Map(
    cachedRows.map((row) => [row.sourceTrackId, row])
  );

  // 2. LLM-first extraction for YouTube / YouTube Music tracks (and unstructured file rows),
  //    falling back automatically to the deterministic parser if LLM fails/is rate-limited/out of budget.
  const parsedMap = new Map<string, NormalizedTrackMeta>();
  const tracksForLlm: CanonicalTrack[] = [];
  const llmEnabled = isLlmConfigured();

  for (const track of tracks) {
    if (track.unavailable) {
      parsedMap.set(track.sourceId, parseTrackMetadata(track));
      continue;
    }

    const cached = cacheBySourceId.get(track.sourceId);
    const hasHighConfTarget = Boolean(
      cached?.targetMatches?.[targetProvider] &&
        cached.targetMatches[targetProvider]!.score >= HIGH_CONFIDENCE_THRESHOLD
    );

    if (
      cached?.normalizedMeta &&
      (hasHighConfTarget ||
        cached.normalizedMeta.parserSource === "llm" ||
        !llmEnabled)
    ) {
      parsedMap.set(track.sourceId, cached.normalizedMeta);
      continue;
    }

    const needsLlmExtraction =
      isYouTubeFamilyProvider(track.sourceProvider) ||
      track.sourceProvider === "m3u" ||
      (track.sourceProvider === "csv" && track.artists.length === 0);

    if (needsLlmExtraction && llmEnabled) {
      tracksForLlm.push(track);
    } else {
      parsedMap.set(track.sourceId, parseTrackMetadata(track));
    }
  }

  // Primary batched LLM call via OpenRouter; any missing/failed items fall back cleanly to deterministic parser
  if (tracksForLlm.length > 0) {
    const llmNormalized = await normalizeTracksWithLlm(tracksForLlm);
    for (const track of tracksForLlm) {
      const llmMeta = llmNormalized.get(track.sourceId);
      parsedMap.set(track.sourceId, llmMeta ?? parseTrackMetadata(track));
    }
  }

  // 3. Resolve each track against target catalog (using cache -> ISRC -> query waterfall)
  const outcomes: TrackMatchOutcome[] = [];

  for (const track of tracks) {
    const normalized = parsedMap.get(track.sourceId) ?? parseTrackMetadata(track);

    if (!normalized.isSingleSong || track.unavailable) {
      outcomes.push({
        sourceTrackId: track.sourceId,
        normalized,
        matchStatus: "skipped",
        bestCandidate: null,
        candidates: [],
        fromCache: false,
      });
      continue;
    }

    const cached = cacheBySourceId.get(track.sourceId);
    const cachedTarget = cached?.targetMatches?.[targetProvider];
    if (cachedTarget && cachedTarget.score >= HIGH_CONFIDENCE_THRESHOLD) {
      const candidate: ScoredCandidate = {
        provider: targetProvider,
        id: cachedTarget.targetTrackId,
        uri: cachedTarget.targetUri,
        title: cachedTarget.title,
        artists: cachedTarget.artists,
        album: cachedTarget.album,
        durationMs: cachedTarget.durationMs,
        thumbnailUrl: cachedTarget.thumbnailUrl,
        url: cachedTarget.url,
        score: cachedTarget.score,
        reason: `${cachedTarget.reason} (cached)`,
      };

      outcomes.push({
        sourceTrackId: track.sourceId,
        normalized,
        matchStatus: "matched",
        bestCandidate: candidate,
        candidates: [candidate],
        fromCache: true,
      });
      continue;
    }

    // Tier 0: Exact ISRC lookup when available
    const candidateMap = new Map<string, CandidateTrack>();
    let isrcExactHit: ScoredCandidate | null = null;

    if (track.isrc && targetAdapter.lookupByIsrc) {
      try {
        const isrcHits = await targetAdapter.lookupByIsrc(targetAuth, track.isrc);
        if (isrcHits.length > 0) {
          const hit = isrcHits[0];
          isrcExactHit = {
            provider: hit.provider,
            id: hit.id,
            uri: hit.uri,
            title: hit.title,
            artists: hit.artists,
            album: hit.album,
            durationMs: hit.durationMs,
            isrc: hit.isrc,
            thumbnailUrl: hit.thumbnailUrl,
            url: hit.url,
            score: 100,
            reason: "exact ISRC match",
          };
        }
      } catch {
        // Fall through to text query waterfall
      }
    }

    let ranked: ScoredCandidate[] = [];

    if (isrcExactHit) {
      ranked = [isrcExactHit];
    } else {
      const queries = buildSearchQueries(normalized, targetProvider);
      let bestSoFar = 0;

      for (const query of queries) {
        const hits = await targetAdapter.searchTracks(targetAuth, query, 8);
        for (const h of hits) {
          if (!candidateMap.has(h.id)) {
            candidateMap.set(h.id, h);
          }
        }

        ranked = Array.from(candidateMap.values())
          .map((c) => scoreCandidate(normalized, track.durationMs, c))
          .sort((a, b) => b.score - a.score);

        bestSoFar = ranked[0]?.score ?? 0;
        // Stop waterfall early once we have a high-confidence match (saves quota!)
        if (bestSoFar >= 84) break;
      }
    }

    const topCandidates = ranked.slice(0, 5);
    const best = topCandidates[0] ?? null;

    let matchStatus: MatchStatus = "unmatched";
    if (best && best.score >= HIGH_CONFIDENCE_THRESHOLD) {
      matchStatus = "matched";
    } else if (best && best.score >= REVIEW_THRESHOLD) {
      matchStatus = "needs_review";
    }

    // Save normalized metadata + high-confidence target match into shared cache
    const nextTargetMatches: Partial<Record<ProviderId, CachedTargetMatch>> = {
      ...(cached?.targetMatches ?? {}),
    };

    if (best && best.score >= HIGH_CONFIDENCE_THRESHOLD) {
      nextTargetMatches[targetProvider] = {
        targetTrackId: best.id,
        targetUri: best.uri,
        title: best.title,
        artists: best.artists,
        album: best.album,
        durationMs: best.durationMs,
        thumbnailUrl: best.thumbnailUrl,
        url: best.url,
        score: best.score,
        reason: best.reason,
        cachedAt: new Date().toISOString(),
      };
    }

    if (useDbCache) {
      await db
        .insert(trackMatchCache)
        .values({
          sourceProvider: cacheSourceProvider,
          sourceTrackId: track.sourceId,
          isrc: track.isrc ?? best?.isrc ?? null,
          normalizedMeta: normalized,
          targetMatches: nextTargetMatches,
        })
        .onConflictDoUpdate({
          target: [trackMatchCache.sourceProvider, trackMatchCache.sourceTrackId],
          set: {
            isrc: track.isrc ?? best?.isrc ?? cached?.isrc ?? null,
            normalizedMeta: normalized,
            targetMatches: nextTargetMatches,
            updatedAt: new Date(),
          },
        });
    }

    outcomes.push({
      sourceTrackId: track.sourceId,
      normalized,
      matchStatus,
      bestCandidate: best && best.score >= REVIEW_THRESHOLD ? best : null,
      candidates: topCandidates,
      fromCache: false,
    });
  }

  return outcomes;
}

export * from "./text";
export * from "./parser";
export * from "./scorer";
export * from "./llm";
