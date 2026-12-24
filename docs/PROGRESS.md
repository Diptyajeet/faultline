# Progress

Read this first when you continue the work.

| Milestone | State |
|---|---|
| M1 Engine | done |
| M2 Editor | done |
| M3 Time travel | in progress: saved replays are missing |
| M4 Multiplayer and accounts | |
| M5 Challenges and polish | |
| M6 Reviewer | |
| M7 Release | |

## Commands

- `pnpm lint`, `pnpm typecheck`, `pnpm test`
- `pnpm --filter @faultline/engine test:browsers` checks that three browsers compute the same run
- `pnpm bench:engine` measures the engine in Node; `pnpm --filter @faultline/engine bench:browser` in a Web Worker

- `pnpm dev` starts the app. `pnpm build`, then `pnpm --filter @faultline/web test:e2e` tests the production build

If a program already uses port 3000, start with `pnpm --filter @faultline/web exec next dev -p 3210`.

## Known problems

None yet.
