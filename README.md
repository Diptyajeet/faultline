<div align="center">

# Faultline

**Design a system, send it traffic, break it, and see exactly why it fails.**

A multiplayer system design simulator that runs in the browser.

### [Open Faultline →](https://faultline-seven-tau.vercel.app)

[![CI](https://github.com/Diptyajeet/faultline/actions/workflows/ci.yml/badge.svg)](https://github.com/Diptyajeet/faultline/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)](tsconfig.base.json)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-5fa04e?logo=nodedotjs&logoColor=white)](.nvmrc)

[Quick start](#quick-start) · [Features](#features) · [How it works](#how-it-works) · [Results](#measured-results) · [Documentation](#documentation)

<img src="docs/media/demo.gif" width="900" alt="A database dies and takes a shop down. After going back in time and adding a replica, the shop recovers from the same fault.">

<sub>A database dies and the whole shop fails. Go back in time, add a replica, and the shop recovers by itself.</sub>

</div>

## Why Faultline?

System design is usually learned from still diagrams. A diagram does not show what happens when a database slows down, or how retries turn a small problem into an outage.

In Faultline the diagram runs. You see the requests, cause the failure yourself, and test your fix against the same failure.

> [!NOTE]
> Faultline is a **simplified teaching model**. It shows how designs behave in principle. It does not predict real production capacity or cloud bills.

## Features

| Feature | What you can do |
|---|---|
| **Build** | Connect load balancers, services, databases, caches, queues and external APIs. Set timeouts, retries and circuit breakers. |
| **Break** | Kill a server, slow a database, cut a connection, or send ten times the traffic while the system runs. |
| **Rewind** | Go back to any moment, add a fault there, and watch a different future. |
| **Understand** | Read what failed first and how the failure spread. |
| **Collaborate** | Edit a design and watch the same run together. Changes made offline are merged later. |
| **Review** | Find common weak points, prove each one with a fault, and apply the suggested fix. |
| **Practise** | Repair six failing systems on a budget. The server scores your design. |

No account is needed. Until you share a design or sign in, it stays on your device.

<table>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/editor-dark.png"><img src="docs/media/editor-light.png" alt="The editor after a database died, with an explanation of the failure"></picture></td>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/challenges-dark.png"><img src="docs/media/challenges-light.png" alt="The list of six challenges, each with a budget"></picture></td>
</tr>
<tr>
<td align="center"><sub>The editor explains a failure step by step</sub></td>
<td align="center"><sub>Six challenges, each with a budget</sub></td>
</tr>
</table>

## Quick start

The quickest way is the [live site](https://faultline-seven-tau.vercel.app). To run it on your own computer:

You need [Node.js](https://nodejs.org) 22 or newer and [pnpm](https://pnpm.io) (`npm install -g pnpm`).

```bash
git clone https://github.com/Diptyajeet/faultline.git
cd faultline
pnpm install
pnpm dev
```

Open the address that it prints. The web app, the realtime server and a local database start together. You need no accounts, no Docker and no settings.

**First thing to try:** choose the "Online shop" design and press **Prove it** under "Weak points".

## How it works

People in a room share the **recipe** of a run and not its results: the design, a random seed and the faults. Every browser simulates the run itself and gets the same result, bit for bit.

```mermaid
flowchart LR
  A["Your browser<br/>simulates the run"] <-->|"design, seed, faults"| R["Room<br/>Cloudflare Durable Object"]
  B["Another browser<br/>simulates the same run"] <-->|"design, seed, faults"| R
  A -->|"accounts, saved designs"| W["Web server<br/>Next.js"]
  W --> P[("Postgres")]
```

- **The simulation costs the server nothing.** It runs in a Web Worker in each browser.
- **Going back is instant.** Showing another moment only reads stored measurements.
- **Working offline is safe.** Designs are [Yjs](https://yjs.dev) documents, which merge changes in any order.

[Architecture](docs/ARCHITECTURE.md) follows one click through the whole system.

### Built with

| Part | Technology |
|---|---|
| Simulation engine | TypeScript without any dependencies |
| Web app | Next.js, React, Tailwind CSS, React Flow, PixiJS |
| Collaboration | Yjs, Cloudflare Durable Objects, WebSockets |
| Accounts and data | Better Auth, Drizzle ORM, Postgres (PGlite for local work) |
| Quality | Vitest, fast-check, Playwright, axe, ESLint, GitHub Actions |

### Project structure

```text
apps/
  web/          pages, editor, accounts and API
  realtime/     room server for collaboration
packages/
  engine/       the simulation
  shared/       schemas, shared document, reviewer
  challenges/   challenges and scoring
docs/           documentation
```

## Measured results

Measured on a laptop (Intel Core Ultra 5 125H, 16 GB RAM, Windows 11) on 2026-12-24.

| Measure | Quiet computer | Busy computer |
|---|---|---|
| Simulation speed in a Web Worker | 1.4 million events a second | not measured |
| Drawing 50 components with about 2,000 moving dots | 60 frames a second | 54, with half the dots |
| Jumping to any moment of a 10-minute run (p95) | 32 ms | 32 ms |
| An edit reaching another person, 25 people in one room (p95) | 50 ms | 108 ms |

The room test runs on one computer, so it contains no internet delay. [Benchmarks](docs/BENCHMARKS.md) has the commands, the conditions and all results.

The engine is also checked against queueing theory. Its average waiting times agree with the M/M/1 and M/M/c formulas within 4%.

## Development

| Command | Purpose |
|---|---|
| `pnpm dev` | start everything for development |
| `pnpm lint` and `pnpm typecheck` | check the code |
| `pnpm test` | run the unit, property and integration tests |
| `pnpm build` and `pnpm start` | build and run the production version |
| `pnpm --filter @faultline/web test:e2e` | run the browser tests, after `pnpm build` |

The browser tests need a browser once: `pnpm --filter @faultline/web exec playwright install chromium`.

## Limitations

- The model has no processor, memory or bandwidth limits, and its prices are invented. [Engine](docs/ENGINE.md) lists the differences from reality.
- The app sends no email, so addresses are not verified and passwords cannot be reset.
- On a phone you can watch and break a design, but not edit it.
- The optional AI explanations were only tested with an imitated API.

## Documentation

| Document | Contents |
|---|---|
| [Architecture](docs/ARCHITECTURE.md) | how a click becomes a shared simulation |
| [Engine](docs/ENGINE.md) | the simulation, its components and its assumptions |
| [Collaboration](docs/COLLABORATION.md) | merging, shared runs and reconnecting |
| [Security](docs/SECURITY.md) | threats, protections and known gaps |
| [Decisions](docs/DECISIONS.md) | choices and their reasons |
| [Benchmarks](docs/BENCHMARKS.md) | measurements and how to repeat them |
| [Study guide](docs/STUDY_GUIDE.md) | a reading order for the code and 25 questions with answers |
| [Deployment](docs/DEPLOYMENT.md) | hosting it yourself |
| [Changelog](CHANGELOG.md) | what changed in each version |

## License

[MIT](LICENSE) © 2026 Diptyajeet Kar
