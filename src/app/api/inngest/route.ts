import { serve } from "inngest/next";
import { inngest } from "@/inngest/client";
import { matchPlaylistFn } from "@/inngest/functions/match-playlist";
import { writePlaylistFn } from "@/inngest/functions/write-playlist";

export const maxDuration = 60;

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [matchPlaylistFn, writePlaylistFn],
});
