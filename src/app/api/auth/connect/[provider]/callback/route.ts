import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db, users } from "@/db";
import { getServerEnv } from "@/lib/env";
import { verifySignedPayload } from "@/lib/crypto";
import {
  getOAuthProviderConfig,
  isSupportedOAuthProvider,
  OAUTH_TX_COOKIE,
  type OAuthTransaction,
} from "@/lib/oauth/providers";
import { saveProviderConnection } from "@/lib/oauth/vault";

function redirectWithStatus(baseUrl: string, returnTo: string, params: Record<string, string>) {
  const url = new URL(returnTo, baseUrl);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  return NextResponse.redirect(url);
}

async function fetchProviderProfile(
  provider: "spotify" | "youtube",
  accessToken: string
): Promise<{
  accountId: string;
  displayName: string | null;
  email: string | null;
  avatarUrl: string | null;
  extraMeta: Record<string, unknown>;
}> {
  if (provider === "spotify") {
    const res = await fetch("https://api.spotify.com/v1/me", {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch Spotify profile (HTTP ${res.status})`);
    }
    const data = (await res.json()) as {
      id: string;
      display_name?: string;
      email?: string;
      country?: string;
      product?: string;
      images?: Array<{ url: string }>;
    };
    return {
      accountId: data.id,
      displayName: data.display_name ?? data.id,
      email: data.email ?? null,
      avatarUrl: data.images?.[0]?.url ?? null,
      extraMeta: {
        country: data.country ?? null,
        product: data.product ?? null,
      },
    };
  }

  // Google / YouTube profile
  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Google profile (HTTP ${res.status})`);
  }
  const data = (await res.json()) as {
    sub: string;
    name?: string;
    email?: string;
    picture?: string;
  };
  return {
    accountId: data.sub,
    displayName: data.name ?? data.email ?? data.sub,
    email: data.email ?? null,
    avatarUrl: data.picture ?? null,
    extraMeta: {},
  };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> }
) {
  const { provider } = await context.params;
  const env = getServerEnv();
  const baseUrl = env.APP_URL;

  const cookieStore = await cookies();
  const rawTx = cookieStore.get(OAUTH_TX_COOKIE)?.value;
  // Always clear the one-time OAuth transaction cookie immediately
  cookieStore.delete(OAUTH_TX_COOKIE);

  if (!isSupportedOAuthProvider(provider)) {
    return redirectWithStatus(baseUrl, "/app", {
      error: "Unsupported provider.",
    });
  }

  const oauthError = req.nextUrl.searchParams.get("error");
  const oauthErrorDesc = req.nextUrl.searchParams.get("error_description");
  if (oauthError) {
    const detail = oauthErrorDesc ? `${oauthError}: ${oauthErrorDesc}` : oauthError;
    return redirectWithStatus(baseUrl, "/app", {
      error: `${provider} authorization failed (${detail}).`,
    });
  }

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");

  if (!rawTx || !code || !state) {
    return redirectWithStatus(baseUrl, "/app", {
      error: "Missing OAuth state or authorization code. Please try again.",
    });
  }

  const verified = verifySignedPayload(rawTx, env.SESSION_SECRET);
  if (!verified) {
    return redirectWithStatus(baseUrl, "/app", {
      error: "Invalid OAuth state signature.",
    });
  }

  let tx: OAuthTransaction;
  try {
    tx = JSON.parse(verified) as OAuthTransaction;
  } catch {
    return redirectWithStatus(baseUrl, "/app", {
      error: "Corrupted OAuth state payload.",
    });
  }

  const stateBuf = Buffer.from(state);
  const expectedStateBuf = Buffer.from(tx.state);
  if (
    tx.provider !== provider ||
    tx.exp < Date.now() ||
    stateBuf.length !== expectedStateBuf.length ||
    !crypto.timingSafeEqual(stateBuf, expectedStateBuf)
  ) {
    return redirectWithStatus(baseUrl, "/app", {
      error: "OAuth state verification failed or expired. Please try again.",
    });
  }

  try {
    const config = getOAuthProviderConfig(provider);
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: config.redirectUri,
      code_verifier: tx.codeVerifier,
    });

    const headers: Record<string, string> = {
      "Content-Type": "application/x-www-form-urlencoded",
    };

    if (config.usesBasicAuthOnToken) {
      const basic = Buffer.from(
        `${config.clientId}:${config.clientSecret}`
      ).toString("base64");
      headers.Authorization = `Basic ${basic}`;
    } else {
      body.set("client_id", config.clientId);
      body.set("client_secret", config.clientSecret);
    }

    const tokenResp = await fetch(config.tokenUrl, {
      method: "POST",
      headers,
      body,
      cache: "no-store",
    });

    if (!tokenResp.ok) {
      const text = await tokenResp.text().catch(() => "");
      throw new Error(
        `Token exchange failed for ${provider} (HTTP ${tokenResp.status}): ${text.slice(0, 180)}`
      );
    }

    const tokens = (await tokenResp.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };

    const profile = await fetchProviderProfile(provider, tokens.access_token);

    await saveProviderConnection({
      userId: tx.userId,
      provider,
      providerAccountId: profile.accountId,
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token ?? null,
      expiresInSeconds: tokens.expires_in ?? 3600,
      scopes: tokens.scope ?? config.scopes.join(" "),
      extraMeta: profile.extraMeta,
    });

    if (profile.email || profile.displayName) {
      await db
        .update(users)
        .set({
          email: profile.email ?? undefined,
          displayName: profile.displayName ?? undefined,
          updatedAt: new Date(),
        })
        .where(eq(users.id, tx.userId));
    }

    return redirectWithStatus(baseUrl, tx.returnTo, {
      connected: provider,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "OAuth callback failed.";
    return redirectWithStatus(baseUrl, tx.returnTo, {
      error: msg,
    });
  }
}
