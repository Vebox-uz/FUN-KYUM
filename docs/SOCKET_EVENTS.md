# Socket.IO events

QuizBlast uses the default Socket.IO namespace at `/` and the Engine.IO path `/socket.io`. The client supports WebSocket with polling fallback. Acknowledged commands use this envelope:

```json
{"ok": true, "data": {}}
{"ok": false, "error": {"code": "validation_error", "message": "A safe, user-facing explanation."}}
```

Each command below that takes an acknowledgment returns its operation result in `data`. Tokens are opaque, random secrets; store them only in the active browser session and never log or share them. Host actions require the `hostToken`; reconnects use the distinct `rejoinToken` returned at room creation/join.

## Client-to-server commands

| Event | Payload | Result / behavior |
| --- | --- | --- |
| `host:create` | `{ "quizId": "<quiz UUID>" }` | Creates a room. Returns `{ roomId, pin, hostToken, rejoinToken, title }`. |
| `player:join` | `{ "pin": "123456", "nickname": "…" }` | Joins an open lobby. Returns `{ roomId, playerId, rejoinToken, title }`. |
| `session:resume` | `{ "roomId": "<UUID>", "token": "<rejoin token>", "role": "host" \| "player" }` | Reattaches the host or player to its live room. Replays lobby data and active question/locked/results data when applicable. |
| `player:answer` | `{ "answer": "option-id" }`, a number, or a list of option IDs | Submits one answer for the open question. An accepted answer cannot be changed. |
| `player:leave` | No payload | Marks the player as disconnected while retaining their in-room identity/score. |
| `react:emoji` | `{ "reaction": "clap" \| "spark" \| "heart" \| "wow" }` | Broadcasts a permitted player reaction to the room. |
| `host:start` | `{ "hostToken": "…" }` | Starts a non-empty lobby. |
| `host:next` | `{ "hostToken": "…" }` | Advances after question results. The final advance opens the podium. |
| `host:skip` | `{ "hostToken": "…" }` | Closes the currently open question and reveals results. |
| `host:pause` | `{ "hostToken": "…" }` | Pauses a countdown or open question. |
| `host:resume` | `{ "hostToken": "…" }` | Resumes a paused countdown or question, preserving remaining time. |
| `host:lock` | `{ "hostToken": "…", "locked": true \| false }` | Locks/unlocks the lobby to new joins. |
| `host:kick` | `{ "hostToken": "…", "playerId": "…", "ban": true \| false }` | Removes a player; `ban` defaults to `true` and blocks the nickname and hashed IP from rejoining that room. |
| `host:end` | `{ "hostToken": "…" }` | Ends the game and opens the podium. |
| `ping:sync` | `{ "clientSent": <milliseconds> }` | Returns the echoed client time and server time for clock-offset estimation. |

Host command results use `{ "accepted": true }`. Acknowledged actions may fail with a stable error code such as `validation_error`, `conflict`, `unauthorized`, `forbidden`, `room_not_found`, `rate_limited`, or `unavailable`.

## Server-to-client events

| Event | Payload | Audience / notes |
| --- | --- | --- |
| `lobby:update` | `{ pin, roomId, title, players, liveCount, answeredCount, locked, state }` | Room members. `players` contains public nickname, connection state, score, answered flag, and rank. |
| `game:countdown` | `{ endsAt, serverNow }` | Room members. Times are Unix milliseconds from the server clock. |
| `question:show` | `{ question: { id, type, prompt, options, timerSeconds, points, imageUrl }, questionIndex, questionCount, endsAt, serverNow, answered }` | Room members. `questionIndex` is zero-based; correctness data and explanations are deliberately omitted. |
| `question:locked` | `{ serverNow, explanation }` | Room members when the answer window closes. |
| `question:results` | Host: `{ distribution, answeredCount, leaderboard, explanation, correctAnswer, correctOptionId, serverNow }`; player: `{ score, rank, streak, wasCorrect, explanation, correctAnswer, leaderboard, serverNow }` | Sent individually to the host and each player. Only after lock does the server reveal correctness. |
| `leaderboard:update` | `{ leaderboard }` | Room members after scoring. |
| `game:podium` | `{ leaderboard, serverNow }` | Room members at game end. A compact summary is persisted to `game_history`. |
| `game:paused` | `{ serverNow, reason? }` | Room members when the host pauses or disconnect grace expires. |
| `game:resumed` | `{ serverNow, endsAt? }` | Room members after a pause ends. |
| `react:emoji` | `{ playerId, nickname, reaction, serverNow }` | Room members; emitted after a valid player reaction. |
| `room:closed` | `{ reason }` | Room members when a host closes the room or an expiry policy removes it. |
| `session:replaced` | `{}` | Sent to an older connection when the same host/player rejoins elsewhere. |

## Operational notes

- Room IDs, host secrets, and player rejoin secrets are separate. Knowing the six-digit PIN alone does not authorize host actions or restore a player identity.
- Questions and scoring are server-authoritative. The server does not send an answer key during `question:show`.
- Room and rate-limit state are process-local; keep the API to one replica unless shared storage and a Socket.IO adapter are added.
- IP rate-limit and ban identifiers are HMAC hashes. Proxy headers are ignored unless `TRUST_PROXY_HEADERS=true` and the deployment has restricted direct API access to a trusted Cloudflare edge.
