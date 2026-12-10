import { ProviderId } from "@/db/schema";
import { getServerEnv } from "@/lib/env";

export const OAUTH_TX_COOKIE = "youify_oauth_tx";

export interface OAuthTransaction {
  state: string;
  codeVerifier: string;
  provider: "spotify" | "youtube";
  userId: string;
  returnTo: string;
  exp: number;
}

export interface OAuthProviderConfig {
  id: Extract<ProviderId, "spotify" | "youtube">;
  name: string;
  authorizeUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string[];
  extraAuthParams?: Record<string, string>;
  usesBasicAuthOnToken?: boolean;
}

export function getOAuthProviderConfig(
  provider: string
): OAuthProviderConfig {
  const env = getServerEnv();
  const baseUrl = env.APP_URL.replace(/\/$/, "");

  if (provider === "spotify") {
    if (!env.SPOTIFY_CLIENT_ID || !env.SPOTIFY_CLIENT_SECRET) {
      throw new Error("Spotify OAuth is not configured in server environment.");
    }
    return {
      id: "spotify",
      name: "Spotify",
      authorizeUrl: "https://accounts.spotify.com/authorize",
      tokenUrl: "https://accounts.spotify.com/api/token",
      clientId: env.SPOTIFY_CLIENT_ID,
      clientSecret: env.SPOTIFY_CLIENT_SECRET,
      redirectUri:
        env.SPOTIFY_REDIRECT_URI ??
        `${baseUrl}/api/auth/connect/spotify/callback`,
      scopes: [
        "playlist-read-private",
        "playlist-read-collaborative",
        "playlist-modify-private",
        "playlist-modify-public",
      ],
      extraAuthParams: {
        show_dialog: "true",
      },
      usesBasicAuthOnToken: true,
    };
  }

  if (provider === "youtube") {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      throw new Error("Google/YouTube OAuth is not configured in server environment.");
    }
    return {
      id: "youtube",
      name: "YouTube",
      authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
      tokenUrl: "https://oauth2.googleapis.com/token",
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      redirectUri:
        env.GOOGLE_REDIRECT_URI ??
        `${baseUrl}/api/auth/connect/youtube/callback`,
      scopes: [
        "openid",
        "profile",
        "email",
        "https://www.googleapis.com/auth/youtube.force-ssl",
      ],
      extraAuthParams: {
        access_type: "offline",
        prompt: "consent",
      },
      usesBasicAuthOnToken: false,
    };
  }

  throw new Error(`Unsupported OAuth provider: ${provider}`);
}

export function isSupportedOAuthProvider(
  provider: string
): provider is "spotify" | "youtube" {
  return provider === "spotify" || provider === "youtube";
}
