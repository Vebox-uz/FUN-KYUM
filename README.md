# QuizBlast

QuizBlast is a browser-based quiz platform for live multiplayer rounds and self-paced practice. The client is a React/TypeScript progressive web app; the API and authoritative real-time game server are written in Rust and use PostgreSQL for durable accounts and quizzes.

## What is included

- Public quiz discovery, search, category/difficulty filters, likes, and cursor pagination.
- Account registration and login, rotating refresh cookies, private quiz authoring, editing, duplication, and soft deletion.
- Live host/player rooms over Socket.IO, six-digit room codes, reconnectable sessions, server-owned timers and scoring, moderation controls, and a results podium.
- Solo practice plus a teacher-PC-only classroom mode for two alternating teams; the teacher enters spoken answers on one screen, awards one point per correct answer, and sees the winner at the end. No student devices, room PIN, or join flow is involved.
- A built-in 52-quiz public library with **15 questions per quiz** (780 total), including 12 English-grammar sets, automatically seeded into PostgreSQL on startup when missing and also bundled for offline browsing when the API is unreachable. Counts start at zero and update only after a like or a submitted solo/classroom answer.
- Eight original, locally served category-matched cover illustrations for the built-in quizzes, plus one universal local fallback cover for other quizzes; the PWA caches the assets.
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

3. Start the API and web client. The server runs migrations and automatically seeds the 16 categories and 52 built-in public quizzes when they are missing (run with `--seed` if you want to force-refresh existing seeded quizzes after regenerating `scripts/seed/quizzes.json`):

   ```sh
   cargo run --manifest-path server/Cargo.toml
   npm run dev
   ```

   (`make dev` starts both processes; `cargo run --manifest-path server/Cargo.toml -- --seed` refreshes the seeded catalog and exits.)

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

The Hugging Face ZeroGPU deployment uses a small Python/Gradio bridge in [`app.py`](app.py) in front of the existing Rust API. The Rust application, database schema, REST routes, and multiplayer game logic remain Rust; Python only manages the child process and proxies HTTP, Socket.IO polling, and WebSocket traffic.

## Environment configuration

The complete example is [`server/.env.example`](server/.env.example).

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection URL; include the provider's required TLS options. |
| `JWT_SECRET` | Yes | At least 32 bytes. Signs access tokens and keys privacy-preserving HMAC identifiers for IP and host-session rate limits. Rotating it invalidates access tokens and changes those pseudonymous identifiers. |
| `ALLOWED_ORIGINS` | Recommended | Comma-separated, exact browser origins such as `https://quiz.example.com`; do not use `*` with credentialed cookies. Include the local Vite origin during local development. |
| `TRUST_PROXY_HEADERS` | No (default `false`) | When `false`, rate limits and room bans use the socket peer address and device country metadata is not read from proxy headers. The Gradio Space wrapper sets this to `true` only for the loopback-only Rust child process, and sanitizes the Hugging Face ingress's `X-Forwarded-For` into `CF-Connecting-IP`; direct user-supplied client-IP headers are discarded. When enabled behind a trusted Cloudflare edge, only `cf-ipcountry` supplies the device's IP-derived country. Do not enable it in a deployment where clients can reach the Rust listener directly. |
| `IMGBB_API_KEY` | No | Enables server-proxied image uploads. Keep the key in server-side secrets only. |
| `BIND_ADDR` | No | Listener address; defaults to `0.0.0.0:7860`. |
| `RUST_LOG` | No | `tracing` filter, for example `info,tower_http=info,sqlx=warn`. |
| `NODE_ENV` | No | Runtime environment marker. |

`TRUST_PROXY_HEADERS` is an explicit trust boundary, not a convenience switch. Outside the Gradio Space bridge, enable it only when the Rust listener cannot be reached directly and the trusted proxy overwrites the client-IP header. The Space bridge binds Rust to loopback and replaces untrusted client-IP headers before forwarding requests.

The bundled Workers and Gradio proxies strip `CF-IPCountry` and legacy Cloudflare location headers before forwarding to the Hugging Face API; a browser cannot supply a country through those paths. IP-derived country is populated only in a deployment whose trusted Cloudflare edge explicitly overwrites both `CF-Connecting-IP` and `CF-IPCountry` and whose Rust configuration has `TRUST_PROXY_HEADERS=true`. Otherwise the country field remains empty.

## Seed library

The checked-in generated corpus is [`scripts/seed/quizzes.json`](scripts/seed/quizzes.json). Question and explanation source lives in [`scripts/build_seed_library.py`](scripts/build_seed_library.py); question-specific distractors live in [`scripts/seed/distractors_01_20.json`](scripts/seed/distractors_01_20.json), [`scripts/seed/distractors_21_40.json`](scripts/seed/distractors_21_40.json), and [`scripts/seed/grammar_distractors.json`](scripts/seed/grammar_distractors.json). Regenerate deterministically with:

```sh
python3 scripts/build_seed_library.py
```

For a manual content pass, `python3 scripts/review_seed_library.py` prints every prompt, answer, and distractor; add `--round 1` (through `--round 52`) to inspect one round at a time.

The generator requires exactly three distinct incorrect distractors per question, prevents the correct answer from appearing twice, deterministically shuffles correct-answer positions (balanced 3–4 times per option per quiz, with no run of three), and validates the 52-quiz/780-question shape and server-facing limits. `npm test` runs Python corpus-sync and answer-position tests before the client tests, so source, curated choices, answer order, and checked-in JSON cannot silently drift. The Rust server validates every quiz and question before applying the seed; run seeding again after regenerating JSON to update the official library idempotently.

## Production build and deployment notes

- Build the static client with `npm run build`; publish `client/dist` from a static host such as Cloudflare Pages.
- The Hugging Face deployment exposes the Rust API through a Gradio Space bridge. Set `VITE_API_URL` to the Space origin (for example, `https://johny7d-kyum.hf.space`) **at client build time** and configure that exact client origin in the Space's `ALLOWED_ORIGINS`. The bridge supports HTTPS requests under `/api/v1` and both Socket.IO polling and WebSocket upgrades under `/socket.io`.
- For any other same-origin reverse proxy, route `/api/v1` and `/socket.io` to the Rust service and leave `VITE_API_URL` unset.
- Use HTTPS in production. Refresh cookies are `HttpOnly`, `Secure`, and `SameSite=None`; browsers may block cross-site cookies, so sibling custom subdomains under one registrable domain are preferred for the client and API.
- Restrict the API to a single replica while rooms and rate-limit state are process-local. Persistent accounts, quizzes, likes, and game summaries live in PostgreSQL; active rooms do not.
- For a non-Space deployment, expose the configured Rust bind port, keep secrets outside the repository, and allow WebSocket connections. The Hugging Face bridge listens on port `7860`; its Rust child is private on loopback port `7861`.

### Hugging Face ZeroGPU Space and Cloudflare Pages client

Space `Johny7d/kyum` must use the **Gradio SDK** while its hardware remains **ZeroGPU** (`zero-a10g`). The workflow `.github/workflows/deploy-hf-space.yml` tests the HTTP/WebSocket proxy, runs the Rust tests, builds and smoke-tests a non-PIE, fully static Rust binary, then uploads that binary with the Python Gradio bridge. Its Space metadata declares `sdk: gradio`; it does not deploy a Docker Space or replace ZeroGPU with CPU hardware. The Python bridge does not reimplement game logic: PostgreSQL, account/quiz routes, and the authoritative Rust Socket.IO game server remain unchanged.

1. Add a GitHub Actions repository secret named `HF_TOKEN`. It must have **write** access to `Johny7d/kyum`; do not put the token in source files or logs.
2. Keep runtime configuration in the Hugging Face Space settings: `DATABASE_URL`, `JWT_SECRET` (at least 32 bytes), and `ALLOWED_ORIGINS` containing the exact browser-client origin. `IMGBB_API_KEY` is optional. The Python process listens on the Space port, while the Rust child listens only on loopback. The bridge sanitizes client-IP headers from the Hugging Face ingress before enabling Rust's proxy-header trust. It imports the SDK-matched, pinned `spaces==0.52.1` package before Gradio, wires an invisible no-op `@spaces.GPU` callback to a hidden Gradio event with a small public Gradio API endpoint, and explicitly calls `spaces.zero.startup()` before custom Uvicorn startup (skipping the middleware's duplicate report); these are required for ZeroGPU startup detection. Gradio is mounted with `ssr_mode=False` because Spaces set `GRADIO_SSR_MODE=true` by default, which otherwise makes Gradio 6 launch a Node SSR proxy on port `7860` during mount (before the ZeroGPU startup report and before Uvicorn binds the port, causing `[Errno 98] address already in use` and startup failure). Normal API and multiplayer traffic never calls the probe, so it does not consume GPU quota. Keep this probe and its Gradio event mounted, or ZeroGPU may fail startup with `No @spaces.GPU function detected during startup`.
3. For Cloudflare Workers, set the project **Root directory** to `client`, **Build command** to `npm run build`, and **Deploy command** to `npx wrangler deploy` (using [`client/wrangler.toml`](client/wrangler.toml), which serves `./dist` with SPA fallback routing, sets `compatibility_date`, and runs [`client/worker.mjs`](client/worker.mjs) only on `/api/v1`, `/api/docs`, `/health`, and `/socket.io`; [`client/.nvmrc`](client/.nvmrc) pins Node 22.22.0). Keep `VITE_API_URL` unset on Workers builds so browser HTTP and Socket.IO traffic stays same-origin and proxies to `API_ORIGIN` (default `https://johny7d-kyum.hf.space`): Hugging Face Spaces' reverse proxy omits `Access-Control-Allow-Credentials` on cross-origin responses, so direct browser calls with `credentials: 'include'` fail CORS preflight. Proxying keeps the rotating `HttpOnly; Secure` refresh cookie first-party and forwards `Origin` unchanged, so keep the deployed site origin (e.g. `https://quiz.vebox.uz`) in the Space's `ALLOWED_ORIGINS`. Deploying from the repository root with `npm run build` and `npx wrangler deploy` is also supported via the root [`wrangler.toml`](wrangler.toml).
4. Merge/push changes to `main` to deploy automatically, or run **Deploy QuizBlast Gradio Space** manually from the `main` branch in the GitHub Actions tab. Deploy the browser client separately to Cloudflare Pages. Keep the Space's assigned hardware set to ZeroGPU in its Hugging Face settings; `suggested_hardware` in Space metadata is descriptive and does not assign hardware.

## API and architecture notes

The versioned HTTP API is rooted at `/api/v1`; `/health` is the process health check and `/api/docs` is a minimal API landing page. Socket.IO uses the `/socket.io` path and the default namespace. The client/server event contract is documented in [`docs/SOCKET_EVENTS.md`](docs/SOCKET_EVENTS.md), and implementation trade-offs are recorded in [`docs/DECISIONS.md`](docs/DECISIONS.md).

Quiz-list responses use ETags for anonymous public requests; the validator covers the full paginated representation, including `nextCursor`. Authenticated list responses are private and not stored. Public list and category responses also have a bounded stale-while-revalidate cache in the PWA service worker.

## License

This repository does not currently declare a project-wide software license. Third-party dependency licenses remain those of their respective authors.
