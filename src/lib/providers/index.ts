import type { ProviderId } from "@/db/schema";
import { SpotifyAdapter } from "./spotify";
import { YouTubeAdapter } from "./youtube";
import type { MusicProviderAdapter } from "./types";

const adapters: Partial<Record<ProviderId, MusicProviderAdapter>> = {
  spotify: new SpotifyAdapter(),
  youtube: new YouTubeAdapter("youtube"),
  youtube_music: new YouTubeAdapter("youtube_music"),
};

export function isYouTubeFamilyProvider(
  provider: ProviderId | string
): provider is "youtube" | "youtube_music" {
  return provider === "youtube" || provider === "youtube_music";
}

export function isFileProvider(
  provider: ProviderId | string
): provider is "csv" | "m3u" {
  return provider === "csv" || provider === "m3u";
}

export function toAuthProvider(
  provider: ProviderId | string
): "spotify" | "youtube" | null {
  if (provider === "spotify") return "spotify";
  if (provider === "youtube" || provider === "youtube_music") return "youtube";
  return null;
}

export function formatProviderName(provider: ProviderId | string): string {
  switch (provider) {
    case "spotify":
      return "Spotify";
    case "youtube":
      return "YouTube";
    case "youtube_music":
      return "YouTube Music";
    case "csv":
      return "CSV";
    case "m3u":
      return "M3U";
    default:
      return provider;
  }
}

export function getProviderAdapter(provider: ProviderId): MusicProviderAdapter {
  const adapter = adapters[provider];
  if (!adapter) {
    throw new Error(`Provider "${provider}" does not have a remote API adapter.`);
  }
  return adapter;
}

export * from "./types";
export { parseIsoDurationMs } from "./youtube";
