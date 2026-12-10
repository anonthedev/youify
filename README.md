# Youify v2

Cross-platform playlist transfer studio (**YouTube ↔ Spotify**, architected for **Apple Music & TIDAL** next) with:
- **Server-side OAuth 2.0 + PKCE** and **AES-256-GCM encrypted token vault** (zero tokens in `localStorage` or client sessions)
- **Postgres + Drizzle ORM** for encrypted connections, transfer history, and a shared cross-user track match cache
- **Inngest background jobs** so large playlists keep matching and transferring even after you close the tab (with automatic `429 Retry-After` retries)
- **Bollywood-aware matching engine**: batch YouTube `videos.list` enrichment (duration, channel, descriptions), Topic-channel & Saregama/T-Series credit parsers, Hinglish phonetic normalization, actor-name filtering, optional batched Gemini LLM normalizer, multi-signal reranker, and a 3-tier **Matched / Needs Review / Unmatched** review UI.

## Local Development Setup

1. **Configure `.env.local`** (copy from [`.env.example`](.env.example)):
   - Add redirect URIs in your developer consoles:
     - **Spotify**: `http://127.0.0.1:3000/api/auth/connect/spotify/callback`
     - **Google Cloud**: `http://127.0.0.1:3000/api/auth/connect/youtube/callback`
   - Optional: add `GEMINI_API_KEY` for LLM normalization on extra-messy titles (the deterministic Bollywood matcher works without it).

2. **Start local Postgres & push schema**:
   ```bash
   docker compose up -d
   pnpm db:push
   ```

3. **Run Next.js + Inngest Dev Server** (in two terminals):
   ```bash
   pnpm dev
   pnpm dev:inngest
   ```

4. Open **`http://127.0.0.1:3000`** (use `127.0.0.1` so Spotify OAuth and session cookies share the exact same host).

## Verification Commands
```bash
pnpm test
pnpm typecheck
pnpm build
```
