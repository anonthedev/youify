CREATE TABLE "provider_connections" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "provider_connections_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" text NOT NULL,
	"provider" text NOT NULL,
	"provider_account_id" text NOT NULL,
	"display_name" text,
	"avatar_url" text,
	"access_token_enc" text NOT NULL,
	"refresh_token_enc" text,
	"expires_at" timestamp with time zone,
	"scopes" text,
	"extra_meta" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "track_match_cache" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "track_match_cache_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"source_provider" text NOT NULL,
	"source_track_id" text NOT NULL,
	"isrc" text,
	"normalized_meta" jsonb NOT NULL,
	"target_matches" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transfer_items" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "transfer_items_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"job_id" text NOT NULL,
	"position" integer NOT NULL,
	"source_track_id" text NOT NULL,
	"source_title" text NOT NULL,
	"source_artists" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"source_album" text,
	"source_duration_ms" integer,
	"source_isrc" text,
	"source_thumbnail_url" text,
	"source_meta" jsonb,
	"match_status" text DEFAULT 'pending' NOT NULL,
	"match_score" integer,
	"match_reason" text,
	"selected_target_id" text,
	"selected_target_uri" text,
	"selected_target_title" text,
	"selected_target_artists" jsonb,
	"selected_target_album" text,
	"selected_target_thumbnail_url" text,
	"selected_target_url" text,
	"candidates" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"write_status" text DEFAULT 'pending' NOT NULL,
	"write_error" text,
	"included" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transfer_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"source_provider" text NOT NULL,
	"target_provider" text NOT NULL,
	"source_playlist_id" text NOT NULL,
	"source_playlist_name" text NOT NULL,
	"source_playlist_url" text,
	"target_playlist_id" text,
	"target_playlist_name" text NOT NULL,
	"target_playlist_description" text,
	"target_playlist_public" boolean DEFAULT false NOT NULL,
	"target_playlist_url" text,
	"auto_transfer" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"total_tracks" integer DEFAULT 0 NOT NULL,
	"processed_tracks" integer DEFAULT 0 NOT NULL,
	"matched_tracks" integer DEFAULT 0 NOT NULL,
	"needs_review_tracks" integer DEFAULT 0 NOT NULL,
	"unmatched_tracks" integer DEFAULT 0 NOT NULL,
	"written_tracks" integer DEFAULT 0 NOT NULL,
	"failed_tracks" integer DEFAULT 0 NOT NULL,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text,
	"display_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "provider_connections" ADD CONSTRAINT "provider_connections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_items" ADD CONSTRAINT "transfer_items_job_id_transfer_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."transfer_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_jobs" ADD CONSTRAINT "transfer_jobs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "provider_connections_user_provider_uidx" ON "provider_connections" USING btree ("user_id","provider");--> statement-breakpoint
CREATE INDEX "provider_connections_user_id_idx" ON "provider_connections" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "track_match_cache_source_uidx" ON "track_match_cache" USING btree ("source_provider","source_track_id");--> statement-breakpoint
CREATE INDEX "track_match_cache_isrc_idx" ON "track_match_cache" USING btree ("isrc");--> statement-breakpoint
CREATE INDEX "transfer_items_job_pos_idx" ON "transfer_items" USING btree ("job_id","position");--> statement-breakpoint
CREATE INDEX "transfer_items_job_match_status_idx" ON "transfer_items" USING btree ("job_id","match_status");--> statement-breakpoint
CREATE INDEX "transfer_jobs_user_created_idx" ON "transfer_jobs" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "transfer_jobs_status_idx" ON "transfer_jobs" USING btree ("status");