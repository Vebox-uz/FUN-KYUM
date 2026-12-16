# QuizBlast

QuizBlast is a browser-based quiz platform for live multiplayer rounds and self-paced practice. The client is a React/TypeScript progressive web app; the API and authoritative real-time game server are written in Rust and use PostgreSQL for durable accounts and quizzes.

## What is included

- Public quiz discovery, search, category/difficulty filters, likes, and cursor pagination.
- Account registration and login, rotating refresh cookies, private quiz authoring, editing, duplication, and soft deletion.
- Live host/player rooms over Socket.IO, six-digit room codes, reconnectable sessions, server-owned timers and scoring, moderation controls, and a results podium.
- Solo practice plus a teacher-PC-only classroom mode for two alternating teams; the teacher enters spoken answers on one screen, awards one point per correct answer, and sees the winner at the end. No student devices, room PIN, or join flow is involved.
- A 52-quiz offline demo library with **15 questions per quiz** (780 total), including 12 English-grammar sets. Demo counts start at zero and update only after a like or a submitted solo/classroom answer.
- Eight original, locally served category-matched cover illustrations for demo quizzes, plus one universal local fallback cover for quizzes without specific artwork; the PWA caches the assets.
- Terms of Service, Privacy Policy, Cookie Notice, and Community Guidelines at `/terms`, `/privacy`, `/cookies`, and `/community-guidelines`.
- A deterministic source generator and matching checked-in starter corpus of **52 quizzes with 15 questions each** (780 questions total), including 12 English-grammar sets. Every question has three curated distractors aligned to its topic or grammar form; the generator rejects missing, duplicate, or correct-answer distractors.

The room registry, presence, and active game state are in memory. Run one API instance; rooms end if that process restarts. Do not horizontally scale the realtime API until shared room state, a Socket.IO adapter, and a distributed rate limiter are in place.

## Requirements

- Node.js **20.19+** (the checked-in `.nvmrc` selects 22.22.0) and npm.
- Rust **1.94.0** with Cargo (pinned by `rust-toolchain.toml`).
- PostgreSQL, or a Neon PostgreSQL connection string. The initial migration enables `pgcrypto`, `citext`, and `pg_trgm`.
- Python 3 for regenerating the seed library (optional for normal app startup).

## Local development

1. Install the JavaScript workspace dependencies:

   ```sh
   npm install
   ```

2. Create the server's local environment file and edit its required values:

   ```sh
   cp server/.env.example server/.env
   ```

   Set `DATABASE_URL` to a PostgreSQL connection string and set `JWT_SECRET` to a random value of at least 32 bytes. For a local Vite origin, use `ALLOWED_ORIGINS=http://localhost:5173`. The API binds to `0.0.0.0:7860` by default. Do not commit `.env` files.

3. Create/update the schema and seed the starter categories and quizzes:

   ```sh
   cargo run --manifest-path server/Cargo.toml -- --seed
   ```

4. Start the API and web client. `make dev` starts both processes; alternatively use two terminals:

   ```sh
   cargo run --manifest-path server/Cargo.toml
   npm run dev
   ```

   Vite listens on port 5173 and proxies `/api/v1` and `/socket.io` to `http://127.0.0.1:7860`. Set `VITE_DEV_API_TARGET` if the local API listens elsewhere. Browser code uses same-origin paths by default and does not call a browser-localhost service.

Useful commands:

```sh
npm run typecheck
npm test
npm run build
npm audit
cargo fmt --manifest-path server/Cargo.toml -- --check
cargo test --manifest-path server/Cargo.toml
cargo clippy --manifest-path server/Cargo.toml --all-targets -- -D warnings
```

The top-level `Makefile` also provides `make dev`, `make build`, `make test`, `make check`, and `make fmt`.

## Environment configuration

The complete example is [`server/.env.example`](server/.env.example).

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection URL; include the provider's required TLS options. |
| `JWT_SECRET` | Yes | At least 32 bytes. Signs access tokens and keys privacy-preserving HMAC identifiers for IP and host-session rate limits. Rotating it invalidates access tokens and changes those pseudonymous identifiers. |
| `ALLOWED_ORIGINS` | Recommended | Comma-separated, exact browser origins such as `https://quiz.example.com`; do not use `*` with credentialed cookies. Include the local Vite origin during local development. |
| `TRUST_PROXY_HEADERS` | No (default `false`) | When `false`, rate limits and room bans use the socket peer address. Set to `true` **only** if direct API access is blocked and a trusted Cloudflare proxy overwrites `CF-Connecting-IP`; arbitrary clients must not be able to reach the API directly. The server does not trust `X-Forwarded-For`. |
| `IMGBB_API_KEY` | No | Enables server-proxied image uploads. Keep the key in server-side secrets only. |
| `BIND_ADDR` | No | Listener address; defaults to `0.0.0.0:7860`. |
| `RUST_LOG` | No | `tracing` filter, for example `info,tower_http=info,sqlx=warn`. |
| `NODE_ENV` | No | Runtime environment marker. |

`TRUST_PROXY_HEADERS` is an explicit trust boundary, not a convenience switch. If enabled behind a proxy, enforce that only the trusted proxy can connect to the API and verify that it overwrites the client-IP header. Otherwise a caller can spoof that header to evade IP throttles or room bans.

## Seed library

The checked-in generated corpus is [`scripts/seed/quizzes.json`](scripts/seed/quizzes.json). Question and explanation source lives in [`scripts/build_seed_library.py`](scripts/build_seed_library.py); question-specific distractors live in [`scripts/seed/distractors_01_20.json`](scripts/seed/distractors_01_20.json), [`scripts/seed/distractors_21_40.json`](scripts/seed/distractors_21_40.json), and [`scripts/seed/grammar_distractors.json`](scripts/seed/grammar_distractors.json). Regenerate deterministically with:

```sh
python3 scripts/build_seed_library.py
```

For a manual content pass, `python3 scripts/review_seed_library.py` prints every prompt, answer, and distractor; add `--round 1` (through `--round 52`) to inspect one round at a time.

The generator requires exactly three distinct incorrect distractors per question, prevents the correct answer from appearing twice, deterministically shuffles correct-answer positions (balanced 3–4 times per option per quiz, with no run of three), and validates the 52-quiz/780-question shape and server-facing limits. `npm test` runs Python corpus-sync and answer-position tests before the client tests, so source, curated choices, answer order, and checked-in JSON cannot silently drift. The Rust server validates every quiz and question before applying the seed; run seeding again after regenerating JSON to update the official library idempotently.

## Production build and deployment notes

- Build the static client with `npm run build`; publish `client/dist` from a static host such as Cloudflare Pages.
- For a separately hosted API, set `VITE_API_URL` to its HTTPS origin **at client build time** and configure that exact client origin in the server's `ALLOWED_ORIGINS`. The API must support WebSocket upgrades for `/socket.io` as well as HTTPS requests under `/api/v1`.
- If using a same-origin reverse proxy instead, route `/api/v1` and `/socket.io` to the Rust service and leave `VITE_API_URL` unset.
- Use HTTPS in production. Refresh cookies are `HttpOnly`, `Secure`, and `SameSite=None`; browsers may block cross-site cookies, so sibling custom subdomains under one registrable domain are preferred for the client and API.
- Restrict the API to a single replica while rooms and rate-limit state are process-local. Persistent accounts, quizzes, likes, and game summaries live in PostgreSQL; active rooms do not.
- Configure the deployment platform to expose the server's configured bind port (7860 by default), keep secrets outside the repository, and allow WebSocket connections.

### Hugging Face API Space and Cloudflare Pages client

The root `Dockerfile` deploys only the Rust API to Space `Johny7d/kyum`, listening on port `7860`. The GitHub workflow `.github/workflows/deploy-hf-space.yml` verifies the corpus, runs Rust tests, builds the Docker image, then uploads a server-only bundle whenever relevant changes reach `main` (or when run manually). It adds Hugging Face Docker metadata to the Space README, switching the existing Gradio Space to Docker on its next upload.

1. Add a GitHub Actions repository secret named `HF_TOKEN`. It must have **write** access to `Johny7d/kyum`; do not put the token in source files or logs.
2. Keep runtime configuration in the Hugging Face Space settings: `DATABASE_URL`, `JWT_SECRET` (at least 32 bytes), and `ALLOWED_ORIGINS` containing the exact Cloudflare Pages origin. `IMGBB_API_KEY` is optional; `BIND_ADDR` defaults to `0.0.0.0:7860`.
3. For Cloudflare Pages, use the repository root as the project root, build command `npm ci && npm run build`, and output directory `client/dist` (also described by the root `wrangler.toml`). Set `VITE_API_URL` as a **Pages build-time** environment variable to `https://johny7d-kyum.hf.space`; add the Pages site origin to the Space's `ALLOWED_ORIGINS`.
4. Merge/push server changes to `main` to deploy automatically, or run **Deploy QuizBlast API to Hugging Face Space** manually from the `main` branch in the GitHub Actions tab. Deploy the client separately to Cloudflare Pages.

## API and architecture notes

The versioned HTTP API is rooted at `/api/v1`; `/health` is the process health check and `/api/docs` is a minimal API landing page. Socket.IO uses the `/socket.io` path and the default namespace. The client/server event contract is documented in [`docs/SOCKET_EVENTS.md`](docs/SOCKET_EVENTS.md), and implementation trade-offs are recorded in [`docs/DECISIONS.md`](docs/DECISIONS.md).

Quiz-list responses use ETags for anonymous public requests; the validator covers the full paginated representation, including `nextCursor`. Authenticated list responses are private and not stored. Public list and category responses also have a bounded stale-while-revalidate cache in the PWA service worker.

## License

This repository does not currently declare a project-wide software license. Third-party dependency licenses remain those of their respective authors.
