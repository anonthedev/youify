import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getOrCreateSessionUser } from "@/lib/session";
import { getServerEnv } from "@/lib/env";
import { generatePkcePair, generateState, signPayload } from "@/lib/crypto";
import {
  getOAuthProviderConfig,
  isSupportedOAuthProvider,
  OAUTH_TX_COOKIE,
  type OAuthTransaction,
} from "@/lib/oauth/providers";

function sanitizeReturnTo(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) {
    return "/app";
  }
  return raw;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> }
) {
  const { provider } = await context.params;
  if (!isSupportedOAuthProvider(provider)) {
    return NextResponse.json(
      { error: `Provider "${provider}" is not supported yet.` },
      { status: 400 }
    );
  }

  try {
    const config = getOAuthProviderConfig(provider);
    const userId = await getOrCreateSessionUser();
    const state = generateState();
    const { codeVerifier, codeChallenge } = generatePkcePair();
    const returnTo = sanitizeReturnTo(req.nextUrl.searchParams.get("returnTo"));

    const tx: OAuthTransaction = {
      state,
      codeVerifier,
      provider,
      userId,
      returnTo,
      exp: Date.now() + 10 * 60 * 1000,
    };

    const { SESSION_SECRET } = getServerEnv();
    const signedTx = signPayload(JSON.stringify(tx), SESSION_SECRET);
    const cookieStore = await cookies();
    cookieStore.set(OAUTH_TX_COOKIE, signedTx, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 600,
    });

    const params = new URLSearchParams({
      client_id: config.clientId,
      response_type: "code",
      redirect_uri: config.redirectUri,
      scope: config.scopes.join(" "),
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      ...(config.extraAuthParams ?? {}),
    });

    const query = params.toString().replace(/\+/g, "%20");
    return NextResponse.redirect(`${config.authorizeUrl}?${query}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "OAuth initialization failed";
    return NextResponse.redirect(
      new URL(`/app?error=${encodeURIComponent(msg)}`, req.url)
    );
  }
}
