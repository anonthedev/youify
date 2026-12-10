import type { NormalizedTrackMeta } from "@/db/schema";

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

/**
 * Normalizes track/artist/album strings for comparison:
 * strips diacritics, "(From ...)" soundtrack tags, remaster tags, and punctuation.
 */
export function normalizeForCompare(input: string): string {
  return decodeHtmlEntities(input)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\(from\s+["'“”]?[^)]+["'“”]?\)/gi, " ")
    .replace(/\[from\s+["'“”]?[^\]]+["'“”]?\]/gi, " ")
    .replace(
      /\b(remastered|remaster|original\s+motion\s+picture\s+soundtrack|soundtrack|motion\s+picture|ost|bonus\s+track|radio\s+edit|album\s+version|feat\.?|ft\.?|featuring)\b/gi,
      " "
    )
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9\u0900-\u097f\u0980-\u0d7f\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Collapses common Romanized Hindi / Urdu (Hinglish) spelling variations so
 * e.g. "Mohd. Rafi" ~ "Mohammed Rafi", "Pyaar" ~ "Pyar", "Bheegi" ~ "Bhigi",
 * "Deewana" ~ "Diwana", "Aayegi" ~ "Ayegi", "Tumhein" ~ "Tumhe".
 */
export function phoneticHinglish(input: string): string {
  const norm = normalizeForCompare(input);
  if (!norm) return "";

  return norm
    .replace(/\bmohd\b|\bmohammed\b|\bmuhammad\b|\bmohammad\b/g, "mohamad")
    .replace(/\br\s+d\b/g, "rd")
    .replace(/\bs\s+d\b/g, "sd")
    .replace(/\bo\s+p\b/g, "op")
    .replace(/\ba\s+r\b/g, "ar")
    .replace(/\bs\s+p\b/g, "sp")
    .replace(/\bji\b/g, "")
    .replace(/ph/g, "f")
    .replace(/w/g, "v")
    .replace(/z/g, "j")
    .replace(/q/g, "k")
    .replace(/aa+/g, "a")
    .replace(/ee+|ii+/g, "i")
    .replace(/oo+|uu+/g, "u")
    .replace(/ei|ey/g, "e")
    .replace(/ai|ay/g, "e")
    .replace(/au|ou|ow/g, "o")
    .replace(/chh/g, "ch")
    .replace(/([bcdfgklmnpqrstv])h/g, "$1")
    .replace(/([a-z])\1+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function detectVersion(text: string): NormalizedTrackMeta["version"] {
  const lower = decodeHtmlEntities(text).toLowerCase();
  if (/\b(lo[\s-]?fi|lofi)\b/.test(lower)) return "lofi";
  if (/\b(slowed|sped[\s-]?up|nightcore|reverb)\b/.test(lower)) return "sped_up";
  if (/\b(karaoke|instrumental|minus\s+one)\b/.test(lower))
    return "instrumental";
  if (/\b(unplugged)\b/.test(lower)) return "unplugged";
  if (/\b(acoustic)\b/.test(lower)) return "acoustic";
  if (/\b(reprise)\b/.test(lower)) return "reprise";
  if (/\b(remix|dj\s+\w+|club\s+mix|mashup|bootleg|trap\s+mix)\b/.test(lower))
    return "remix";
  if (/\b(cover|tribute|rendition|sung\s+by\s+fan)\b/.test(lower))
    return "cover";
  if (/\b(live\s+(at|in|from|performance|concert|session)|mtv\s+unplugged)\b/.test(lower))
    return "live";
  return "original";
}

export function jaroWinkler(s1: string, s2: string): number {
  if (s1 === s2) return 1;
  if (!s1.length || !s2.length) return 0;

  const matchWindow = Math.max(0, Math.floor(Math.max(s1.length, s2.length) / 2) - 1);
  const s1Matches = new Array<boolean>(s1.length).fill(false);
  const s2Matches = new Array<boolean>(s2.length).fill(false);

  let matches = 0;
  for (let i = 0; i < s1.length; i++) {
    const start = Math.max(0, i - matchWindow);
    const end = Math.min(i + matchWindow + 1, s2.length);
    for (let j = start; j < end; j++) {
      if (s2Matches[j] || s1[i] !== s2[j]) continue;
      s1Matches[i] = true;
      s2Matches[j] = true;
      matches++;
      break;
    }
  }

  if (matches === 0) return 0;

  let t = 0;
  let k = 0;
  for (let i = 0; i < s1.length; i++) {
    if (!s1Matches[i]) continue;
    while (!s2Matches[k]) k++;
    if (s1[i] !== s2[k]) t++;
    k++;
  }
  t /= 2;

  const jaro =
    (matches / s1.length + matches / s2.length + (matches - t) / matches) / 3;

  let prefix = 0;
  for (let i = 0; i < Math.min(4, s1.length, s2.length); i++) {
    if (s1[i] === s2[i]) prefix++;
    else break;
  }

  return jaro + prefix * 0.1 * (1 - jaro);
}

export function tokenSetSimilarity(a: string, b: string): number {
  const aTokens = new Set(a.split(" ").filter(Boolean));
  const bTokens = new Set(b.split(" ").filter(Boolean));
  if (aTokens.size === 0 || bTokens.size === 0) return 0;

  let intersection = 0;
  for (const tok of aTokens) {
    if (bTokens.has(tok)) intersection++;
  }

  const dice = (2 * intersection) / (aTokens.size + bTokens.size);
  const containment = intersection / Math.min(aTokens.size, bTokens.size);
  // Reward containment slightly when one side has subtitle words ("Lag Ja Gale" vs "Lag Ja Gale Se Phir")
  return dice * 0.65 + containment * 0.35;
}

/**
 * Combined 0..1 similarity scoring that blends exact normalized match,
 * token-set overlap, Jaro-Winkler, and Hinglish phonetic similarity.
 */
export function combinedStringSimilarity(rawA: string, rawB: string): number {
  const a = normalizeForCompare(rawA);
  const b = normalizeForCompare(rawB);
  if (!a || !b) return 0;
  if (a === b) return 1;

  const exactSim = Math.max(
    tokenSetSimilarity(a, b),
    jaroWinkler(a, b) * 0.92
  );

  const phA = phoneticHinglish(a);
  const phB = phoneticHinglish(b);
  const phSim =
    phA && phB
      ? phA === phB
        ? 0.98
        : Math.max(tokenSetSimilarity(phA, phB), jaroWinkler(phA, phB) * 0.9) *
          0.95
      : 0;

  return Math.min(1, Math.max(exactSim, phSim));
}
