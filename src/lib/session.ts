import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db, users } from "@/db";
import { getServerEnv } from "@/lib/env";
import { signPayload, verifySignedPayload } from "@/lib/crypto";
import { createSortableId } from "@/lib/ids";

export const SESSION_COOKIE_NAME = "youify_sid";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

interface SessionPayload {
  uid: string;
  iat: number;
}

export async function getSessionUserId(): Promise<string | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) return null;

  const { SESSION_SECRET } = getServerEnv();
  const verified = verifySignedPayload(raw, SESSION_SECRET);
  if (!verified) return null;

  try {
    const parsed = JSON.parse(verified) as SessionPayload;
    if (!parsed?.uid || typeof parsed.uid !== "string") return null;

    const existing = await db.query.users.findFirst({
      where: eq(users.id, parsed.uid),
      columns: { id: true },
    });
    return existing ? existing.id : null;
  } catch {
    return null;
  }
}

export async function getOrCreateSessionUser(): Promise<string> {
  const existing = await getSessionUserId();
  if (existing) return existing;

  const userId = createSortableId("usr");
  await db.insert(users).values({ id: userId });

  const { SESSION_SECRET } = getServerEnv();
  const signed = signPayload(
    JSON.stringify({ uid: userId, iat: Date.now() } satisfies SessionPayload),
    SESSION_SECRET
  );

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, signed, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });

  return userId;
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}
