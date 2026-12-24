# Progress

Read this first when you continue the work.

| Milestone | State |
|---|---|
| M1 Engine | done |
| M2 Editor | done |
| M3 Time travel | done |
| M4 Multiplayer and accounts | done |
| M5 Challenges and polish | done, except the ten-minute memory result |
| M6 Reviewer | in progress |
| M7 Release | |

## Commands

- `pnpm lint`, `pnpm typecheck`, `pnpm test`
- `pnpm --filter @faultline/engine test:browsers` checks that three browsers compute the same run
- `pnpm bench:engine` measures the engine in Node; `pnpm --filter @faultline/engine bench:browser` in a Web Worker

- `pnpm dev` starts the app. `pnpm build`, then `pnpm --filter @faultline/web test:e2e` tests the production build

`pnpm dev` starts the web app and the realtime server and prints the address. If a port is taken, it uses the next one. `pnpm bench:room` measures a room with 25 people.

## Known problems

None yet.
