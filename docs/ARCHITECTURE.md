# Architecture

## The main idea

Rooms share **what to simulate**, not the simulation. A run is a small record: a frozen design, a seed, the faults, and the playback position. Every browser computes the run itself and gets the same result, bit for bit.

This has three effects. The server does almost nothing. A replay is a few kilobytes. And everything works offline.

```mermaid
flowchart LR
  subgraph Browser
    UI[Editor] <--> Doc[Shared document, Yjs]
    Doc --> Sim[Simulator]
    Sim <--> Worker[Web Worker with the engine]
    Doc <--> Device[(IndexedDB)]
  end
  Doc <-->|WebSocket| Room[Room: Durable Object with SQLite]
  UI -->|HTTPS| Web[Next.js]
  Web --> DB[(Postgres)]
  Web -->|signed token| UI
```

## From a click to a shared simulation

Somebody presses "Kill it" on a database while another person watches.

1. **The click** calls `injectFault` in [actions.ts](../apps/web/src/components/editor/actions.ts). It makes a fault with an id, a type, a target and the current simulated time.
2. **The document.** `addFault` in [design-doc.ts](../packages/shared/src/design-doc.ts) stores it under its own key in the shared Yjs document.
3. **Two things follow at once.** The document saves itself on the device. And [connection.ts](../apps/web/src/room/connection.ts) collects changes for 50 ms and sends them to the room.
4. **The room** ([room.ts](../apps/realtime/src/room.ts)) checks that the sender may write, applies the change, passes it on, and saves it within a second.
5. **Each browser**, also the one that clicked, sees the new run record. [simulator.ts](../apps/web/src/sim/simulator.ts) sends the new fault to its worker.
6. **The worker** ([worker.ts](../apps/web/src/sim/worker.ts)) computes a little ahead of what is shown, so the fault is nearly always in its past. It goes back to an earlier copy of the state, adds the fault, and simulates forward again.
7. **New frames** replace the old ones in [recording.ts](../apps/web/src/sim/recording.ts).
8. **The screen** shows the frame of the current moment. React draws the components, and PixiJS draws the dots.

Both people see the same failure. Nobody sent a single measurement over the network.

## Packages

| Folder | Contents | May import |
|---|---|---|
| `packages/engine` | The simulation | nothing |
| `packages/shared` | Schemas, the shared document, checks, explanations, the reviewer, room tokens | engine |
| `packages/challenges` | Challenges and scoring | engine, shared |
| `apps/web` | Pages, editor, accounts, the web server | all packages |
| `apps/realtime` | The room server | shared |

## Where data lives

| Data | Place | Why |
|---|---|---|
| The open design and its run | Yjs document, saved in IndexedDB | works offline and merges |
| A shared room | SQLite inside the room's Durable Object | one place that puts everything in order |
| Accounts, design list, link roles, replays, scores | Postgres | must be searched and must last |
| Measurements | memory of the browser only | can always be computed again |

The web server also keeps a copy of each design for the dashboard. The room's document is the newest version, and the copy follows within a second or two.

## Decisions that shape the code

- **Scrubbing is a lookup.** All frames of a run stay in memory, so going back needs no new simulation.
- **Dots are drawn from counts.** The picture depends only on the moment. The number of dots adapts to the speed of the computer ([traffic-layer.tsx](../apps/web/src/components/editor/traffic-layer.tsx)).
- **Every setting is described once,** in [fields.ts](../packages/shared/src/fields.ts). The inspector, the schema and the reviewer all read it.
- **Parts can be missing.** Without a database there are no accounts, without a room server no live sharing, without an API key no AI explanations. The rest still works ([config.ts](../apps/web/src/server/config.ts)).

[DECISIONS.md](DECISIONS.md) has the reasons and the alternatives.
