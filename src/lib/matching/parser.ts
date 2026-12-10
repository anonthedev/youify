import type { NormalizedTrackMeta } from "@/db/schema";
import type { CanonicalTrack } from "@/lib/providers/types";
import { decodeHtmlEntities, detectVersion, normalizeForCompare } from "./text";

// Well-known Indian / Bollywood vocalists for disambiguating multi-pipe YouTube titles
const KNOWN_SINGERS = new Set([
  "lata mangeshkar",
  "kishore kumar",
  "mohammed rafi",
  "mohd rafi",
  "mohammad rafi",
  "asha bhosle",
  "mukesh",
  "manna dey",
  "hemant kumar",
  "talat mahmood",
  "geeta dutt",
  "shamshad begum",
  "mahendra kapoor",
  "bhupinder singh",
  "jagjit singh",
  "chitra singh",
  "pankaj udhas",
  "k j yesudas",
  "yesudas",
  "s p balasubrahmanyam",
  "sp balasubrahmanyam",
  "kumar sanu",
  "udit narayan",
  "alka yagnik",
  "kavita krishnamurthy",
  "sadhana sargam",
  "anuradha paudwal",
  "abhijeet",
  "abhijeet bhattacharya",
  "sonu nigam",
  "shreya ghoshal",
  "sunidhi chauhan",
  "shaan",
  "kk",
  "arijit singh",
  "atif aslam",
  "rahat fateh ali khan",
  "nusrat fateh ali khan",
  "ustad nusrat fateh ali khan",
  "attaullah khan",
  "attaullah khan esakhelvi",
  "attaullah khan esa khelvi",
  "mehdi hassan",
  "ghulam ali",
  "abida parveen",
  "sabri brothers",
  "aziz mian",
  "farida khanum",
  "begum akhtar",
  "zain zohaib",
  "hariharan",
  "sukhwinder singh",
  "mohit chauhan",
  "javed ali",
  "armann malik",
  "armaan malik",
  "jubin nautiyal",
  "darshan raval",
  "vishal mishra",
  "b praak",
  "diljit dosanjh",
  "ap dhillon",
  "sidhu moose wala",
  "badshah",
  "yo yo honey singh",
  "neha kakkar",
  "monali thakur",
  "palak muchhal",
  "rekha bhardwaj",
  "kailash kher",
  "lucky ali",
  "papon",
  "prateek kuhad",
  "anuv jain",
]);

const KNOWN_COMPOSERS = new Set([
  "r d burman",
  "rd burman",
  "s d burman",
  "sd burman",
  "madan mohan",
  "laxmikant pyarelal",
  "kalyanji anandji",
  "shankar jaikishan",
  "o p nayyar",
  "op nayyar",
  "naushad",
  "khayyam",
  "salil chowdhury",
  "roshan",
  "c ramchandra",
  "ravi",
  "jaidev",
  "bappi lahiri",
  "rajesh roshan",
  "ravindra jain",
  "shiv hari",
  "a r rahman",
  "ar rahman",
  "ilaiyaraaja",
  "anand milind",
  "nadeem shravan",
  "jatin lalit",
  "anu malik",
  "himesh reshammiya",
  "pritam",
  "vishal shekhar",
  "shankar ehsaan loy",
  "amit trivedi",
  "mithoon",
  "sachin jigar",
  "salim sulaiman",
  "sajid wajid",
  "tanishk bagchi",
  "anirudh ravichander",
  "devi sri prasad",
  "yuvan shankar raja",
]);

// Actors frequently stuffed into Bollywood YouTube titles that poison music catalog search
const KNOWN_ACTORS = new Set([
  "rajesh khanna",
  "sharmila tagore",
  "sadhana",
  "manoj kumar",
  "amitabh bachchan",
  "dharmendra",
  "hema malini",
  "dev anand",
  "waheeda rehman",
  "dilip kumar",
  "madhubala",
  "raj kapoor",
  "nargis",
  "shammi kapoor",
  "shashi kapoor",
  "asha parekh",
  "mumtaz",
  "zeenat aman",
  "parveen babi",
  "rekha",
  "jaya bachchan",
  "rishi kapoor",
  "neetu singh",
  "vinod khanna",
  "jeetendra",
  "mithun chakraborty",
  "sanjeev kumar",
  "amol palekar",
  "farooq shaikh",
  "deepti naval",
  "anil kapoor",
  "sridevi",
  "madhuri dixit",
  "juhi chawla",
  "shah rukh khan",
  "srk",
  "salman khan",
  "aamir khan",
  "akshay kumar",
  "ajay devgn",
  "kajol",
  "rani mukerji",
  "preity zinta",
  "aishwarya rai",
  "karisma kapoor",
  "kareena kapoor",
  "hrithik roshan",
  "saif ali khan",
  "govinda",
  "sunil dutt",
  "meena kumari",
  "vyjayanthimala",
  "nutan",
  "guru dutt",
  "ranbir kapoor",
  "deepika padukone",
  "alia bhatt",
  "ranveer singh",
  "katrina kaif",
  "priyanka chopra",
  "varun dhawan",
  "shraddha kapoor",
  "vicky kaushal",
  "kiara advani",
  "sidharth malhotra",
  "shahid kapoor",
  "emraan hashmi",
  "sushant singh rajput",
]);

const LABEL_CHANNEL_REGEX =
  /\b(t-series|saregama|shemaroo|sony\s*music|zee\s*music|tips\s*(official|music)?|ultra\s*(bollywood|music)?|venus|eros\s*now|yrf|yash\s*raj|rajshri|goldmines|speed\s*records|times\s*music|gaane\s*sune\s*ansune|filmi\s*gaane|old\s*is\s*gold|bollywood\s*classics|universal\s*music|warner\s*music|vevo)\b/i;

const NON_SONG_TITLE_REGEX =
  /\b(jukebox|non[\s-]?stop\s*(songs|hits)?|top\s+\d+\s*(songs|hits)|best\s+of\s+.+\s+songs|evergreen\s+hits\s*(jukebox|collection)|full\s+movie|official\s+trailer|movie\s+trailer|teaser|comedy\s+scene|best\s+scene|full\s+episode|podcast|interview|making\s+of|behind\s+the\s+scenes|reaction|audio\s+jukebox|video\s+jukebox|\d+\s+superhit\s+songs)\b/i;

const NOISE_PATTERNS: RegExp[] = [
  /\b(4k|8k|hd|full\s*hd|uhd|1080p|720p|480p|360p|60fps|remastered\s*in\s*4k|hq|stereo|dolby)\b/gi,
  /\b(official\s*(?:music\s*|full\s*)?video|official\s*lyric(?:al|s)?\s*video|lyric(?:al|s)?\s*video|official\s*audio|full\s*video\s*song|full\s*audio\s*song|full\s*song|video\s*song|music\s*video|hd\s*video\s*song|old\s*hindi\s*songs?|hindi\s*songs?|bollywood\s*(?:classic\s*)?songs?|evergreen\s*(?:hindi\s*)?songs?|superhit\s*(?:hindi\s*)?songs?|classic\s*hindi\s*songs?|romantic\s*songs?|sad\s*songs?|hit\s*songs?|with\s*lyrics|w\/\s*lyrics|with\s*english\s*subtitles)\b/gi,
  LABEL_CHANNEL_REGEX,
  /#\w+/g,
  /[⭐🎵🎶🔥❤️💔✨🎧🎬📽️🎞️]+/gu,
];

function extractYear(text: string): number | null {
  const match = text.match(/\b(19[3-9]\d|20[0-2]\d)\b/);
  return match ? Number(match[1]) : null;
}

function extractFromMovieTag(text: string): { film: string | null; cleaned: string } {
  const match = text.match(/[\(\[]\s*from\s+["'“”]?([^"'“”\)\]]+)["'“”]?\s*[\)\]]/i);
  if (!match) return { film: null, cleaned: text };
  return {
    film: match[1].trim(),
    cleaned: text.replace(match[0], " ").replace(/\s+/g, " ").trim(),
  };
}

function splitArtistList(raw: string): string[] {
  return raw
    .split(/\s*(?:,|&|\band\b|\bft\.?\b|\bfeat\.?\b|\bx\b|\/)\s*/i)
    .map((s) => s.replace(/\(.*?\)/g, "").trim())
    .filter((s) => s.length >= 2 && !LABEL_CHANNEL_REGEX.test(s));
}

function isKnownPersonSet(segment: string, dict: Set<string>): boolean {
  const people = splitArtistList(segment);
  if (people.length === 0) return false;
  let matched = 0;
  for (const person of people) {
    const norm = normalizeForCompare(person);
    if (dict.has(norm)) matched++;
  }
  return matched > 0 && matched >= Math.ceil(people.length / 2);
}

/**
 * Parses YouTube auto-generated Topic descriptions:
 * "Provided to YouTube by Saregama\n\nLag Ja Gale Se Phir · Lata Mangeshkar · Madan Mohan\n\nWoh Kaun Thi\n\n℗ ..."
 */
function tryParseTopicDescription(
  track: CanonicalTrack
): NormalizedTrackMeta | null {
  const desc = track.rawMetadata?.description;
  if (!desc || !desc.startsWith("Provided to YouTube by")) return null;

  const blocks = desc
    .split(/\r?\n\s*\r?\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  if (blocks.length < 2) return null;

  const trackLine = blocks[1];
  const parts = trackLine.split(/\s*·\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;

  const rawTitle = parts[0];
  const people = parts.slice(1);
  const albumBlock = blocks[2] && !blocks[2].startsWith("℗") && !blocks[2].startsWith("Released on:")
    ? blocks[2].split(/\r?\n/)[0].trim()
    : null;

  const releaseMatch = desc.match(/Released on:\s*(\d{4})-\d{2}-\d{2}/i);
  const { film: tagFilm, cleaned: cleanedTitle } = extractFromMovieTag(rawTitle);

  const singers: string[] = [];
  const composers: string[] = [];
  for (const person of people) {
    const norm = normalizeForCompare(person);
    if (KNOWN_COMPOSERS.has(norm) && !KNOWN_SINGERS.has(norm)) {
      composers.push(person);
    } else {
      singers.push(person);
    }
  }

  return {
    isSingleSong: true,
    title: cleanedTitle,
    singers,
    composers,
    filmOrAlbum: tagFilm ?? albumBlock,
    year: releaseMatch ? Number(releaseMatch[1]) : extractYear(track.title),
    version: detectVersion(track.title),
    parserSource: "topic_description",
  };
}

/**
 * Parses Indian label descriptions (Saregama, T-Series, Sony Music India, Shemaroo, Tips, Ultra)
 * which routinely embed:
 *   Song: Lag Ja Gale Se Phir
 *   Movie: Woh Kaun Thi (1964)
 *   Singer: Lata Mangeshkar
 *   Music: Madan Mohan
 */
function tryParseLabelCredits(
  track: CanonicalTrack
): NormalizedTrackMeta | null {
  const desc = track.rawMetadata?.description;
  if (!desc) return null;

  const lines = desc.split(/\r?\n/).slice(0, 35);
  let song: string | null = null;
  let film: string | null = null;
  let singers: string[] = [];
  let composers: string[] = [];
  let year: number | null = null;

  for (const rawLine of lines) {
    const line = decodeHtmlEntities(rawLine).trim();
    if (!line || line.length > 160) continue;

    const match = line.match(
      /^(?:song(?:\s*name|\s*title)?|track(?:\s*name)?|movie(?:\s*\/\s*album)?|film(?:\s*\/\s*album)?|album|singer(?:s)?|artist(?:s)?|vocals?|music(?:\s*director|\s*by)?|composer(?:s)?|year|release\s*year)\s*[:\-–]\s*(.+)$/i
    );
    if (!match) continue;

    const key = line.split(/[:\-–]/)[0].trim().toLowerCase();
    const val = match[1].trim().replace(/\|.*$/, "").trim();
    if (!val) continue;

    if (!song && /^(song|track)/.test(key)) {
      song = val.replace(/\s*\(\d{4}\)\s*$/, "").trim();
    } else if (!film && /^(movie|film|album)/.test(key)) {
      year = year ?? extractYear(val);
      film = val.replace(/\s*\(\d{4}\)\s*$/, "").trim();
    } else if (singers.length === 0 && /^(singer|artist|vocal)/.test(key)) {
      singers = splitArtistList(val);
    } else if (composers.length === 0 && /^(music|composer)/.test(key)) {
      composers = splitArtistList(val);
    } else if (!year && /year/.test(key)) {
      year = extractYear(val);
    }
  }

  if (!song || (singers.length === 0 && composers.length === 0 && !film)) {
    return null;
  }

  const { film: tagFilm, cleaned: cleanedSong } = extractFromMovieTag(song);

  return {
    isSingleSong: true,
    title: cleanedSong,
    singers,
    composers,
    filmOrAlbum: film ?? tagFilm,
    year: year ?? extractYear(track.title),
    version: detectVersion(`${track.title} ${song}`),
    parserSource: "label_credits",
  };
}

function cleanSegment(seg: string): string {
  let out = decodeHtmlEntities(seg);
  // Keep version keywords if inside parens, otherwise drop noisy parentheticals
  out = out.replace(/[\(\[]([^\)\]]*)[\)\]]/g, (full, inner: string) => {
    if (
      /\b(unplugged|reprise|acoustic|remix|lofi|lo-fi|live|instrumental|duet|male|female|sad\s*version)\b/i.test(
        inner
      )
    ) {
      return ` ${inner} `;
    }
    return " ";
  });

  for (const pat of NOISE_PATTERNS) {
    out = out.replace(pat, " ");
  }

  return out
    .replace(/\b(19[3-9]\d|20[0-2]\d)\b/g, " ")
    .replace(/^[\s\-–—|:•~]+|[\s\-–—|:•~]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseTrackMetadata(track: CanonicalTrack): NormalizedTrackMeta {
  // 1. Structured source (Spotify, or CSV/M3U rows that already have clean artist metadata)
  const isStructuredFileTrack =
    (track.sourceProvider === "csv" || track.sourceProvider === "m3u") &&
    track.artists.length > 0;

  if (track.sourceProvider === "spotify" || isStructuredFileTrack) {
    const { film, cleaned } = extractFromMovieTag(track.title);
    return {
      isSingleSong: !track.unavailable,
      nonSongReason: track.unavailable ? "Track unavailable" : null,
      title: cleaned,
      singers: track.artists,
      composers: [],
      filmOrAlbum: film ?? track.album ?? null,
      year: track.releaseYear ?? null,
      version: detectVersion(track.title),
      parserSource: "structured_source",
    };
  }

  const rawTitle = decodeHtmlEntities(track.title);
  const channel = track.rawMetadata?.channelTitle ?? "";

  // 2. Unavailable or Non-song (jukeboxes, full movies, trailers, >15min compilations)
  if (track.unavailable) {
    return {
      isSingleSong: false,
      nonSongReason: "Deleted or private YouTube video",
      title: rawTitle,
      singers: [],
      composers: [],
      version: "original",
      parserSource: "heuristic",
    };
  }

  // Only skip videos as compilations when the title explicitly says jukebox/compilation/trailer/etc.,
  // or when duration is extremely long (> 60 min) without being a known Qawwali/classical vocalist.
  const isLongCompilation =
    Boolean(track.durationMs && track.durationMs > 60 * 60 * 1000) &&
    !isKnownPersonSet(channel, KNOWN_SINGERS) &&
    !/\b(qawwali|qawali|ghazal|gazal|raga|raag|symphony|concerto|mehfil)\b/i.test(
      rawTitle
    );

  if (isLongCompilation || NON_SONG_TITLE_REGEX.test(rawTitle)) {
    return {
      isSingleSong: false,
      nonSongReason: isLongCompilation
        ? "Very long compilation / full album (>60 min)"
        : "Jukebox, trailer, or non-song video",
      title: rawTitle,
      singers: [],
      composers: [],
      version: detectVersion(rawTitle),
      parserSource: "heuristic",
    };
  }

  // 3. Topic channel description (highest accuracy)
  const topicParsed = tryParseTopicDescription(track);
  if (topicParsed) return topicParsed;

  // 4. Label credits block in description (Saregama, T-Series, Shemaroo, etc.)
  const creditsParsed = tryParseLabelCredits(track);
  if (creditsParsed) return creditsParsed;

  // 5. Smart Bollywood & Western multi-segment heuristic parser
  const year = extractYear(rawTitle);
  const version = detectVersion(rawTitle);
  const { film: tagFilm, cleaned: withoutFromTag } = extractFromMovieTag(rawTitle);

  const hasPipes = /\s*\|\|?\s*/.test(withoutFromTag);
  const rawSegments = hasPipes
    ? withoutFromTag.split(/\s*\|\|?\s*/)
    : withoutFromTag.split(/\s+(?:-|–|—|~|•)\s+/);

  const segments = rawSegments.map(cleanSegment).filter((s) => s.length >= 2);

  const singers: string[] = [];
  const composers: string[] = [];
  const remaining: string[] = [];

  for (const seg of segments) {
    if (isKnownPersonSet(seg, KNOWN_ACTORS)) {
      // Drop Bollywood actor names ("Sadhana", "Manoj Kumar", "Rajesh Khanna")
      continue;
    }
    if (isKnownPersonSet(seg, KNOWN_SINGERS)) {
      singers.push(...splitArtistList(seg));
      continue;
    }
    if (isKnownPersonSet(seg, KNOWN_COMPOSERS)) {
      composers.push(...splitArtistList(seg));
      continue;
    }
    remaining.push(seg);
  }

  let title = "";
  let filmOrAlbum: string | null = tagFilm;

  if (remaining.length === 0) {
    title = cleanSegment(withoutFromTag);
  } else if (hasPipes || singers.length > 0 || composers.length > 0) {
    // Bollywood / pipe-delimited format almost always puts Song Title FIRST, then Film/Album
    title = remaining[0];
    if (!filmOrAlbum && remaining.length >= 2) {
      filmOrAlbum = remaining[1];
    }
  } else if (remaining.length >= 2) {
    // Disambiguate "Artist - Song" (Western) vs "Song - Artist" / "Song - Original Song by ..." (common in Hindi/Urdu uploads)
    const first = remaining[0];
    const second = remaining[1];
    const firstWords = first.split(/\s+/).length;
    const secondWords = second.split(/\s+/).length;
    const looksLikeSongFirst =
      /\b(original\s+song\s+by|sung\s+by|by\s+\w+|full\s+song)\b/i.test(
        second
      ) ||
      (firstWords >= 4 && secondWords <= 3) ||
      (/[\u0900-\u097f]/.test(first) && secondWords <= 3);

    if (looksLikeSongFirst) {
      title = first;
      if (!/\b(original\s+song|for\s+his|love)\b/i.test(second) && secondWords <= 4) {
        singers.push(...splitArtistList(second));
      }
    } else {
      singers.push(...splitArtistList(first));
      title = second;
    }
    if (!filmOrAlbum && remaining.length >= 3) {
      filmOrAlbum = remaining[2];
    }
  } else {
    title = remaining[0];
  }

  // Only adopt the YouTube channel name as singer when it's a "- Topic" channel,
  // a known singer/composer, or explicitly mentioned in the title (avoids fan re-uploader channels like "Miss B" poisoning search).
  const cleanChannel = channel.replace(/\s*-\s*Topic$/i, "").trim();
  const isTopic = /\s*-\s*Topic$/i.test(channel);
  if (
    singers.length === 0 &&
    composers.length === 0 &&
    cleanChannel &&
    !LABEL_CHANNEL_REGEX.test(cleanChannel) &&
    (isTopic ||
      isKnownPersonSet(cleanChannel, KNOWN_SINGERS) ||
      normalizeForCompare(rawTitle).includes(normalizeForCompare(cleanChannel)))
  ) {
    singers.push(cleanChannel);
  }

  return {
    isSingleSong: true,
    title: title || cleanSegment(rawTitle) || rawTitle,
    singers: Array.from(new Set(singers)),
    composers: Array.from(new Set(composers)),
    filmOrAlbum,
    year,
    version,
    parserSource: "heuristic",
  };
}
