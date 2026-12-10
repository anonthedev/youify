import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { isSupportedOAuthProvider } from "@/lib/oauth/providers";
import { getValidAccessToken } from "@/lib/oauth/vault";
import { getProviderAdapter } from "@/lib/providers";

export async function GET(
  _req: Request,
  context: { params: Promise<{ provider: string }> }
) {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { provider } = await context.params;
  if (!isSupportedOAuthProvider(provider)) {
    return NextResponse.json({ error: "Unsupported provider" }, { status: 400 });
  }

  try {
    const auth = await getValidAccessToken(userId, provider);
    const adapter = getProviderAdapter(provider);
    const playlists = await adapter.listUserPlaylists(auth);
    return NextResponse.json({ playlists });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Failed to load playlists";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
