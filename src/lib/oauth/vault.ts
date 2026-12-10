import { and, eq } from "drizzle-orm";
import { db, providerConnections, ProviderId } from "@/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { getServerEnv } from "@/lib/env";
import { getOAuthProviderConfig, isSupportedOAuthProvider } from "./providers";
import { toAuthProvider } from "@/lib/providers";

const EXPIRY_BUFFER_MS = 90_000;

export interface SaveConnectionInput {
  userId: string;
  provider: ProviderId;
  providerAccountId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  accessToken: string;
  refreshToken?: string | null;
  expiresInSeconds?: number | null;
  scopes?: string | null;
  extraMeta?: Record<string, unknown>;
}

export interface SafeProviderConnection {
  provider: ProviderId;
  providerAccountId: string;
  displayName: string | null;
  avatarUrl: string | null;
  connectedAt: string;
  hasRefreshToken: boolean;
}

export async function saveProviderConnection(
  input: SaveConnectionInput
): Promise<void> {
  const { TOKEN_ENCRYPTION_KEY } = getServerEnv();
  const accessTokenEnc = encryptSecret(input.accessToken, TOKEN_ENCRYPTION_KEY);
  const refreshTokenEnc = input.refreshToken
    ? encryptSecret(input.refreshToken, TOKEN_ENCRYPTION_KEY)
    : undefined;

  const expiresAt = input.expiresInSeconds
    ? new Date(Date.now() + input.expiresInSeconds * 1000)
    : null;

  const existing = await db.query.providerConnections.findFirst({
    where: and(
      eq(providerConnections.userId, input.userId),
      eq(providerConnections.provider, input.provider)
    ),
  });

  if (existing) {
    await db
      .update(providerConnections)
      .set({
        providerAccountId: input.providerAccountId,
        displayName: input.displayName ?? existing.displayName,
        avatarUrl: input.avatarUrl ?? existing.avatarUrl,
        accessTokenEnc,
        refreshTokenEnc: refreshTokenEnc ?? existing.refreshTokenEnc,
        expiresAt,
        scopes: input.scopes ?? existing.scopes,
        extraMeta: input.extraMeta ?? existing.extraMeta ?? {},
        updatedAt: new Date(),
      })
      .where(eq(providerConnections.id, existing.id));
  } else {
    await db.insert(providerConnections).values({
      userId: input.userId,
      provider: input.provider,
      providerAccountId: input.providerAccountId,
      displayName: input.displayName ?? null,
      avatarUrl: input.avatarUrl ?? null,
      accessTokenEnc,
      refreshTokenEnc: refreshTokenEnc ?? null,
      expiresAt,
      scopes: input.scopes ?? null,
      extraMeta: input.extraMeta ?? {},
    });
  }
}

export async function listConnectedProviders(
  userId: string
): Promise<SafeProviderConnection[]> {
  const rows = await db.query.providerConnections.findMany({
    where: eq(providerConnections.userId, userId),
  });

  return rows.map((row) => ({
    provider: row.provider,
    providerAccountId: row.providerAccountId,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl,
    connectedAt: row.updatedAt.toISOString(),
    hasRefreshToken: Boolean(row.refreshTokenEnc),
  }));
}

export async function disconnectProvider(
  userId: string,
  provider: ProviderId
): Promise<void> {
  await db
    .delete(providerConnections)
    .where(
      and(
        eq(providerConnections.userId, userId),
        eq(providerConnections.provider, provider)
      )
    );
}

export async function getValidAccessToken(
  userId: string,
  provider: ProviderId
): Promise<{ accessToken: string; providerAccountId: string; extraMeta: Record<string, unknown> }> {
  const authProvider = toAuthProvider(provider);
  if (!authProvider) {
    throw new Error(`Provider "${provider}" does not use OAuth tokens.`);
  }

  const conn = await db.query.providerConnections.findFirst({
    where: and(
      eq(providerConnections.userId, userId),
      eq(providerConnections.provider, authProvider)
    ),
  });

  if (!conn) {
    throw new Error(`Provider "${provider}" is not connected for this user.`);
  }

  const { TOKEN_ENCRYPTION_KEY } = getServerEnv();
  const isStillValid =
    !conn.expiresAt || conn.expiresAt.getTime() > Date.now() + EXPIRY_BUFFER_MS;

  if (isStillValid) {
    return {
      accessToken: decryptSecret(conn.accessTokenEnc, TOKEN_ENCRYPTION_KEY),
      providerAccountId: conn.providerAccountId,
      extraMeta: (conn.extraMeta ?? {}) as Record<string, unknown>,
    };
  }

  if (!conn.refreshTokenEnc || !isSupportedOAuthProvider(authProvider)) {
    throw new Error(
      `Access token for "${provider}" expired and cannot be refreshed. Please reconnect ${authProvider}.`
    );
  }

  const config = getOAuthProviderConfig(authProvider);
  const refreshToken = decryptSecret(conn.refreshTokenEnc, TOKEN_ENCRYPTION_KEY);

  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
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

  const resp = await fetch(config.tokenUrl, {
    method: "POST",
    headers,
    body,
    cache: "no-store",
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(
      `Failed to refresh ${provider} token (HTTP ${resp.status}). Please reconnect ${provider}. ${errText.slice(0, 200)}`
    );
  }

  const data = (await resp.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };

  const nextExpiresAt = data.expires_in
    ? new Date(Date.now() + data.expires_in * 1000)
    : null;

  await db
    .update(providerConnections)
    .set({
      accessTokenEnc: encryptSecret(data.access_token, TOKEN_ENCRYPTION_KEY),
      refreshTokenEnc: data.refresh_token
        ? encryptSecret(data.refresh_token, TOKEN_ENCRYPTION_KEY)
        : conn.refreshTokenEnc,
      expiresAt: nextExpiresAt,
      scopes: data.scope ?? conn.scopes,
      updatedAt: new Date(),
    })
    .where(eq(providerConnections.id, conn.id));

  return {
    accessToken: data.access_token,
    providerAccountId: conn.providerAccountId,
    extraMeta: (conn.extraMeta ?? {}) as Record<string, unknown>,
  };
}
