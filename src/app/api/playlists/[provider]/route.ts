import { NextResponse } from "next/server";
import type { ProviderId } from "@/db/schema";
import { getSessionUserId } from "@/lib/session";
import { getValidAccessToken } from "@/lib/oauth/vault";
import { getProviderAdapter, toAuthProvider } from "@/lib/providers";

const LISTABLE_PROVIDERS = new Set<ProviderId>([
  "spotify",
  "youtube",
  "youtube_music",
]);

export async function GET(
  _req: Request,
  context: { params: Promise<{ provider: string }> }
) {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { provider } = await context.params;
  if (!LISTABLE_PROVIDERS.has(provider as ProviderId) || !toAuthProvider(provider)) {
    return NextResponse.json({ error: "Unsupported provider" }, { status: 400 });
  }

  const typedProvider = provider as ProviderId;

  try {
    const auth = await getValidAccessToken(userId, typedProvider);
    const adapter = getProviderAdapter(typedProvider);
    const playlists = await adapter.listUserPlaylists(auth);
    return NextResponse.json({ playlists });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Failed to load playlists";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
