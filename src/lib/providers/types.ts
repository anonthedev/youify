import type { ProviderId } from "@/db/schema";

export interface ProviderAuthContext {
  accessToken?: string;
  providerAccountId?: string;
  extraMeta?: Record<string, unknown>;
}

export interface CanonicalTrack {
  sourceProvider: ProviderId;
  sourceId: string;
  title: string;
  artists: string[];
  album?: string;
  durationMs?: number;
  isrc?: string;
  releaseYear?: number;
  thumbnailUrl?: string;
  url?: string;
  unavailable?: boolean;
  rawMetadata?: {
    channelTitle?: string;
    description?: string;
    isTopicChannel?: boolean;
  };
}

export interface CanonicalPlaylist {
  provider: ProviderId;
  id: string;
  name: string;
  description?: string;
  thumbnailUrl?: string;
  trackCount?: number;
  url?: string;
  isPublic?: boolean;
}

export interface CandidateTrack {
  provider: ProviderId;
  id: string;
  uri?: string;
  title: string;
  artists: string[];
  album?: string;
  durationMs?: number;
  isrc?: string;
  releaseYear?: number;
  thumbnailUrl?: string;
  url?: string;
  channelTitle?: string;
  isTopicChannel?: boolean;
}

export interface PlaylistWithTracks {
  playlist: CanonicalPlaylist;
  tracks: CanonicalTrack[];
}

export interface WriteTrackItem {
  itemId: number;
  targetId: string;
  targetUri?: string;
}

export interface WriteTrackResult {
  itemId: number;
  ok: boolean;
  error?: string;
}

export class RateLimitError extends Error {
  public readonly retryAfterSec: number;
  public readonly provider: ProviderId;

  constructor(provider: ProviderId, retryAfterSec: number, message?: string) {
    super(
      message ??
        `${provider} rate limited request; retry after ${retryAfterSec}s`
    );
    this.name = "RateLimitError";
    this.provider = provider;
    this.retryAfterSec = retryAfterSec;
  }
}

export class QuotaExceededError extends Error {
  public readonly provider: ProviderId;

  constructor(provider: ProviderId, message: string) {
    super(message);
    this.name = "QuotaExceededError";
    this.provider = provider;
  }
}

export interface MusicProviderAdapter {
  readonly id: ProviderId;
  readonly displayName: string;
  parsePlaylistUrl(input: string): string | null;
  listUserPlaylists(auth: ProviderAuthContext): Promise<CanonicalPlaylist[]>;
  getPlaylist(
    auth: ProviderAuthContext,
    playlistId: string
  ): Promise<PlaylistWithTracks>;
  lookupByIsrc?(
    auth: ProviderAuthContext,
    isrc: string
  ): Promise<CandidateTrack[]>;
  searchTracks(
    auth: ProviderAuthContext,
    query: string,
    limit?: number
  ): Promise<CandidateTrack[]>;
  createPlaylist(
    auth: ProviderAuthContext,
    meta: { name: string; description?: string; isPublic: boolean }
  ): Promise<{ id: string; url: string }>;
  addTracks(
    auth: ProviderAuthContext,
    playlistId: string,
    items: WriteTrackItem[]
  ): Promise<WriteTrackResult[]>;
}
