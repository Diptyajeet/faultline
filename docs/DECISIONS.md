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
