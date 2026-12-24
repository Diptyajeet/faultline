# Faultline

Draw a system, send it traffic, break something, and see why it fails. Alone or together, in the browser.

![A database dies and takes the shop down. After going back in time and adding a replica, the same fault is survived.](docs/media/demo.gif)

Not deployed yet, so there is no live link. It runs on your computer with two commands.

> **A simplified teaching model.** Results show how designs behave in principle. They do not predict real production capacity or cloud bills.

## What it does

- **Build** with load balancers, services, databases, caches, queues and external APIs. Connections have timeouts, retries and circuit breakers.
- **Break** it while it runs: kill a server, slow a database, cut a connection, send ten times the traffic.
- **Go back in time.** Drag the timeline to any moment, add a fault there, and see another future.
- **Understand it.** A short text says what failed first and how it spread.
- **Work together.** Several people edit one design and watch the same run. Changes made offline are merged later.
- **Find weak points.** Fixed rules find common mistakes, prove each one with a fault, and offer a fix.
- **Solve six challenges** on a budget, scored by the server.

No account is needed. Without one, your work stays on your device.

## How it works

Rooms share the recipe of a run (design, seed, faults) and not its results. Every browser computes the run itself and gets the same result, bit for bit.

```mermaid
flowchart LR
  A[Your browser<br/>simulates in a Web Worker] <-->|design, seed, faults| R[Room<br/>Cloudflare Durable Object]
  B[Another browser<br/>simulates the same run] <-->|design, seed, faults| R
  A --> W[Next.js] --> P[(Postgres)]
```

[ARCHITECTURE.md](docs/ARCHITECTURE.md) follows one click through the whole system.

## Quick start

You need [Node.js](https://nodejs.org) 22 or newer and pnpm (`npm install -g pnpm`). The commands are the same in PowerShell and on Linux. In the folder of the project:

```
pnpm install
pnpm dev
```

Open the address that it prints. There is nothing to configure: no accounts, no Docker, and no internet after the installation.

| Command | Purpose |
|---|---|
| `pnpm test` | unit, property and integration tests |
| `pnpm lint`, `pnpm typecheck` | static checks |
| `pnpm build`, then `pnpm start` | the production version |
| `pnpm --filter @faultline/web test:e2e` | tests in a real browser, after `pnpm build` |

The browser tests need a browser once: `pnpm --filter @faultline/web exec playwright install chromium`.

## Measured results

Intel Core Ultra 5 125H, 16 GB RAM, Windows 11, 2026-12-24. [BENCHMARKS.md](docs/BENCHMARKS.md) has the commands and conditions. The last column shows the slowest repetition while other programs kept the computer busy.

| Measure | Result | Busy computer |
|---|---|---|
| Engine speed in a Web Worker | 1,416,306 events a second | not repeated |
| Drawing 50 components and about 2,000 dots | 60 frames a second | 54, with half the dots |
| Jumping to any moment of a 10-minute run | p95 32 ms | p95 32 ms |
| An edit reaches another person, 25 people in a room, all on one computer | p95 50.4 ms | p95 108.3 ms |
| Landing page on an imitated slow phone | LCP 0.79 s, CLS 0.001 | LCP 1.10 s, CLS 0.002 |

The engine is also checked against queueing theory: average waiting times agree with the M/M/1 and M/M/c formulas within 4%.

## Limitations

- The model has no processor, memory or bandwidth, only slots and times. Prices are invented. [ENGINE.md](docs/ENGINE.md) lists the differences from reality.
- No emails are sent, so addresses are not checked and a lost password cannot be reset.
- On a phone you can watch and break a design, but not edit it.
- The optional explanations by Claude were only tested with an imitated API, never with a real key.
- It was built and tested on Windows. The Linux checks are written for GitHub Actions but have not run yet.

## Documentation

[Architecture](docs/ARCHITECTURE.md) · [Engine](docs/ENGINE.md) · [Collaboration](docs/COLLABORATION.md) · [Decisions](docs/DECISIONS.md) · [Security](docs/SECURITY.md) · [Benchmarks](docs/BENCHMARKS.md) · [Study guide](docs/STUDY_GUIDE.md) · [Deployment](docs/OWNER_TODO.md) · [Changes](CHANGELOG.md)
