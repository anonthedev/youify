import { getServerEnv } from "@/lib/env";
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

const YT_API = "https://www.googleapis.com/youtube/v3";

/**
 * Parses ISO-8601 YouTube durations (e.g. "PT4M18S", "PT1H2M5S") into milliseconds.
 */
export function parseIsoDurationMs(iso?: string | null): number | undefined {
  if (!iso) return undefined;
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return undefined;
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2] ?? 0);
  const seconds = Number(match[3] ?? 0);
  const totalSec = hours * 3600 + minutes * 60 + seconds;
  return totalSec > 0 ? totalSec * 1000 : undefined;
}

function buildAuth(auth: ProviderAuthContext): {
  headers: Record<string, string>;
  keyParam: string;
} {
  if (auth.accessToken) {
    return {
      headers: { Authorization: `Bearer ${auth.accessToken}` },
      keyParam: "",
    };
  }
  const { YOUTUBE_API_KEY } = getServerEnv();
  if (!YOUTUBE_API_KEY) {
    throw new Error(
      "YouTube requires either a connected Google account or YOUTUBE_API_KEY in server env."
    );
  }
  return {
    headers: {},
    keyParam: `&key=${encodeURIComponent(YOUTUBE_API_KEY)}`,
  };
}

function requireOAuthToken(auth: ProviderAuthContext): string {
  if (!auth.accessToken) {
    throw new Error(
      "YouTube account connection is required for this action. Please connect YouTube first."
    );
  }
  return auth.accessToken;
}

interface YouTubeVideoDetail {
  id: string;
  snippet?: {
    title?: string;
    channelTitle?: string;
    description?: string;
    publishedAt?: string;
    thumbnails?: {
      medium?: { url?: string };
      default?: { url?: string };
    };
  };
  contentDetails?: {
    duration?: string;
  };
}

export class YouTubeAdapter implements MusicProviderAdapter {
  public readonly id: "youtube" | "youtube_music";
  public readonly displayName: string;

  constructor(mode: "youtube" | "youtube_music" = "youtube") {
    this.id = mode;
    this.displayName = mode === "youtube_music" ? "YouTube Music" : "YouTube";
  }

  private get webBaseUrl(): string {
    return this.id === "youtube_music"
      ? "https://music.youtube.com"
      : "https://www.youtube.com";
  }

  parsePlaylistUrl(input: string): string | null {
    const trimmed = input.trim();
    if (!trimmed) return null;

    // Raw YouTube playlist ID (PL..., OLAK5uy_..., RDCLAK..., UU..., FL...)
    if (/^(PL|OLAK5uy_|RDCLAK|UU|LL|FL)[A-Za-z0-9_-]{8,}$/.test(trimmed)) {
      return trimmed;
    }

    try {
      const url = new URL(trimmed);
      if (
        !url.hostname.includes("youtube.com") &&
        !url.hostname.includes("youtu.be")
      ) {
        return null;
      }
      const list = url.searchParams.get("list");
      return list && /^[A-Za-z0-9_-]{8,}$/.test(list) ? list : null;
    } catch {
      return null;
    }
  }

  async listUserPlaylists(
    auth: ProviderAuthContext
  ): Promise<CanonicalPlaylist[]> {
    const token = requireOAuthToken(auth);
    const playlists: CanonicalPlaylist[] = [];
    let pageToken: string | undefined;

    while (playlists.length < 150) {
      const params = new URLSearchParams({
        part: "snippet,contentDetails,status",
        mine: "true",
        maxResults: "50",
      });
      if (pageToken) params.set("pageToken", pageToken);

      const data = await fetchJsonWithRetry<{
        items?: Array<{
          id: string;
          snippet?: {
            title?: string;
            description?: string;
            thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
          };
          contentDetails?: { itemCount?: number };
          status?: { privacyStatus?: string };
        }>;
        nextPageToken?: string;
      }>(
        `${YT_API}/playlists?${params.toString()}`,
        { headers: { Authorization: `Bearer ${token}` } },
        { provider: this.id }
      );

      for (const item of data.items ?? []) {
        playlists.push({
          provider: this.id,
          id: item.id,
          name: item.snippet?.title ?? "Untitled Playlist",
          description: item.snippet?.description ?? undefined,
          thumbnailUrl:
            item.snippet?.thumbnails?.medium?.url ??
            item.snippet?.thumbnails?.default?.url,
          trackCount: item.contentDetails?.itemCount,
          url: `${this.webBaseUrl}/playlist?list=${item.id}`,
          isPublic: item.status?.privacyStatus === "public",
        });
      }

      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }

    return playlists;
  }

  private async fetchVideoDetailsBatch(
    auth: ProviderAuthContext,
    videoIds: string[]
  ): Promise<Map<string, YouTubeVideoDetail>> {
    const map = new Map<string, YouTubeVideoDetail>();
    if (videoIds.length === 0) return map;

    const { headers, keyParam } = buildAuth(auth);
    // Batch 50 IDs per call = only 1 YouTube quota unit per 50 videos!
    for (let i = 0; i < videoIds.length; i += 50) {
      const chunk = videoIds.slice(i, i + 50);
      const url = `${YT_API}/videos?part=snippet,contentDetails&id=${encodeURIComponent(
        chunk.join(",")
      )}${keyParam}`;

      const data = await fetchJsonWithRetry<{ items?: YouTubeVideoDetail[] }>(
        url,
        { headers },
        { provider: "youtube" }
      );

      for (const item of data.items ?? []) {
        map.set(item.id, item);
      }
    }

    return map;
  }

  async getPlaylist(
    auth: ProviderAuthContext,
    playlistId: string
  ): Promise<PlaylistWithTracks> {
    const { headers, keyParam } = buildAuth(auth);

    const metaRes = await fetchJsonWithRetry<{
      items?: Array<{
        id: string;
        snippet?: {
          title?: string;
          description?: string;
          thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
        };
        status?: { privacyStatus?: string };
      }>;
    }>(
      `${YT_API}/playlists?part=snippet,status&id=${encodeURIComponent(
        playlistId
      )}${keyParam}`,
      { headers },
      { provider: "youtube" }
    );

    const playlistMeta = metaRes.items?.[0];
    if (!playlistMeta) {
      throw new Error(
        "YouTube playlist not found or is private (connect your YouTube account to access private playlists)."
      );
    }

    const rawItems: Array<{
      videoId: string;
      title: string;
      channelTitle?: string;
      thumbnailUrl?: string;
    }> = [];

    let pageToken: string | undefined;
    while (rawItems.length < 1000) {
      const pageParam = pageToken
        ? `&pageToken=${encodeURIComponent(pageToken)}`
        : "";
      const url = `${YT_API}/playlistItems?part=snippet,contentDetails&maxResults=50&playlistId=${encodeURIComponent(
        playlistId
      )}${pageParam}${keyParam}`;

      const page = await fetchJsonWithRetry<{
        items?: Array<{
          snippet?: {
            title?: string;
            videoOwnerChannelTitle?: string;
            channelTitle?: string;
            resourceId?: { videoId?: string };
            thumbnails?: {
              medium?: { url?: string };
              default?: { url?: string };
            };
          };
          contentDetails?: { videoId?: string };
        }>;
        nextPageToken?: string;
      }>(url, { headers }, { provider: "youtube" });

      for (const item of page.items ?? []) {
        const videoId =
          item.contentDetails?.videoId ?? item.snippet?.resourceId?.videoId;
        if (!videoId) continue;
        rawItems.push({
          videoId,
          title: item.snippet?.title ?? "",
          channelTitle:
            item.snippet?.videoOwnerChannelTitle ?? item.snippet?.channelTitle,
          thumbnailUrl:
            item.snippet?.thumbnails?.medium?.url ??
            item.snippet?.thumbnails?.default?.url,
        });
      }

      if (!page.nextPageToken) break;
      pageToken = page.nextPageToken;
    }

    // Batch-enrich with duration + full video description (1 quota unit per 50 videos)
    const detailMap = await this.fetchVideoDetailsBatch(
      auth,
      rawItems.map((r) => r.videoId)
    );

    const tracks: CanonicalTrack[] = rawItems.map((item) => {
      const detail = detailMap.get(item.videoId);
      const title = detail?.snippet?.title ?? item.title;
      const channelTitle = detail?.snippet?.channelTitle ?? item.channelTitle;
      const description = detail?.snippet?.description;
      const isUnavailable =
        !detail ||
        title === "Deleted video" ||
        title === "Private video" ||
        title.trim().length === 0;
      const isTopicChannel = Boolean(
        channelTitle?.endsWith(" - Topic") ||
          description?.startsWith("Provided to YouTube by")
      );

      return {
        sourceProvider: this.id,
        sourceId: item.videoId,
        title,
        artists: channelTitle ? [channelTitle.replace(/ - Topic$/, "")] : [],
        durationMs: parseIsoDurationMs(detail?.contentDetails?.duration),
        thumbnailUrl:
          detail?.snippet?.thumbnails?.medium?.url ??
          item.thumbnailUrl ??
          detail?.snippet?.thumbnails?.default?.url,
        url: `${this.webBaseUrl}/watch?v=${item.videoId}`,
        unavailable: isUnavailable,
        rawMetadata: {
          channelTitle,
          description: description?.slice(0, 1200),
          isTopicChannel,
        },
      };
    });

    return {
      playlist: {
        provider: this.id,
        id: playlistMeta.id,
        name: playlistMeta.snippet?.title ?? `${this.displayName} Playlist`,
        description: playlistMeta.snippet?.description ?? undefined,
        thumbnailUrl:
          playlistMeta.snippet?.thumbnails?.medium?.url ??
          playlistMeta.snippet?.thumbnails?.default?.url,
        trackCount: tracks.length,
        url: `${this.webBaseUrl}/playlist?list=${playlistMeta.id}`,
        isPublic: playlistMeta.status?.privacyStatus === "public",
      },
      tracks,
    };
  }

  async searchTracks(
    auth: ProviderAuthContext,
    query: string,
    limit = 6
  ): Promise<CandidateTrack[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const { headers, keyParam } = buildAuth(auth);
    const maxResults = Math.min(Math.max(limit, 1), 10);
    const url = `${YT_API}/search?part=snippet&type=video&videoCategoryId=10&maxResults=${maxResults}&q=${encodeURIComponent(
      trimmed
    )}${keyParam}`;

    const data = await fetchJsonWithRetry<{
      items?: Array<{
        id?: { videoId?: string };
        snippet?: {
          title?: string;
          channelTitle?: string;
          thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
        };
      }>;
    }>(url, { headers }, { provider: "youtube" });

    const videoIds = (data.items ?? [])
      .map((i) => i.id?.videoId)
      .filter((id): id is string => Boolean(id));

    if (videoIds.length === 0) return [];

    // 1 quota unit to enrich all search candidates with duration + description
    const detailMap = await this.fetchVideoDetailsBatch(auth, videoIds);

    return (data.items ?? [])
      .filter((i): i is NonNullable<typeof i> & { id: { videoId: string } } =>
        Boolean(i.id?.videoId)
      )
      .map((item) => {
        const videoId = item.id.videoId;
        const detail = detailMap.get(videoId);
        const channelTitle =
          detail?.snippet?.channelTitle ?? item.snippet?.channelTitle ?? "";
        const isTopicChannel = Boolean(
          channelTitle.endsWith(" - Topic") ||
            detail?.snippet?.description?.startsWith("Provided to YouTube by")
        );

        return {
          provider: this.id,
          id: videoId,
          title: detail?.snippet?.title ?? item.snippet?.title ?? "",
          artists: channelTitle
            ? [channelTitle.replace(/ - Topic$/, "")]
            : [],
          durationMs: parseIsoDurationMs(detail?.contentDetails?.duration),
          thumbnailUrl:
            item.snippet?.thumbnails?.medium?.url ??
            item.snippet?.thumbnails?.default?.url,
          url: `${this.webBaseUrl}/watch?v=${videoId}`,
          channelTitle,
          isTopicChannel,
        };
      });
  }

  async createPlaylist(
    auth: ProviderAuthContext,
    meta: { name: string; description?: string; isPublic: boolean }
  ): Promise<{ id: string; url: string }> {
    const token = requireOAuthToken(auth);

    const created = await fetchJsonWithRetry<{ id: string }>(
      `${YT_API}/playlists?part=snippet,status`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          snippet: {
            title: meta.name.slice(0, 150),
            description: (meta.description ?? "Transferred with Youify").slice(
              0,
              5000
            ),
          },
          status: {
            privacyStatus: meta.isPublic ? "public" : "private",
          },
        }),
      },
      { provider: "youtube" }
    );

    return {
      id: created.id,
      url: `${this.webBaseUrl}/playlist?list=${created.id}`,
    };
  }

  async addTracks(
    auth: ProviderAuthContext,
    playlistId: string,
    items: WriteTrackItem[]
  ): Promise<WriteTrackResult[]> {
    const token = requireOAuthToken(auth);
    const results: WriteTrackResult[] = [];

    // YouTube requires sequential playlistItems.insert calls (parallel inserts trigger 409 conflicts)
    for (const item of items) {
      try {
        await fetchJsonWithRetry(
          `${YT_API}/playlistItems?part=snippet`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              snippet: {
                playlistId,
                resourceId: {
                  kind: "youtube#video",
                  videoId: item.targetId,
                },
              },
            }),
          },
          { provider: "youtube" }
        );
        results.push({ itemId: item.itemId, ok: true });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to insert video";
        results.push({ itemId: item.itemId, ok: false, error: msg });
      }
    }

    return results;
  }
}
