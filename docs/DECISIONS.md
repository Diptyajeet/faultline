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
