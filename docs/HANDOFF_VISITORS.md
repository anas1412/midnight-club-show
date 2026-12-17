# Handoff: visitor tracking

For the next agent (or person) working on this repo. Written 2026-12-16.

## What was asked

Identify connected users and recognise returning ones, without paying Vercel. Constraints the owner set:

- No public stats route.
- No database on the server (no SQLite, no KV). The server only writes log lines.
- The visitor list is built **locally** by fetching the logs and parsing them.
- The id is a hash of IP + User-Agent, not something the browser stores.
- Hosting stays on Vercel; the Cloudflare signalling Worker (`server/`) was deliberately left unchanged.

## What exists now

| Piece | File | Job |
|---|---|---|
| Log writer | `api/visit.mjs` | POST `{event: 'join'\|'leave', room, host}`. Same-origin only. Logs `{"mmc":"visit",event,visitor,room,host}`. `visitor` = first 16 hex of HMAC-SHA256(`VISITOR_SALT`, `ip|user-agent`). Returns 503 without the salt. |
| Client reporter | `src/net/visits.ts`, hooks in `src/net/session.ts` (`noteIn`/`noteOut`) | `join` once the host's room is claimed or a guest is welcomed; `leave` from `close()` (which runs on `pagehide`), sent with `sendBeacon`. Errors are swallowed. |
| Parser and list builder | `scripts/visitor-db.mjs` | Pure functions: `eventIn`, `merge`, `build`. A visit = a join more than 30 min after the visitor's last event. |
| Fetch script | `scripts/visitors.mjs` (`npm run visitors`) | Runs `vercel logs --json --since 1h`, merges into `data/visits.jsonl`, rebuilds `data/visitors.json`, prints a summary. `--watch` repeats every 10 min; `--report` reads only. |
| Tests | `tests/visitor-db.test.ts` | Parser, visit counting, online detection, merge de-duplication. |

## Things that will bite

1. **Vercel Hobby keeps runtime logs for 1 hour** (docs: vercel.com/docs/limits). The fetch must run more often than that, or events in the gap are gone. Log drains need Pro.
2. **Checked against real Vercel output on 2026-12-16:** `--query mmc` returns the visit lines, and `eventIn` reads them (the message is in `data.message`, the time in `data.timestamp`). The script now runs the CLI through the shell, because on Windows `npx` is a `.cmd` that `execFile` cannot start. What follows was the original warning:
   **The fetch script is untested against real Vercel output.** The record shape is not documented closely; `eventIn` searches the record for the message string. First real run: `npx vercel logs --json --environment production --since 1h | head`, and fix `eventIn`/`timeOf` if the message or time is somewhere else. The `--query mmc` filter in `visitors.mjs` is also a guess (the field names accepted by `--query` were not documented); drop it if it returns nothing.
3. **The id is weak by design.** Same person on another network or browser is a new visitor; people sharing a network and browser version collide. Do not describe it as identifying people.
4. **Leaves are best-effort.** `sendBeacon` can be dropped (crash, killed tab). `build()` treats someone with no leave as gone after 30 min.
5. **Rooms that fall back to PeerJS's public broker are still reported**, since reporting goes to our own function, not through the broker.
6. **Privacy:** only the hash is logged, never the IP or User-Agent. Rotating `VISITOR_SALT` resets all ids. If the site ever gets a privacy notice, mention this.

## To finish (1 and 2 done on 2026-12-16; 3 checked with a test POST)

1. Vercel project settings, Environment Variables: add `VISITOR_SALT` (long random string, e.g. `openssl rand -hex 32`) for Production. Redeploy (`npm run deploy`).
2. `npx vercel login` and `npx vercel link` on the machine that will fetch.
3. Join and leave a room on the live site, then run `npm run visitors` and check the visitor shows up. If it prints 0 events, see point 2 above.
4. Schedule it (cron every 30 min, or leave `npm run visitors -- --watch` running).

## Checks

```
npm ci && npm run typecheck && npm test
```

Last run (Node 22 in podman): typecheck clean, 117 tests passing. `api/visit.mjs` was also exercised directly: stable id per IP+UA, 403 other origin, 400 bad room, 405 GET, 503 no salt.

## Not done / ideas

- No dashboard; `data/visitors.json` is the interface.
- `visitors.json` rebuilds from all of `data/visits.jsonl` each run; fine for thousands of events, revisit if it grows large.
- Cloudflare Workers Logs (7 days free) would keep history longer and could see real disconnects, but that was rejected in favour of Vercel.
