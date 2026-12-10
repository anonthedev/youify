import type { CanonicalTrack } from "@/lib/providers/types";

export const MAX_IMPORT_TRACKS = 1000;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024; // 2 MB

export interface ParsedPlaylistFile {
  name: string;
  format: "csv" | "m3u";
  tracks: CanonicalTrack[];
  truncated: boolean;
}

export interface ExportableTrack {
  position: number;
  title: string;
  artists: string[];
  album?: string | null;
  durationMs?: number | null;
  isrc?: string | null;
  url?: string | null;
}

const ISRC_REGEX = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/;

function stripBom(input: string): string {
  return input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
}

function cleanFallbackName(fallbackName?: string, defaultName = "Imported Playlist"): string {
  if (!fallbackName) return defaultName;
  const base = fallbackName
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.(csv|m3u8?|txt)$/i, "")
    .trim();
  return base && base.length > 0 ? base.slice(0, 150) : defaultName;
}

function normalizeIsrc(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().toUpperCase().replace(/[\s-]+/g, "");
  return ISRC_REGEX.test(cleaned) ? cleaned : undefined;
}

function parseDurationToMs(raw?: string, headerHint = ""): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  // hh:mm:ss or mm:ss
  if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(trimmed)) {
    const parts = trimmed.split(":").map(Number);
    if (parts.some((n) => !Number.isFinite(n))) return undefined;
    if (parts.length === 3) {
      const sec = parts[0] * 3600 + parts[1] * 60 + parts[2];
      return sec > 0 ? sec * 1000 : undefined;
    }
    const sec = parts[0] * 60 + parts[1];
    return sec > 0 ? sec * 1000 : undefined;
  }

  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) return undefined;

  const lowerHint = headerHint.toLowerCase();
  if (lowerHint.includes("ms") || lowerHint.includes("millis")) {
    return Math.round(num);
  }
  if (lowerHint.includes("sec") || lowerHint.includes("(s)")) {
    return Math.round(num * 1000);
  }
  // Heuristic: values >= 10,000 are almost certainly milliseconds (10s in ms)
  return num >= 10_000 ? Math.round(num) : Math.round(num * 1000);
}

function splitArtists(raw?: string): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  // Exportify uses ";" for multiple artists; others use ","
  const delimiter = trimmed.includes(";") ? ";" : ",";
  return trimmed
    .split(delimiter)
    .map((a) => a.trim())
    .filter((a) => a.length > 0);
}

function stripWrappingQuotes(str: string): string {
  const trimmed = str.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function stripAudioExtension(str: string): string {
  return str
    .replace(/\.(mp3|flac|m4a|wav|ogg|aac|opus|wma|alac|aiff|webm|mp4)$/i, "")
    .trim();
}

function splitArtistTitle(raw: string): { title: string; artists: string[] } {
  const cleaned = stripAudioExtension(raw.trim());
  // Match standard "Artist - Title" (or "Artist.- Title") separators
  const match = cleaned.match(/^(.+?)(?:\s+[-–—]\s+|\.-\s+)(.+)$/);
  if (match) {
    const left = stripWrappingQuotes(match[1]);
    const right = stripWrappingQuotes(match[2]);
    if (left.length > 0 && right.length > 0) {
      return {
        artists: splitArtists(left).map(stripWrappingQuotes),
        title: right,
      };
    }
  }
  return { title: stripWrappingQuotes(cleaned), artists: [] };
}

function detectCsvDelimiter(text: string): "," | ";" | "\t" {
  const firstLine =
    text
      .split(/\r?\n/)
      .find((line) => line.trim().length > 0) ?? "";

  let commas = 0;
  let semis = 0;
  let tabs = 0;
  let inQuotes = false;

  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ",") commas++;
      else if (ch === ";") semis++;
      else if (ch === "\t") tabs++;
    }
  }

  if (tabs > commas && tabs >= semis) return "\t";
  if (semis > commas && semis > 0) return ";";
  return ",";
}

/**
 * RFC-4180 compliant CSV parser supporting quoted fields, escaped quotes, and multiline cells.
 */
export function parseCsvRows(input: string, delimiter: "," | ";" | "\t" = ","): string[][] {
  const text = stripBom(input);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") i++;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }

  return rows;
}

interface CsvColumnMap {
  title: number;
  artist: number;
  album: number;
  duration: number;
  durationHeader: string;
  isrc: number;
  url: number;
  hasHeader: boolean;
}

function detectCsvColumns(firstRow: string[]): CsvColumnMap {
  const normalized = firstRow.map((h) =>
    h
      .toLowerCase()
      .replace(/[^a-z0-9()\s_]/g, "")
      .replace(/\s+/g, " ")
      .trim()
  );

  const findIndex = (candidates: string[], exactFirst = true): number => {
    if (exactFirst) {
      for (const c of candidates) {
        const idx = normalized.indexOf(c);
        if (idx !== -1) return idx;
      }
    }
    for (const c of candidates) {
      const idx = normalized.findIndex((h) => h.includes(c));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const title = findIndex([
    "track name",
    "song name",
    "title",
    "track",
    "song",
    "name",
  ]);
  const artist = findIndex([
    "artist name(s)",
    "artist names",
    "artist name",
    "artists",
    "artist",
    "singer",
    "singers",
    "performer",
    "creator",
  ]);
  const album = findIndex([
    "album name",
    "album",
    "film",
    "movie",
    "release",
  ]);
  const duration = findIndex([
    "duration (ms)",
    "track duration (ms)",
    "duration_ms",
    "duration ms",
    "duration (s)",
    "duration_sec",
    "duration",
    "length",
    "time",
  ]);
  const isrc = findIndex(["isrc", "isrc code", "isrc_code"]);
  const url = findIndex([
    "track url",
    "spotify url",
    "youtube url",
    "url",
    "link",
    "track uri",
    "uri",
  ]);

  const hasHeader = title !== -1 || artist !== -1 || isrc !== -1;

  if (!hasHeader) {
    return {
      title: 0,
      artist: firstRow.length >= 2 ? 1 : -1,
      album: firstRow.length >= 3 ? 2 : -1,
      duration: -1,
      durationHeader: "",
      isrc: -1,
      url: -1,
      hasHeader: false,
    };
  }

  return {
    title: title !== -1 ? title : 0,
    artist,
    album,
    duration,
    durationHeader: duration !== -1 ? firstRow[duration] ?? "" : "",
    isrc,
    url,
    hasHeader: true,
  };
}

export function parseCsvPlaylist(
  content: string,
  fallbackName?: string
): ParsedPlaylistFile {
  const delimiter = detectCsvDelimiter(content);
  const rows = parseCsvRows(content, delimiter);
  if (rows.length === 0) {
    return {
      name: cleanFallbackName(fallbackName, "CSV Playlist"),
      format: "csv",
      tracks: [],
      truncated: false,
    };
  }

  const cols = detectCsvColumns(rows[0]);
  const dataRows = cols.hasHeader ? rows.slice(1) : rows;
  const tracks: CanonicalTrack[] = [];
  let truncated = false;

  for (let i = 0; i < dataRows.length; i++) {
    if (tracks.length >= MAX_IMPORT_TRACKS) {
      truncated = true;
      break;
    }

    const row = dataRows[i];
    const rawTitle = (row[cols.title] ?? "").trim();
    const rawArtist = cols.artist !== -1 ? (row[cols.artist] ?? "").trim() : "";
    const rawAlbum = cols.album !== -1 ? (row[cols.album] ?? "").trim() : "";
    const rawDuration =
      cols.duration !== -1 ? (row[cols.duration] ?? "").trim() : "";
    const rawIsrc = cols.isrc !== -1 ? (row[cols.isrc] ?? "").trim() : "";
    const rawUrl = cols.url !== -1 ? (row[cols.url] ?? "").trim() : "";

    if (!rawTitle && !rawArtist) continue;

    let title = rawTitle;
    let artists = splitArtists(rawArtist);

    // If artist column is empty, attempt "Artist - Title" split on single-column lines
    if (artists.length === 0 && rawTitle) {
      const split = splitArtistTitle(rawTitle);
      title = split.title;
      artists = split.artists;
    }

    if (!title) continue;

    tracks.push({
      sourceProvider: "csv",
      sourceId: `csv:${tracks.length + 1}`,
      title,
      artists,
      album: rawAlbum || undefined,
      durationMs: parseDurationToMs(rawDuration, cols.durationHeader),
      isrc: normalizeIsrc(rawIsrc),
      url: rawUrl.startsWith("http") ? rawUrl : undefined,
    });
  }

  return {
    name: cleanFallbackName(fallbackName, "CSV Playlist"),
    format: "csv",
    tracks,
    truncated,
  };
}

function titleFromMediaPath(pathOrUrl: string): { title: string; artists: string[] } {
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return { title: "", artists: [] };

  // Avoid turning plain HTTP URLs with no meaningful filename into garbage
  let segment = trimmed;
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      segment = decodeURIComponent(parsed.pathname.split("/").pop() ?? "");
    }
  } catch {
    // Fall back to raw path handling
  }

  const filename = segment
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.(mp3|flac|m4a|wav|ogg|aac|opus|wma|alac|aiff|webm|mp4)$/i, "")
    .trim() ?? "";

  if (!filename) return { title: "", artists: [] };

  // Strip leading track numbers like "01. ", "01 - ", "1) "
  let cleaned = filename.replace(/^\d{1,3}\s*(?:[.)]|[-–—])\s*/, "").trim();
  if (!cleaned.includes(" ") && cleaned.includes("_")) {
    cleaned = cleaned.replace(/_/g, " ");
  }

  return splitArtistTitle(cleaned);
}

export function parseM3uPlaylist(
  content: string,
  fallbackName?: string
): ParsedPlaylistFile {
  const lines = stripBom(content).split(/\r?\n/);
  let playlistName = cleanFallbackName(fallbackName, "M3U Playlist");
  const tracks: CanonicalTrack[] = [];
  let truncated = false;

  let pendingDurationMs: number | undefined;
  let pendingLabel: string | undefined;
  let pendingArtist: string | undefined;
  let pendingAlbum: string | undefined;

  const flushTrack = (location?: string) => {
    if (tracks.length >= MAX_IMPORT_TRACKS) {
      truncated = true;
      return;
    }

    let title = "";
    let artists: string[] = [];

    if (pendingLabel && pendingLabel.trim().length > 0) {
      const parsed = splitArtistTitle(pendingLabel);
      title = parsed.title;
      artists = parsed.artists;
    } else if (location) {
      const parsed = titleFromMediaPath(location);
      title = parsed.title;
      artists = parsed.artists;
    }

    if (pendingArtist && artists.length === 0) {
      artists = splitArtists(pendingArtist);
    }

    if (title.trim().length > 0) {
      tracks.push({
        sourceProvider: "m3u",
        sourceId: `m3u:${tracks.length + 1}`,
        title: title.trim(),
        artists,
        album: pendingAlbum?.trim() || undefined,
        durationMs: pendingDurationMs,
        url: location && /^https?:\/\//i.test(location) ? location : undefined,
        rawMetadata: pendingLabel
          ? { description: pendingLabel.trim() }
          : undefined,
      });
    }

    pendingDurationMs = undefined;
    pendingLabel = undefined;
    pendingArtist = undefined;
    pendingAlbum = undefined;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith("#")) {
      if (/^#EXTM3U\b/i.test(line)) continue;

      const playlistMatch = line.match(/^#PLAYLIST\s*:\s*(.+)$/i);
      if (playlistMatch) {
        const name = playlistMatch[1].trim();
        if (name) playlistName = name.slice(0, 150);
        continue;
      }

      const extArtMatch = line.match(/^#EXTART\s*:\s*(.+)$/i);
      if (extArtMatch) {
        pendingArtist = extArtMatch[1].trim();
        continue;
      }

      const extAlbMatch = line.match(/^#EXTALB\s*:\s*(.+)$/i);
      if (extAlbMatch) {
        pendingAlbum = extAlbMatch[1].trim();
        continue;
      }

      const extInfMatch = line.match(/^#EXTINF\s*:\s*(-?\d+(?:\.\d+)?)[^,]*,(.*)$/i);
      if (extInfMatch) {
        // If previous #EXTINF had no location line, flush it before starting the next entry
        if (pendingLabel) {
          flushTrack(undefined);
        }
        const durSec = Number(extInfMatch[1]);
        pendingDurationMs =
          Number.isFinite(durSec) && durSec > 0 ? Math.round(durSec * 1000) : undefined;
        pendingLabel = extInfMatch[2].trim();
        continue;
      }

      // Ignore other #EXT... comments
      continue;
    }

    flushTrack(line);
  }

  // Flush trailing #EXTINF entry if file ended without a path line
  if (pendingLabel) {
    flushTrack(undefined);
  }

  return {
    name: playlistName,
    format: "m3u",
    tracks,
    truncated,
  };
}

export function parsePlaylistFile(
  format: "csv" | "m3u",
  content: string,
  fallbackName?: string
): ParsedPlaylistFile {
  return format === "csv"
    ? parseCsvPlaylist(content, fallbackName)
    : parseM3uPlaylist(content, fallbackName);
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function formatDurationMmSs(ms?: number | null): string {
  if (!ms || ms <= 0) return "";
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function serializePlaylistToCsv(tracks: ExportableTrack[]): string {
  const header = [
    "Position",
    "Title",
    "Artists",
    "Album",
    "Duration",
    "Duration (ms)",
    "ISRC",
    "URL",
  ];

  const lines = [header.join(",")];

  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i];
    const row = [
      String(t.position || i + 1),
      t.title,
      t.artists.join("; "),
      t.album ?? "",
      formatDurationMmSs(t.durationMs),
      t.durationMs && t.durationMs > 0 ? String(Math.round(t.durationMs)) : "",
      t.isrc ?? "",
      t.url ?? "",
    ].map(escapeCsvCell);

    lines.push(row.join(","));
  }

  // UTF-8 BOM ensures Excel opens Hindi/Unicode track titles properly
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function serializePlaylistToM3u(
  playlistName: string,
  tracks: ExportableTrack[]
): string {
  const safeName = playlistName.replace(/[\r\n]+/g, " ").trim() || "Youify Playlist";
  const lines = ["#EXTM3U", `#PLAYLIST:${safeName}`];

  for (const t of tracks) {
    const durationSec =
      t.durationMs && t.durationMs > 0 ? Math.round(t.durationMs / 1000) : -1;
    const artistStr = t.artists.join(", ").replace(/[\r\n]+/g, " ").trim();
    const titleStr = t.title.replace(/[\r\n]+/g, " ").trim();
    const label = artistStr ? `${artistStr} - ${titleStr}` : titleStr;

    lines.push(`#EXTINF:${durationSec},${label}`);
    if (t.album) {
      lines.push(`#EXTALB:${t.album.replace(/[\r\n]+/g, " ").trim()}`);
    }

    const fallbackFilename = `${label.replace(/[\\/:*?"<>|]+/g, "").trim() || "track"}.mp3`;
    lines.push(t.url?.trim() || fallbackFilename);
  }

  return `${lines.join("\n")}\n`;
}

export function sanitizeDownloadFilename(name: string, ext: "csv" | "m3u8"): string {
  const slug = name
    .replace(/[\\/:*?"<>|\r\n]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${slug || "youify-playlist"}.${ext}`;
}
