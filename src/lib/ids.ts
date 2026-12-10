import crypto from "crypto";

/**
 * Generates a time-ordered, URL-safe identifier (prefix_timestamp_random).
 * Time-prefixing keeps B-tree indexes compact in Postgres (avoids UUIDv4 fragmentation).
 */
export function createSortableId(prefix: "usr" | "trf"): string {
  const ts = Date.now().toString(36).padStart(9, "0");
  const rand = crypto.randomBytes(8).toString("hex");
  return `${prefix}_${ts}_${rand}`;
}
