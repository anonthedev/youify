import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export type ProviderId =
  | "spotify"
  | "youtube"
  | "youtube_music"
  | "csv"
  | "m3u";

export type TransferJobStatus =
  | "queued"
  | "fetching"
  | "matching"
  | "ready_for_review"
  | "writing"
  | "completed"
  | "completed_with_errors"
  | "failed";

export type MatchStatus =
  | "pending"
  | "matched"
  | "needs_review"
  | "unmatched"
  | "skipped";

export type WriteStatus = "pending" | "written" | "failed" | "skipped";

export interface NormalizedTrackMeta {
  isSingleSong: boolean;
  nonSongReason?: string | null;
  title: string;
  singers: string[];
  composers: string[];
  filmOrAlbum?: string | null;
  year?: number | null;
  version:
    | "original"
    | "remix"
    | "lofi"
    | "unplugged"
    | "live"
    | "cover"
    | "instrumental"
    | "reprise"
    | "acoustic"
    | "sped_up";
  languageHint?: string;
  searchAliases?: string[];
  parserSource: "structured_source" | "topic_description" | "label_credits" | "heuristic" | "llm";
}

export interface ScoredCandidate {
  provider: ProviderId;
  id: string;
  uri?: string;
  title: string;
  artists: string[];
  album?: string;
  durationMs?: number;
  isrc?: string;
  thumbnailUrl?: string;
  url?: string;
  score: number;
  reason: string;
}

export interface CachedTargetMatch {
  targetTrackId: string;
  targetUri?: string;
  title: string;
  artists: string[];
  album?: string;
  durationMs?: number;
  thumbnailUrl?: string;
  url?: string;
  score: number;
  reason: string;
  cachedAt: string;
}

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email"),
  displayName: text("display_name"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const providerConnections = pgTable(
  "provider_connections",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").$type<ProviderId>().notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    displayName: text("display_name"),
    avatarUrl: text("avatar_url"),
    accessTokenEnc: text("access_token_enc").notNull(),
    refreshTokenEnc: text("refresh_token_enc"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    scopes: text("scopes"),
    extraMeta: jsonb("extra_meta").$type<Record<string, unknown>>().default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("provider_connections_user_provider_uidx").on(
      table.userId,
      table.provider
    ),
    index("provider_connections_user_id_idx").on(table.userId),
  ]
);

export const trackMatchCache = pgTable(
  "track_match_cache",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    sourceProvider: text("source_provider").$type<ProviderId>().notNull(),
    sourceTrackId: text("source_track_id").notNull(),
    isrc: text("isrc"),
    normalizedMeta: jsonb("normalized_meta")
      .$type<NormalizedTrackMeta>()
      .notNull(),
    targetMatches: jsonb("target_matches")
      .$type<Partial<Record<ProviderId, CachedTargetMatch>>>()
      .default({})
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("track_match_cache_source_uidx").on(
      table.sourceProvider,
      table.sourceTrackId
    ),
    index("track_match_cache_isrc_idx").on(table.isrc),
  ]
);

export const transferJobs = pgTable(
  "transfer_jobs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sourceProvider: text("source_provider").$type<ProviderId>().notNull(),
    targetProvider: text("target_provider").$type<ProviderId>().notNull(),
    sourcePlaylistId: text("source_playlist_id").notNull(),
    sourcePlaylistName: text("source_playlist_name").notNull(),
    sourcePlaylistUrl: text("source_playlist_url"),
    targetPlaylistId: text("target_playlist_id"),
    targetPlaylistName: text("target_playlist_name").notNull(),
    targetPlaylistDescription: text("target_playlist_description"),
    targetPlaylistPublic: boolean("target_playlist_public")
      .default(false)
      .notNull(),
    targetPlaylistUrl: text("target_playlist_url"),
    autoTransfer: boolean("auto_transfer").default(false).notNull(),
    status: text("status")
      .$type<TransferJobStatus>()
      .default("queued")
      .notNull(),
    totalTracks: integer("total_tracks").default(0).notNull(),
    processedTracks: integer("processed_tracks").default(0).notNull(),
    matchedTracks: integer("matched_tracks").default(0).notNull(),
    needsReviewTracks: integer("needs_review_tracks").default(0).notNull(),
    unmatchedTracks: integer("unmatched_tracks").default(0).notNull(),
    writtenTracks: integer("written_tracks").default(0).notNull(),
    failedTracks: integer("failed_tracks").default(0).notNull(),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("transfer_jobs_user_created_idx").on(table.userId, table.createdAt),
    index("transfer_jobs_status_idx").on(table.status),
  ]
);

export const transferItems = pgTable(
  "transfer_items",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    jobId: text("job_id")
      .notNull()
      .references(() => transferJobs.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    sourceTrackId: text("source_track_id").notNull(),
    sourceTitle: text("source_title").notNull(),
    sourceArtists: jsonb("source_artists").$type<string[]>().default([]).notNull(),
    sourceAlbum: text("source_album"),
    sourceDurationMs: integer("source_duration_ms"),
    sourceIsrc: text("source_isrc"),
    sourceThumbnailUrl: text("source_thumbnail_url"),
    sourceMeta: jsonb("source_meta").$type<{
      channelTitle?: string;
      descriptionSnippet?: string;
      normalized?: NormalizedTrackMeta;
    }>(),
    matchStatus: text("match_status")
      .$type<MatchStatus>()
      .default("pending")
      .notNull(),
    matchScore: integer("match_score"),
    matchReason: text("match_reason"),
    selectedTargetId: text("selected_target_id"),
    selectedTargetUri: text("selected_target_uri"),
    selectedTargetTitle: text("selected_target_title"),
    selectedTargetArtists: jsonb("selected_target_artists").$type<string[]>(),
    selectedTargetAlbum: text("selected_target_album"),
    selectedTargetThumbnailUrl: text("selected_target_thumbnail_url"),
    selectedTargetUrl: text("selected_target_url"),
    candidates: jsonb("candidates")
      .$type<ScoredCandidate[]>()
      .default([])
      .notNull(),
    writeStatus: text("write_status")
      .$type<WriteStatus>()
      .default("pending")
      .notNull(),
    writeError: text("write_error"),
    included: boolean("included").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("transfer_items_job_pos_idx").on(table.jobId, table.position),
    index("transfer_items_job_match_status_idx").on(
      table.jobId,
      table.matchStatus
    ),
  ]
);
