import { fetchJsonWithRetry } from "./http";
import type {
  CandidateTrack,
  CanonicalPlaylist,
  CanonicalTrack,
  MusicProviderAdapter,
  PlaylistWithTracks,
  ProviderAuthContext,
  WriteTrackItem,
  WriteTrackResult,
} from "./types";

const SPOTIFY_API = "https://api.spotify.com/v1";

interface SpotifyImage {
  url: string;
}

interface SpotifyTrackObject {
  id: string | null;
  uri: string;
  name: string;
  duration_ms: number;
  is_local?: boolean;
  external_ids?: { isrc?: string };
  external_urls?: { spotify?: string };
  artists: Array<{ name: string }>;
  album?: {
    name?: string;
    release_date?: string;
    images?: SpotifyImage[];
  };
}

function parseReleaseYear(dateStr?: string): number | undefined {
  if (!dateStr) return undefined;
  const year = Number(dateStr.slice(0, 4));
  return Number.isFinite(year) && year > 1900 ? year : undefined;
}

function requireToken(auth: ProviderAuthContext): string {
  if (!auth.accessToken) {
    throw new Error("Spotify connection required. Please connect Spotify first.");
  }
  return auth.accessToken;
}

function mapSpotifyCandidate(t: SpotifyTrackObject): CandidateTrack {
  return {
    provider: "spotify",
    id: t.id ?? t.uri,
    uri: t.uri,
    title: t.name,
    artists: t.artists.map((a) => a.name),
    album: t.album?.name,
    durationMs: t.duration_ms,
    isrc: t.external_ids?.isrc,
    releaseYear: parseReleaseYear(t.album?.release_date),
    thumbnailUrl: t.album?.images?.[1]?.url ?? t.album?.images?.[0]?.url,
    url: t.external_urls?.spotify,
  };
}

export class SpotifyAdapter implements MusicProviderAdapter {
  readonly id = "spotify" as const;
  readonly displayName = "Spotify";

  parsePlaylistUrl(input: string): string | null {
    const trimmed = input.trim();
    if (!trimmed) return null;

    // spotify:playlist:37i9dQZF1DXcBWIGoYBM5M
    const uriMatch = trimmed.match(/^spotify:playlist:([A-Za-z0-9]{10,40})$/);
    if (uriMatch) return uriMatch[1];

    // Raw playlist ID
    if (/^[A-Za-z0-9]{22}$/.test(trimmed)) return trimmed;

    try {
      const url = new URL(trimmed);
      if (!url.hostname.includes("spotify.com")) return null;
      const match = url.pathname.match(/\/playlist\/([A-Za-z0-9]{10,40})/);
      return match ? match[1] : null;
    } catch {
      return null;
    }
  }

  async listUserPlaylists(
    auth: ProviderAuthContext
  ): Promise<CanonicalPlaylist[]> {
    const token = requireToken(auth);
    const playlists: CanonicalPlaylist[] = [];
    let nextUrl: string | null = `${SPOTIFY_API}/me/playlists?limit=50`;

    while (nextUrl && playlists.length < 200) {
      const page: {
        items: Array<{
          id: string;
          name: string;
          description?: string;
          public?: boolean;
          images?: SpotifyImage[];
          tracks?: { total?: number };
          external_urls?: { spotify?: string };
        }>;
        next: string | null;
      } = await fetchJsonWithRetry(
        nextUrl,
        { headers: { Authorization: `Bearer ${token}` } },
        { provider: "spotify" }
      );

      for (const p of page.items) {
        if (!p) continue;
        playlists.push({
          provider: "spotify",
          id: p.id,
          name: p.name,
          description: p.description ?? undefined,
          thumbnailUrl: p.images?.[0]?.url,
          trackCount: p.tracks?.total,
          url: p.external_urls?.spotify,
          isPublic: p.public,
        });
      }
      nextUrl = page.next;
    }

    return playlists;
  }

  async getPlaylist(
    auth: ProviderAuthContext,
    playlistId: string
  ): Promise<PlaylistWithTracks> {
    const token = requireToken(auth);
    const meta = await fetchJsonWithRetry<{
      id: string;
      name: string;
      description?: string;
      public?: boolean;
      images?: SpotifyImage[];
      tracks?: { total?: number };
      external_urls?: { spotify?: string };
    }>(
      `${SPOTIFY_API}/playlists/${encodeURIComponent(playlistId)}?fields=id,name,description,public,images,external_urls,tracks(total)`,
      { headers: { Authorization: `Bearer ${token}` } },
      { provider: "spotify" }
    );

    const tracks: CanonicalTrack[] = [];
    let nextUrl: string | null = `${SPOTIFY_API}/playlists/${encodeURIComponent(
      playlistId
    )}/tracks?limit=100&additional_types=track&fields=items(track(id,uri,name,duration_ms,is_local,external_ids,external_urls,artists(name),album(name,release_date,images))),next`;

    while (nextUrl) {
      const page: {
        items: Array<{ track: SpotifyTrackObject | null }>;
        next: string | null;
      } = await fetchJsonWithRetry(
        nextUrl,
        { headers: { Authorization: `Bearer ${token}` } },
        { provider: "spotify" }
      );

      for (const item of page.items) {
        const t = item.track;
        if (!t || t.is_local || !t.id) continue;
        tracks.push({
          sourceProvider: "spotify",
          sourceId: t.id,
          title: t.name,
          artists: t.artists.map((a) => a.name),
          album: t.album?.name,
          durationMs: t.duration_ms,
          isrc: t.external_ids?.isrc,
          releaseYear: parseReleaseYear(t.album?.release_date),
          thumbnailUrl: t.album?.images?.[1]?.url ?? t.album?.images?.[0]?.url,
          url: t.external_urls?.spotify,
        });
      }

      nextUrl = page.next;
    }

    return {
      playlist: {
        provider: "spotify",
        id: meta.id,
        name: meta.name,
        description: meta.description ?? undefined,
        thumbnailUrl: meta.images?.[0]?.url,
        trackCount: tracks.length,
        url: meta.external_urls?.spotify,
        isPublic: meta.public,
      },
      tracks,
    };
  }

  async lookupByIsrc(
    auth: ProviderAuthContext,
    isrc: string
  ): Promise<CandidateTrack[]> {
    const clean = isrc.replace(/[^A-Za-z0-9]/g, "");
    if (!clean) return [];
    return this.searchTracks(auth, `isrc:${clean}`, 5);
  }

  async searchTracks(
    auth: ProviderAuthContext,
    query: string,
    limit = 10
  ): Promise<CandidateTrack[]> {
    const token = requireToken(auth);
    const trimmed = query.trim();
    if (!trimmed) return [];

    const params = new URLSearchParams({
      q: trimmed,
      type: "track",
      limit: String(Math.min(Math.max(limit, 1), 20)),
    });
    if (typeof auth.extraMeta?.country === "string" && auth.extraMeta.country) {
      params.set("market", auth.extraMeta.country);
    }

    const data = await fetchJsonWithRetry<{
      tracks?: { items?: SpotifyTrackObject[] };
    }>(
      `${SPOTIFY_API}/search?${params.toString()}`,
      { headers: { Authorization: `Bearer ${token}` } },
      { provider: "spotify" }
    );

    return (data.tracks?.items ?? [])
      .filter((t) => Boolean(t && t.id))
      .map(mapSpotifyCandidate);
  }

  async createPlaylist(
    auth: ProviderAuthContext,
    meta: { name: string; description?: string; isPublic: boolean }
  ): Promise<{ id: string; url: string }> {
    const token = requireToken(auth);
    const accountId = auth.providerAccountId;
    const endpoint = accountId
      ? `${SPOTIFY_API}/users/${encodeURIComponent(accountId)}/playlists`
      : `${SPOTIFY_API}/me/playlists`;

    const created = await fetchJsonWithRetry<{
      id: string;
      external_urls?: { spotify?: string };
    }>(
      endpoint,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: meta.name.slice(0, 100),
          description: (meta.description ?? "Transferred with Youify").slice(
            0,
            300
          ),
          public: meta.isPublic,
        }),
      },
      { provider: "spotify" }
    );

    return {
      id: created.id,
      url:
        created.external_urls?.spotify ??
        `https://open.spotify.com/playlist/${created.id}`,
    };
  }

  async addTracks(
    auth: ProviderAuthContext,
    playlistId: string,
    items: WriteTrackItem[]
  ): Promise<WriteTrackResult[]> {
    const token = requireToken(auth);
    const results: WriteTrackResult[] = [];
    const CHUNK_SIZE = 100;

    for (let i = 0; i < items.length; i += CHUNK_SIZE) {
      const chunk = items.slice(i, i + CHUNK_SIZE);
      const uris = chunk.map(
        (c) => c.targetUri ?? `spotify:track:${c.targetId}`
      );

      try {
        // Omit `position` so Spotify appends chunks in exact playlist order
        await fetchJsonWithRetry(
          `${SPOTIFY_API}/playlists/${encodeURIComponent(playlistId)}/tracks`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ uris }),
          },
          { provider: "spotify" }
        );

        for (const item of chunk) {
          results.push({ itemId: item.itemId, ok: true });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to add chunk";
        for (const item of chunk) {
          results.push({ itemId: item.itemId, ok: false, error: msg });
        }
      }
    }

    return results;
  }
}
