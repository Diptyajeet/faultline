# Study guide

## Reading order

Each step needs only the ones before it.

1. [types.ts](../packages/engine/src/types.ts): what a design, a fault and a frame are.
2. [simulation.ts](../packages/engine/src/simulation.ts): start with `runUntil`, then `handleEvent`.
3. [event-queue.ts](../packages/engine/src/event-queue.ts) and [random.ts](../packages/engine/src/random.ts): the two tools below everything.
4. [connection.ts](../packages/engine/src/connection.ts): the life of a call, from `startCall` to `finishAttempt`.
5. [service.ts](../packages/engine/src/components/service.ts), then the other components.
6. [runner.ts](../packages/engine/src/runner.ts): going back in time.
7. [determinism.test.ts](../packages/engine/test/determinism.test.ts) and [queueing.ts](../packages/engine/test/queueing.ts): how we know it is right.
8. [design-doc.ts](../packages/shared/src/design-doc.ts): the shared document.
9. [worker.ts](../apps/web/src/sim/worker.ts), [simulator.ts](../apps/web/src/sim/simulator.ts), [recording.ts](../apps/web/src/sim/recording.ts): from the engine to the screen.
10. [connection.ts](../apps/web/src/room/connection.ts) and [room.ts](../apps/realtime/src/room.ts): the two ends of a room. Read them side by side.
11. [room-token.ts](../packages/shared/src/room-token.ts) and [designs.ts](../apps/web/src/server/designs.ts): who may do what.
12. [traffic-layer.tsx](../apps/web/src/components/editor/traffic-layer.tsx): `placeDots`, the drawing of traffic.

Good exercise: add a setting to the cache. You need [types.ts](../packages/engine/src/types.ts), [defaults.ts](../packages/engine/src/defaults.ts), [fields.ts](../packages/shared/src/fields.ts) and [cache.ts](../packages/engine/src/components/cache.ts). The inspector then shows it by itself.

## 25 interview questions

### The engine

**1. What is a discrete-event simulation, and why not simulate in small time steps?**
It jumps from one event to the next. Small steps would waste work while nothing happens and would be inexact between steps. `runUntil` in [simulation.ts](../packages/engine/src/simulation.ts).

**2. Why a binary heap for the events?**
The engine always needs the earliest event and adds new ones all the time. A heap does both in O(log n). A sorted array needs O(n) to insert. [event-queue.ts](../packages/engine/src/event-queue.ts).

**3. Two events have the same time. Which one goes first?**
The one that was added first, by a sequence number. A heap alone does not promise any order, and then two browsers could differ. `comesBefore` in [event-queue.ts](../packages/engine/src/event-queue.ts).

**4. How can the engine be random and still give the same result everywhere?**
Its random numbers come from a seed. It uses its own generator and its own logarithm, whole microseconds, and a fixed order. [random.ts](../packages/engine/src/random.ts), [math.ts](../packages/engine/src/math.ts).

**5. Why does every component have its own random stream?**
With one shared stream, adding a cache would change every later number, also the arrivals. Then you could not compare two designs under the same traffic. [random.ts](../packages/engine/src/random.ts).

**6. Why write your own logarithm?**
The language does not fix the last digits of `Math.log`, so browsers may differ. The results of `+ - * /` are fixed exactly. [math.ts](../packages/engine/src/math.ts).

**7. Why are calls kept in typed arrays and not as objects?**
There are millions. Typed arrays create no garbage, and a copy for a snapshot is one fast step. The price is code that is a little harder to read. [call-table.ts](../packages/engine/src/call-table.ts).

**8. A call has ended, but its timeout event is still in the heap. What happens?**
Each place in the table has a generation number, and the event remembers it. If the numbers differ, the event is out of date and is skipped. That is cheaper than searching the heap. `isCurrent` in [call-table.ts](../packages/engine/src/call-table.ts).

**9. How do you know that the simulation is correct?**
Simple cases have exact formulas: M/M/1 and M/M/c. The average waits agree within 4%. Other tests check that no request appears or disappears. [queueing-many-servers.test.ts](../packages/engine/test/queueing-many-servers.test.ts), [invariants.test.ts](../packages/engine/test/invariants.test.ts).

**10. Why do response times explode near full load?**
Arrivals are irregular. With little spare capacity, a line that has formed hardly shrinks. For one server the average wait grows with load / (1 - load): 4 units at 80%, 19 at 95%. [queueing.ts](../packages/engine/test/queueing.ts).

### System design

**11. What is a retry storm?**
A slow server causes timeouts. Clients try again, the load grows, and it gets slower still. It can last after the cause is gone, also because the server works on requests that nobody waits for any more. `finishAttempt` in [connection.ts](../packages/engine/src/connection.ts), and the challenge "Stop the retry storm".

**12. Why must backoff have a random part?**
Otherwise all clients that failed together come back together. `backoff` in [connection.ts](../packages/engine/src/connection.ts). The app's own reconnecting does the same: `retryLater` in [connection.ts](../apps/web/src/room/connection.ts).

**13. What does a circuit breaker do, and what is half-open?**
After too many failures it refuses calls at once, so the caller stays fast and the target can recover. Half-open lets a few test calls through to find out if it has. `breakerAllows` and `tellBreaker` in [connection.ts](../packages/engine/src/connection.ts).

**14. Why does one slow database take down services that are healthy?**
Each waiting request keeps its slot in the service. Soon all slots only wait. Timeouts, limits and breakers free them. [service.ts](../packages/engine/src/components/service.ts).

**15. When does a queue help, and when not?**
It helps with a short peak, when nobody waits for the result. It does not add capacity: if work always arrives faster than it is done, the line grows for ever. [queue.ts](../packages/engine/src/components/queue.ts).

**16. What is the danger of an empty cache?**
The database suddenly gets all reads. With a hit rate of 90%, that is ten times its usual load. `flushCache` in [cache.ts](../packages/engine/src/components/cache.ts), and the challenge "The cold cache".

**17. What do replicas cost you?**
Money, and old answers: a replica lags behind the primary, so a read right after a write may miss it. [database.ts](../packages/engine/src/components/database.ts).

### Time travel and drawing

**18. How can you jump to any moment at once?**
The page keeps all measurements of the run, one row for each tenth of a second. A jump reads another row. [recording.ts](../apps/web/src/sim/recording.ts).

**19. How do you add a fault in the past?**
Go back to the last copy of the state before it, add the fault, and simulate forward again. `addFault` in [runner.ts](../packages/engine/src/runner.ts).

**20. How do the copies not fill the memory?**
There are at most 48. When there are more, every second one is dropped and the interval doubles. `thinOut` in [runner.ts](../packages/engine/src/runner.ts).

**21. How do you draw thousands of requests smoothly?**
Not one dot for each request. The dots are placed from the counts of each frame, on one WebGL canvas and outside React, and their number adapts to the computer. `placeDots` and `DotBudget` in [traffic-layer.tsx](../apps/web/src/components/editor/traffic-layer.tsx).

### Collaboration and security

**22. Why send the seed and not the results?**
A run makes a lot of data and the recipe is tiny. The server does not simulate, and late or offline people can compute everything themselves. The price is that the engine must be exactly deterministic. [ARCHITECTURE.md](ARCHITECTURE.md).

**23. Why a CRDT, and what does it not solve?**
Yjs merges changes in any order without a central decision, so offline work is possible. But it only merges data. It does not know that a connection needs both ends or that circles are not allowed. `read` in [design-doc.ts](../packages/shared/src/design-doc.ts) handles that.

**24. Why one Durable Object for each room?**
All messages of a room meet in one place, so there is a clear order and no locking. Rooms do not disturb each other, and an idle room costs nothing. The limit is that one room cannot use more than one machine. [room.ts](../apps/realtime/src/room.ts).

**25. How does the room know who may edit, without a database?**
The web server signs a short-lived token with the role, and the room checks the signature with the shared secret. The weak side of such tokens is that they cannot be taken back before they expire. [room-token.ts](../packages/shared/src/room-token.ts), [SECURITY.md](SECURITY.md).
