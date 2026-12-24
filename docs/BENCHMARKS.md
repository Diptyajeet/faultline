# Benchmarks

Every number comes from a script in this repository. Machine: Intel Core Ultra 5 125H, integrated graphics, 16 GB RAM, Windows 11.

| Measure | Target | Result | Command | Date |
|---|---|---|---|---|
| Engine speed in a Web Worker (chromium 161.0.8219.4) | 500,000 events a second | 1,416,306 | `pnpm --filter @faultline/engine bench:browser` | 2026-12-24 |
| People editing one room | 25 | 25 for 20 seconds, no connection lost, all documents equal | `pnpm bench:room` | 2026-12-24 |
| An edit reaches another person | p95 under 150 ms | p95 50.4 ms, median 21.7 ms | `pnpm bench:room` | 2026-12-24 |
| Drawing 50 components and 2,000 visible dots (Chromium 161, Intel Arc Graphics (integrated)) | 60 frames a second | 60.0, slowest 1% of frames above 16.8 ms, median 2,005 dots | `pnpm bench:browser` | 2026-12-24 |
| Scrubbing to any point in a 10-minute run | under 150 ms | p95 32 ms, slowest 32 ms of 60 jumps | `pnpm bench:browser` | 2026-12-24 |
| Landing page on a slowed-down phone | LCP under 2.5 s, CLS under 0.1 | LCP 0.79 s, CLS 0.001 (median of 5) | `pnpm bench:browser` | 2026-12-24 |
| Editor memory while a run plays for 10 minutes | no steady growth | between 11.4 and 12.7 MB, 12.5 MB after 1 minute, 11.7 MB after 10 | `pnpm bench:browser memory` | 2026-12-24 |
| Engine speed in Node 24.11.1 | none | 1,367,064 events a second | `pnpm bench:engine` | 2026-12-24 |

Each engine result is the median of three runs of five seconds on the design in `packages/engine/bench/design.ts`, with snapshots on.

The room test runs the server and all 25 people on this one computer, so it contains no internet delay. Everyone moves their cursor 15 times a second and makes one edit a second. Other programs were running on the computer.

The browser measurements use the production build (`pnpm build` first). The phone is imitated: a processor slowed down four times, and a connection with 1.6 Mbit/s and 150 ms delay. It is not a real phone. Scrubbing is timed from pressing the mouse button to the frame after the new moment is shown.

Memory is the JavaScript heap of the page after a forced garbage collection, once a minute. It does not include the Web Worker or the memory of the graphics card.
