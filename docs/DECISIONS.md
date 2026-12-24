# Decisions

Newest at the bottom. Each entry says what was chosen, what else was possible, and why.

## Tools

- **pnpm 10 instead of 12.** pnpm 12 renamed its launcher, and the Corepack 0.34 that ships with Node 24.11 cannot start it. A newer Corepack needs a newer Node.
- **TypeScript 6.0 instead of 7.** typescript-eslint supports versions below 6.1.
- **Vitest 4 instead of 5.** Cloudflare's test pool for Workers requires Vitest 4.
- **Packages are used as TypeScript source**, without a build step. Next.js, Wrangler, Vitest and tsx all compile it themselves.
- **Extra development tools:** ESLint, tsx (runs TypeScript scripts) and esbuild (bundles the engine for browser tests).

## Engine

- **Plain TypeScript, no WebAssembly.** The TypeScript engine is well above the target in Node and in a Web Worker (see BENCHMARKS.md). The target was 500,000.
- **Events and calls live in typed arrays, everything else in plain objects.** Snapshots and checksums are then simple copies. The rest of the engine stays easy to read.
- **Own logarithm from basic arithmetic** instead of precomputed tables. It is exact in every browser for the same reason and needs no table of constants.
- **Faults are not in the event queue.** They wait in their own sorted list. A fault that arrives late therefore cannot change the order of anything before it.
- **At equal times, a fault comes before events.** Any fixed rule works; this one is easy to explain.
- **Components are sorted by id.** Two browsers may list the same shared design in different orders and must still agree.
- **A service has one waiting line for all instances.** This matches the M/M/c model and can be checked against theory. Real systems often have one line per instance and do slightly worse.
- **A service calls its connections one after another** and keeps its slot meanwhile. Parallel calls would hide the way slow databases exhaust services.
- **Caches are read-through:** the database is connected behind the cache. This makes cache failures and bypass easy to see.
- **A lost message without a timeout is noticed after 60 seconds.** Otherwise the caller would wait for ever.
- **Particles are drawn from recorded counts, not from individual requests.** The picture is then a pure function of the moment, so scrubbing needs no replay.
- **Prices are invented round numbers.** They rank designs sensibly but are not any provider's prices.

## Editor

- **Yjs from the first version of the editor.** Undo, saving on the device and multiplayer then share one document, and nothing has to be rewritten for multiplayer.
- **Merge problems are repaired when reading, not by writing.** If every client wrote its repairs back, they would react to each other for ever.
- **Scrubbing reads recorded measurements.** A frame every 0.1 simulated seconds is small enough to keep in memory, so going back needs no new simulation. Snapshots are used for late faults and for checksums.
- **Dots take 0.9 seconds to travel, whatever the latency.** Real latencies are too short to see. The interface says that dots are slowed down.
- **On phones, designs run from top to bottom.** From left to right they would be too small to read.
- **`/new` is a plain redirect, linked with `<a>`.** Next.js 16.5 did not follow a redirect from inside a page during client navigation.
- **`style-src 'unsafe-inline'` in the Content Security Policy.** The canvas positions components with style attributes, which nonces cannot cover. Scripts need a nonce.
- **Extra packages:** y-indexeddb (saving on the device), lucide-react (interface icons), Fontsource (local fonts), eslint-plugin-react-hooks.
- **The React rule `set-state-in-effect` is off.** Our effects create a worker or a document and hand it to state, which the rule forbids.

## Time travel

- **A replay is the run record, not a recording.** It holds the design, the seed and the faults, a few kilobytes in all, and every browser computes the run again.
- **A replay opens at the moment where it was saved,** paused, so the markers and the explanation are there at once.
- **Replays on the device are kept in local storage,** at most 40. They are too small to need IndexedDB.

## Rooms and accounts

- **Own room server and client instead of y-partyserver.** Both together are about 500 lines on top of y-protocols. That gives full control over viewer checks, limits, hibernation and clocks, and every line can be explained.
- **Two roles by link.** The owner chooses what anyone with the link may do: nothing, watch or edit. There are no invitations by email, because that needs an email service.
- **A changed role takes effect at once.** The web server asks the room to close its connections, and everyone comes back with a new token. A connection also ends after one hour.
- **Tokens travel as a WebSocket subprotocol,** because browsers cannot set headers there and addresses end up in logs.
- **Cursors are combined for 40 ms in the room.** Sent one by one, 25 people cause about 9000 messages a second, and in our test the room could not keep up.
- **Private and unknown designs give the same page.** Nobody can find out whether an id exists.
- **Names in a room come from the token.** The room refuses awareness that uses another person's name.
- **The web server keeps a copy of each design** for the dashboard, for sharing and for starting a new room. The room's document is ahead of it by a second or two.
- **Guests become anonymous users only when they share.** Their work is deleted after 30 quiet days, and moves to their account if they sign up.
- **No email service, so no address check and no "forgot password".** Listed under limitations.
- **Postgres through `pg`** and not Neon's own driver. It works with any Postgres.
- **Extra packages:** pg, drizzle-kit, lib0 and y-protocols (used by Yjs itself), wrangler, @cloudflare/vitest-plugin, @cloudflare/workers-types.

### Will the free plan of Cloudflare do?

Limits read on 2026-12-24 in the documentation of Durable Objects: 100,000 requests, 13,000 GB-s and 100,000 written rows a day. Twenty incoming messages count as one request.

| Limit | Our use | Enough for |
|---|---|---|
| Requests: 2,000,000 messages a day | at most 20 messages a second for each person who is moving something | 27 hours of constant movement a day, shared by everyone |
| Duration: 13,000 GB-s | 0.125 GB while a room is awake, nothing while it hibernates | 28 hours of active rooms a day |
| Rows: 100,000 written | at most one a second for each room being edited, and one more for merging | about 14 hours of constant editing a day |

So the plan is fine for a portfolio project and small groups. When a limit is reached, the editor says that live collaboration is unavailable and keeps working on the device.

## Challenges and polish

- **Scores come only from the server.** The browser sends a design, never a result. Five fixed seeds are run, and every goal must be reached with each of them. The worst run counts.
- **Limits for scoring:** 6 million events, 8 seconds, two at once in each server process and 20 attempts a minute for each address. The known solutions need under one second.
- **The outside world is fixed.** Players cannot change the traffic, make the required work faster, or use a queue where people wait for an answer. Without these rules the cheapest answer would be to remove the work.
- **Points:** 70 for reaching every goal, and up to 30 more for spending less, with all 30 for half of the budget. Without passing, at most 60.
- **Practice uses the first seed.** Faults are the same in every run of a challenge.
- **The number of dots adapts in both directions.** One long pause used to halve the dots for good. Now a pause counts little, and the dots come back when drawing is smooth.
- **Close markers on the timeline become one,** because overlapping buttons are hard to hit.

## Reviewer

- **Fixed rules come first.** They always give the same answer, cost nothing and can be tested. Each rule has a test design that triggers it and one that does not. The tests also run the proof and the fix through the engine.
- **"Prove it" is a normal run** with one scripted fault after 3 seconds. The existing explanation of a run is the proof.
- **Only parts with traffic are reviewed.** A lone server is fine behind a balancer with health checks and other targets, and behind a queue, because its work waits.
- **Challenges do not show weak points,** because that would give the answer away.
- **The language model never sees names or ids.** It gets `[n1]` and `c1`, and the server puts the names back. So a component name cannot contain an instruction for the model, and names stay private.
- **Suggestions are only changes of existing settings.** The server drops those that do not pass the schema, the browser checks again, and nothing changes without a click.
- **Extra package `@anthropic-ai/sdk`:** the official library for the optional explanations. The model is `claude-opus-5-6` with low effort. If its safety check declines, the API may answer with another Claude model (`fallbacks: "default"`).
- **Limits for explanations:** 10 an hour for each address and 200 a day for the whole server, counted in the database. Without a database there are no explanations.
- **Long explanations of a run keep their end.** Before, only the first 12 steps were shown, so a late recovery was missing.

## Release

- **The web server keeps the Yjs document next to the plain copy of a design.** Before, a visitor who came before the owner's document rebuilt it from the plain copy, and a deletion could come back after merging. A test that only failed on a busy computer showed this. Very large designs are saved without the document, because the size of a request is limited.
- **The simulation is loaded when a design opens** and not at the first Play. Otherwise a run could not start after losing the connection.

- **The pictures in the README are made by a script** (`pnpm media`), so they can be made again after a change. They are looked at by a person and not compared pixel by pixel, because fonts and graphics cards differ between computers. The accessibility tests open the same screens in both themes on every push.
- **Extra package `sharp`,** only for development. Next.js already installs it. It turns the recorded pictures into a GIF, so no video program is needed.
- **MIT license.** Anyone may use, change and share the code, as long as the license text stays with it.
