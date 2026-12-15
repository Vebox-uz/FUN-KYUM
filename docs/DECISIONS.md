# QuizBlast — architectural decisions

This document records deliberate choices where the product brief allowed alternatives. It is the first implementation artifact and is updated when an implementation constraint changes a choice.

## Product and deployment

- **Database:** Neon Postgres, accessed only by the Rust service through `DATABASE_URL`. Game rooms are ephemeral in-memory actors and are never stored as durable state. Local development uses a local Postgres instance rather than a second database implementation, so production and local semantics match.
- **Realtime transport:** Socket.IO over Engine.IO WebSocket/polling via `socketioxide` on the Rust server. The client uses `socket.io-client`; all gameplay commands and score changes are server-authoritative.
- **Space:** the Gradio SDK Space is a supervisor only. `space/app.py` runs a pinned, SHA-256-verified Linux binary on the one public port, 7860. It does not launch a Gradio UI or compile Rust at runtime.
- **Images:** image upload is proxied by the API to imgbb; only the API receives `IMGBB_API_KEY`. User images are validated before forwarding. Eight locally served, original illustrated JPEG covers are included for the offline demo quizzes, and a separate universal local cover is the fallback for quizzes without specific artwork; none of these covers depends on a remote image host.
- **Client:** React, TypeScript, Vite and a static PWA build. Cloudflare Pages serves the static `client/dist`; API requests use `VITE_API_URL`. No Pages Functions or Workers are required.

## Identity, sessions and room security

- **Anonymous play:** guests receive random per-session identities and signed, room-scoped rejoin tokens. Nicknames are display labels, not identity credentials.
- **PIN format:** six decimal digits from a cryptographically secure RNG. PIN is a discoverability code only; a separate high-entropy host secret authorizes host commands.
- **Refresh-token cookie:** use a rotating opaque refresh token in an `HttpOnly; Secure; SameSite=None` cookie for the Pages-to-HF deployment, with exact-origin credentialed CORS, CSRF origin checks, rotation/reuse detection and short-lived access JWTs held in memory. Third-party-cookie blocking (notably Safari privacy modes) is a known deployment constraint: prefer putting Pages and API on sibling custom subdomains under one registrable domain. The client shows a clear re-authentication path if cookie refresh is unavailable; it never falls back to putting a refresh token in `localStorage`.
- **Password hashing:** Argon2id; generic login errors; conservative account lockout and request throttles. No password-composition rules beyond a length floor and common-password rejection.
- **Rate limits and client addresses:** in-process per-IP/account/socket token buckets are scoped to a single API replica. IP and temporary host-session identifiers are HMAC-SHA256 pseudonyms keyed by `JWT_SECRET`, not raw addresses or socket IDs. The socket peer address is the default; only an explicit `TRUST_PROXY_HEADERS=true` enables `CF-Connecting-IP`, and deployment must block direct API access so callers cannot spoof that header. `X-Forwarded-For` is not trusted. Horizontally scaling the realtime service requires a shared limiter and Socket.IO adapter.

## Data and API

- **Question storage:** one `questions` table with validated JSONB for answer options, accepted answers and type-specific settings. This keeps type evolution manageable while retaining relational ownership, ordering, indexes and foreign-key integrity. Runtime validation is performed on every write and on seed input.
- **Quiz listing and engagement:** keyset/cursor pagination with stable `(created_at, id)` ordering and separate sort queries. Anonymous list responses use an ETag over the full `{items,nextCursor}` representation; authenticated lists are `private, no-store`. The PWA caches only public quiz lists and categories, not authenticated endpoints. Likes are represented by a unique `(user_id, quiz_id)` row and counters update in the same transaction. A solo play is counted after a valid answer is submitted; live play is counted after a host starts a room with a player present. The solo endpoint is rate-limited per keyed client-address hash, and merely viewing a quiz or creating an empty room does not count.
- **Account deletion and game summaries:** account deletion is a transaction that invalidates sessions, removes the user's likes and uploaded-image records, and detaches/soft-deletes their non-official quizzes. Completed live games store a compact summary (player count and top scores) with an `expires_at` value 90 days after completion, not per-answer data or raw IP addresses.
- **Socket events:** explicit event names and bounded JSON payloads, documented in `docs/SOCKET_EVENTS.md`. Client question payloads never include correctness data.
- **API errors:** a stable `{ "error": { "code", "message", "fields?" } }` envelope. Errors intended for players are safe and do not contain SQL, token, or internal exception details.

## Design and content

- **Visual system:** warm paper, ink, tomato, teal and marigold colors; geometric, shape-coded answers; system font stacks keep first paint fast and avoid runtime font downloads. Motion is reduced for `prefers-reduced-motion` and can be disabled by the UI.
- **Background art:** quiz themes use CSS motifs, with eight category-mapped raster covers for the demo library and one universal raster fallback for quizzes without specific artwork. Art is decorative only; labels and controls remain real text with accessible contrast.
- **Classroom teams:** a standalone, teacher-operated mode runs locally on one PC. Two named teams alternate one quiz question per turn; the teacher selects or enters the spoken answer, correct answers earn one point, and the higher score wins after all questions (a tied score is announced as a tie). There is no player join flow and no student device requirement.
- **Seed library:** source questions and explanations live in the deterministic Python generator; three checked-in distractor maps provide question-specific, topic- or grammar-form-matched alternatives for all 780 questions. The generator requires three distinct incorrect distractors per item and deterministically shuffles correct-answer positions to avoid a fixed pattern; a Python regression test checks the generated 52-quiz/780-question JSON, three-to-four-per-position balance, and absence of three identical answer positions in a row. The offline demo fallback includes all 52 quizzes and 12 dedicated English-grammar sets. Server-backed quiz counters begin at zero and change only after a successful like, a submitted solo/classroom answer, or a live game start. Offline starter quizzes also begin at zero; their likes and submitted solo/classroom plays are stored only in the current browser.

## Scope and operational constraints

- The backend is a single-replica process because the free Space is a single instance with ephemeral memory. Room state is lost on process restart; guests can rejoin only while that process and room are alive. Persistent quiz/account data remains in Postgres.
- A sleeping Space can still cold-start regardless of a keepalive ping. The client treats startup as a retryable state, and the keepalive workflow is best-effort rather than a promise of 24/7 availability.
- PR work is restricted to the active Arena branch for this session. Workflow files enforce review-oriented CI/deploy behavior, but the Arena-provided `arena/…` branch name cannot be renamed here; a sequence of separate feature branches is therefore not possible in this checkout.
