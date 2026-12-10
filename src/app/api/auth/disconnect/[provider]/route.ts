import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { isSupportedOAuthProvider } from "@/lib/oauth/providers";
import { disconnectProvider } from "@/lib/oauth/vault";

export async function POST(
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

  await disconnectProvider(userId, provider);
  return NextResponse.json({ ok: true });
}
