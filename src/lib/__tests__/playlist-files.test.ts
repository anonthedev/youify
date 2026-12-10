import { describe, expect, it } from "vitest";
import {
  parseCsvPlaylist,
  parseM3uPlaylist,
  sanitizeDownloadFilename,
  serializePlaylistToCsv,
  serializePlaylistToM3u,
} from "@/lib/formats/playlist-files";
import { buildSearchQueries, scoreCandidate } from "@/lib/matching/scorer";
import { parseTrackMetadata } from "@/lib/matching/parser";

describe("CSV playlist parser & serializer", () => {
  it("parses Exportify-style CSV with quoted commas, semicolon artists, ms duration, and ISRC", () => {
    const csv = [
      'Track Name,Artist Name(s),Album Name,Track Duration (ms),ISRC,Track URI',
      '"Kesariya (From ""Brahmastra"")",Pritam;Arijit Singh,"Brahmastra, Pt. 1",268164,INS182201453,https://open.spotify.com/track/abc123',
      'Tum Hi Ho,"Mithoon, Arijit Singh",Aashiqui 2,4:22,INS181302621,',
    ].join("\n");

    const parsed = parseCsvPlaylist(csv, "My Bollywood Hits.csv");
    expect(parsed.name).toBe("My Bollywood Hits");
    expect(parsed.format).toBe("csv");
    expect(parsed.tracks).toHaveLength(2);

    expect(parsed.tracks[0]).toMatchObject({
      sourceProvider: "csv",
      title: 'Kesariya (From "Brahmastra")',
      artists: ["Pritam", "Arijit Singh"],
      album: "Brahmastra, Pt. 1",
      durationMs: 268164,
      isrc: "INS182201453",
      url: "https://open.spotify.com/track/abc123",
    });

    expect(parsed.tracks[1]).toMatchObject({
      title: "Tum Hi Ho",
      artists: ["Mithoon", "Arijit Singh"],
      album: "Aashiqui 2",
      durationMs: 262000,
      isrc: "INS181302621",
    });
  });

  it("parses headerless single-column Artist - Title lines and semicolon CSVs", () => {
    const plain = "Arijit Singh - Channa Mereya\nShreya Ghoshal - Sun Raha Hai\n";
    const parsed = parseCsvPlaylist(plain, "roadtrip.txt");
    expect(parsed.tracks).toHaveLength(2);
    expect(parsed.tracks[0].title).toBe("Channa Mereya");
    expect(parsed.tracks[0].artists).toEqual(["Arijit Singh"]);

    const semi = "Title;Artist;Duration\nLag Ja Gale;Lata Mangeshkar;258\n";
    const semiParsed = parseCsvPlaylist(semi);
    expect(semiParsed.tracks[0]).toMatchObject({
      title: "Lag Ja Gale",
      artists: ["Lata Mangeshkar"],
      durationMs: 258000,
    });
  });

  it("round-trips CSV export and re-import with UTF-8 BOM and Unicode titles", () => {
    const csv = serializePlaylistToCsv([
      {
        position: 1,
        title: "केसरिया, Live",
        artists: ["Arijit Singh", "Pritam"],
        album: 'Brahmastra "OST"',
        durationMs: 268000,
        isrc: "INS182201453",
        url: "https://open.spotify.com/track/123",
      },
    ]);

    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const reparsed = parseCsvPlaylist(csv);
    expect(reparsed.tracks).toHaveLength(1);
    expect(reparsed.tracks[0]).toMatchObject({
      title: "केसरिया, Live",
      artists: ["Arijit Singh", "Pritam"],
      album: 'Brahmastra "OST"',
      durationMs: 268000,
      isrc: "INS182201453",
      url: "https://open.spotify.com/track/123",
    });
  });
});

describe("M3U / M3U8 playlist parser & serializer", () => {
  it("parses extended M3U with #PLAYLIST, #EXTINF, #EXTALB, and raw filenames", () => {
    const m3u = [
      "#EXTM3U",
      "#PLAYLIST:Late Night Drive",
      "#EXTINF:268,Arijit Singh - Kesariya",
      "#EXTALB:Brahmastra",
      "/Users/me/Music/Kesariya.flac",
      "C:\\Music\\02 - Lata Mangeshkar - Lag Ja Gale.mp3",
    ].join("\n");

    const parsed = parseM3uPlaylist(m3u, "ignored.m3u8");
    expect(parsed.name).toBe("Late Night Drive");
    expect(parsed.tracks).toHaveLength(2);
    expect(parsed.tracks[0]).toMatchObject({
      sourceProvider: "m3u",
      title: "Kesariya",
      artists: ["Arijit Singh"],
      album: "Brahmastra",
      durationMs: 268000,
    });
    expect(parsed.tracks[1]).toMatchObject({
      title: "Lag Ja Gale",
      artists: ["Lata Mangeshkar"],
    });
  });

  it("strips .mp3 extensions, wrapping quotes, and .- separators from messy M3U labels", () => {
    const messyM3u = [
      "#EXTM3U",
      '#EXTINF:238,"Eirik Jarl" - Norse Song',
      "Eirik Jarl - Norse Song.mp3",
      "#EXTINF:292,NF - The Search.mp3",
      "NF - The Search.mp3",
      "#EXTINF:220,Roy Jones Jr.- can't be touched",
      "Roy Jones Jr.- can t be touched.mp3",
    ].join("\n");

    const parsed = parseM3uPlaylist(messyM3u, "Songs.m3u");
    expect(parsed.tracks).toHaveLength(3);
    expect(parsed.tracks[0]).toMatchObject({
      title: "Norse Song",
      artists: ["Eirik Jarl"],
    });
    expect(parsed.tracks[1]).toMatchObject({
      title: "The Search",
      artists: ["NF"],
    });
    expect(parsed.tracks[2]).toMatchObject({
      title: "can't be touched",
      artists: ["Roy Jones Jr"],
    });
  });

  it("round-trips M3U8 serialization cleanly", () => {
    const m3u = serializePlaylistToM3u("Classics", [
      {
        position: 1,
        title: "Chaiyya Chaiyya",
        artists: ["Sukhwinder Singh", "Sapna Awasthi"],
        album: "Dil Se..",
        durationMs: 414000,
        url: "https://music.youtube.com/watch?v=PQmrmVs10X8",
      },
    ]);

    expect(m3u).toContain("#EXTM3U");
    expect(m3u).toContain("#PLAYLIST:Classics");
    expect(m3u).toContain("#EXTINF:414,Sukhwinder Singh, Sapna Awasthi - Chaiyya Chaiyya");

    const reparsed = parseM3uPlaylist(m3u);
    expect(reparsed.name).toBe("Classics");
    expect(reparsed.tracks[0]).toMatchObject({
      title: "Chaiyya Chaiyya",
      artists: ["Sukhwinder Singh", "Sapna Awasthi"],
      album: "Dil Se..",
      durationMs: 414000,
      url: "https://music.youtube.com/watch?v=PQmrmVs10X8",
    });
  });

  it("sanitizes download filenames safely", () => {
    expect(sanitizeDownloadFilename("My / Playlist: 2026?", "csv")).toBe(
      "My Playlist 2026.csv"
    );
    expect(sanitizeDownloadFilename("   ", "m3u8")).toBe("youify-playlist.m3u8");
  });
});

describe("YouTube Music matching & CSV/M3U track normalization", () => {
  it("prioritizes topic/official audio queries and topic channels for youtube_music targets", () => {
    const meta = parseTrackMetadata({
      sourceProvider: "spotify",
      sourceId: "sp1",
      title: "Kesariya",
      artists: ["Arijit Singh"],
      album: "Brahmastra",
      durationMs: 268000,
    });

    const queries = buildSearchQueries(meta, "youtube_music");
    expect(queries[0]).toContain("topic");

    const topicScore = scoreCandidate(meta, 268000, {
      provider: "youtube_music",
      id: "vid1",
      title: "Kesariya",
      artists: ["Arijit Singh"],
      durationMs: 268000,
      channelTitle: "Arijit Singh - Topic",
      isTopicChannel: true,
    });

    const musicVideoScore = scoreCandidate(meta, 268000, {
      provider: "youtube_music",
      id: "vid2",
      title: "Kesariya - Official Music Video",
      artists: ["Sony Music India"],
      durationMs: 268000,
      channelTitle: "Sony Music India",
      isTopicChannel: false,
    });

    expect(topicScore.score).toBeGreaterThan(musicVideoScore.score);
  });

  it("treats CSV rows with artists as structured_source and artistless M3U rows via heuristic parser", () => {
    const structured = parseTrackMetadata({
      sourceProvider: "csv",
      sourceId: "csv:1",
      title: 'Kesariya (From "Brahmastra")',
      artists: ["Arijit Singh"],
    });
    expect(structured.parserSource).toBe("structured_source");
    expect(structured.title).toBe("Kesariya");
    expect(structured.filmOrAlbum).toBe("Brahmastra");

    const messy = parseTrackMetadata({
      sourceProvider: "m3u",
      sourceId: "m3u:1",
      title: "Tum Hi Ho | Arijit Singh | Aashiqui 2 | Full Song 4K",
      artists: [],
    });
    expect(messy.parserSource).toBe("heuristic");
    expect(messy.title).toBe("Tum Hi Ho");
  });
});
