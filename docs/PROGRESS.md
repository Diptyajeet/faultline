# Progress

Read this first when you continue the work.

All milestones (M1 to M7) are done. This is version 1.0.0. The app is not hosted yet: [DEPLOYMENT.md](DEPLOYMENT.md) has the steps.

## Commands

| Command | Purpose |
|---|---|
| `pnpm dev` | the web app and the realtime server. If a port is taken, it uses the next one |
| `pnpm lint`, `pnpm typecheck`, `pnpm test` | the quick checks |
| `pnpm build`, then `pnpm --filter @faultline/web test:e2e` | browser tests against the production build |
| `pnpm --filter @faultline/engine test:browsers` | three browsers must compute the same run |
| `pnpm bench:engine`, `pnpm --filter @faultline/engine bench:browser`, `pnpm bench:room`, `pnpm bench:browser` | measurements for [BENCHMARKS.md](BENCHMARKS.md) |
| `pnpm media` | the pictures and the demo in `docs/media`, after `pnpm build` |

Browsers for the tests: `pnpm --filter @faultline/web exec playwright install`.

## Known problems

- The checks for Linux (`.github/workflows/ci.yml`) have never run, because the repository is not on GitHub yet.
- The explanations by Claude were never tried with a real key.
- The other limits are in the [README](../README.md#limitations) and in [SECURITY.md](SECURITY.md#known-gaps).

## Ideas for later

- Let the room refuse tokens that were signed before access was withdrawn.
- Withdraw a shared replay in the dashboard.
- Emails for checking addresses and resetting passwords.
