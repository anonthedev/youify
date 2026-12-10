import type { ProviderId } from "@/db/schema";
import { SpotifyAdapter } from "./spotify";
import { YouTubeAdapter } from "./youtube";
import type { MusicProviderAdapter } from "./types";

const adapters: Partial<Record<ProviderId, MusicProviderAdapter>> = {
  spotify: new SpotifyAdapter(),
  youtube: new YouTubeAdapter(),
};

export function getProviderAdapter(provider: ProviderId): MusicProviderAdapter {
  const adapter = adapters[provider];
  if (!adapter) {
    throw new Error(
      `Provider "${provider}" adapter is not registered yet (coming in Phase 4).`
    );
  }
  return adapter;
}

export * from "./types";
export { parseIsoDurationMs } from "./youtube";
