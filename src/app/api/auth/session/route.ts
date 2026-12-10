import { NextResponse } from "next/server";
import { clearSessionCookie, getSessionUserId } from "@/lib/session";
import { listConnectedProviders } from "@/lib/oauth/vault";

export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json({ userId: null, connections: [] });
  }

  const connections = await listConnectedProviders(userId);
  return NextResponse.json({ userId, connections });
}

export async function DELETE() {
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
