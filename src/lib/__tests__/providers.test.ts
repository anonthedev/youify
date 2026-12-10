import { describe, expect, it } from "vitest";
import {
  formatProviderName,
  getProviderAdapter,
  isFileProvider,
  isYouTubeFamilyProvider,
  toAuthProvider,
} from "@/lib/providers";
import { SpotifyAdapter } from "@/lib/providers/spotify";
import { YouTubeAdapter, parseIsoDurationMs } from "@/lib/providers/youtube";

describe("provider URL and duration parsers", () => {
  const spotify = new SpotifyAdapter();
  const youtube = new YouTubeAdapter("youtube");
  const ytMusic = new YouTubeAdapter("youtube_music");

  it("registers YouTube Music adapter and maps auth helpers", () => {
    expect(getProviderAdapter("youtube_music").displayName).toBe(
      "YouTube Music"
    );
    expect(ytMusic.id).toBe("youtube_music");
    expect(toAuthProvider("youtube_music")).toBe("youtube");
    expect(toAuthProvider("csv")).toBeNull();
    expect(toAuthProvider("m3u")).toBeNull();
    expect(isYouTubeFamilyProvider("youtube_music")).toBe(true);
    expect(isFileProvider("csv")).toBe(true);
    expect(isFileProvider("m3u")).toBe(true);
    expect(formatProviderName("youtube_music")).toBe("YouTube Music");
  });

  it("parses Spotify playlist URLs, URIs, and raw IDs", () => {
    expect(
      spotify.parsePlaylistUrl(
        "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abcdef12345"
      )
    ).toBe("37i9dQZF1DXcBWIGoYBM5M");
    expect(
      spotify.parsePlaylistUrl(
        "https://open.spotify.com/intl-en/playlist/37i9dQZF1DXcBWIGoYBM5M"
      )
    ).toBe("37i9dQZF1DXcBWIGoYBM5M");
    expect(
      spotify.parsePlaylistUrl("spotify:playlist:37i9dQZF1DXcBWIGoYBM5M")
    ).toBe("37i9dQZF1DXcBWIGoYBM5M");
    expect(spotify.parsePlaylistUrl("https://youtube.com/playlist?list=PL123")).toBeNull();
  });

  it("parses YouTube and YouTube Music playlist URLs with extra params", () => {
    expect(
      youtube.parsePlaylistUrl(
        "https://www.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI&si=xyz123"
      )
    ).toBe("PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI");
    expect(
      youtube.parsePlaylistUrl(
        "https://music.youtube.com/playlist?list=OLAK5uy_k1234567890abcd"
      )
    ).toBe("OLAK5uy_k1234567890abcd");
    expect(
      youtube.parsePlaylistUrl(
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890abcdef&index=2"
      )
    ).toBe("PL1234567890abcdef");
  });

  it("parses ISO-8601 YouTube durations into milliseconds", () => {
    expect(parseIsoDurationMs("PT4M18S")).toBe(258_000);
    expect(parseIsoDurationMs("PT1H2M5S")).toBe(3_725_000);
    expect(parseIsoDurationMs("PT45S")).toBe(45_000);
    expect(parseIsoDurationMs(undefined)).toBeUndefined();
  });
});
