# Benchmarks

Every number comes from a script in this repository. Machine: Intel Core Ultra 5 125H, integrated graphics, 16 GB RAM, Windows 11.

| Measure | Target | Result | Command | Date |
|---|---|---|---|---|
| Engine speed in a Web Worker (chromium 161.0.8219.4) | 500,000 events a second | 1,416,306 | `pnpm --filter @faultline/engine bench:browser` | 2026-12-24 |
| Engine speed in Node 24.11.1 | none | 1,367,064 events a second | `pnpm bench:engine` | 2026-12-24 |

Each engine result is the median of three runs of five seconds on the design in `packages/engine/bench/design.ts`, with snapshots on.
