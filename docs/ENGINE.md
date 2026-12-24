# The engine

`packages/engine` is a discrete-event simulator in plain TypeScript. It imports nothing, knows no real time, and runs the same in Node, in browsers and in a Web Worker.

It is a **simplified teaching model**. It shows how designs behave in principle. It does not predict real capacity or cloud bills.

## The event loop

The engine keeps a list of things that will happen, earliest first. It takes the first one, lets a component react, and repeats. A reaction changes state and adds more events. Between two events nothing happens, so the engine jumps there directly.

- Time is a whole number of microseconds. Fractions would add rounding errors.
- The list is a binary heap ([event-queue.ts](../packages/engine/src/event-queue.ts)). Events at the same time leave in the order they were added.
- The loop itself is `runUntil` in [simulation.ts](../packages/engine/src/simulation.ts).

## The life of a request

1. A source creates a request and starts a call along a connection.
2. The call travels for the latency of the connection. It may get lost.
3. The receiver works on it, lets it wait, or refuses it.
4. The answer travels back, or the caller's timeout comes first.
5. After a failure the caller may try again, after a pause. Otherwise it passes the failure on.

Steps 2, 4 and 5 are in [connection.ts](../packages/engine/src/connection.ts). A call has two sides, the caller and the receiver. If the caller gives up, the receiver keeps working on an answer that nobody wants. This waste is what makes retry storms so bad, and it happens here by itself.

## Components

| Component | Behaviour | Code |
|---|---|---|
| Traffic | Random arrivals with a chosen average rate (a Poisson process). The rate can be steady, ramp up, spike or follow a wave | [source.ts](../packages/engine/src/components/source.ts) |
| Load balancer | Sends each request to one target: in turn, to the one with the fewest open requests, or at random. Health checks remove dead targets, but only at the next check | [load-balancer.ts](../packages/engine/src/components/load-balancer.ts) |
| Service | Instances with a fixed number of slots, and one waiting line. A request keeps its slot while the service waits for others. Can scale by itself, with a startup delay and a pause between changes | [service.ts](../packages/engine/src/components/service.ts) |
| Database | One primary for writes, replicas for reads. Replicas lag behind, so reads may be old. After a failover time a replica replaces a dead primary | [database.ts](../packages/engine/src/components/database.ts) |
| Cache | Answers reads it knows and passes the rest on. Either with a chosen hit rate, or by really storing items with a capacity and an expiry time | [cache.ts](../packages/engine/src/components/cache.ts) |
| Queue | Answers as soon as a message is stored. Consumers deliver at their own pace, repeat failed messages, and give up after a limit | [queue.ts](../packages/engine/src/components/queue.ts) |
| External API | Has a response time, an error rate and a rate limit (a token bucket). It never runs out of capacity | [external-api.ts](../packages/engine/src/components/external-api.ts) |

A service calls **all** its connections, one after another. A load balancer picks **one**.

Connections have latency, jitter, packet loss, a timeout, retries with backoff, and a circuit breaker. The breaker looks at windows of five seconds. It opens when at least ten calls were made and the chosen share failed. After its waiting time it lets three calls through. If all succeed it closes, and if one fails it opens again.

## Faults

A fault has a time, a type and a target. Each component keeps a list of the faults that act on it now, and works out its condition from that list ([faults.ts](../packages/engine/src/faults.ts)). So two faults that overlap cannot leave something half broken.

## The same result everywhere

The same design, seed and faults give the same run, bit for bit, on every computer. Rooms and replays depend on this. The rules:

- **Own random numbers** (xoshiro128\*\*). Each component has its own stream, made from the seed and its id. Adding a cache does not change the traffic.
- **Own logarithm** from `+ - * /`. `Math.log` may round differently in different browsers.
- **Fixed order.** Components are sorted by id. At equal times, faults come before events, and faults are sorted by time and then by id.
- **No outside influence:** no clock, no `Math.random`. A lint rule forbids them.

`hash()` turns the whole state into one short text. The tests compare it between different orders and step sizes, and `test:browsers` compares Chromium, Firefox and WebKit.

## Going back in time

[runner.ts](../packages/engine/src/runner.ts) takes a copy of the whole state every two simulated seconds. When there are more than 48, it drops every second one and doubles the interval. So memory has a limit, and every moment is close to a copy.

A fault that belongs in the past makes the runner go back to the last copy before it, add the fault, and simulate forward again. The result is the same as if the fault had been known from the start.

## Measurements

Every 0.1 simulated seconds the engine writes one row of numbers, called a frame: arrivals, failures, waiting lines, use, and status for each component ([metrics.ts](../packages/engine/src/metrics.ts)). The interface draws only from frames. Response times are counted in a histogram whose values are at most 6.25% too high.

## How we know it is right

- **Queueing theory.** A service with one slot is an M/M/1 queue, and one with several is M/M/c. The average wait agrees with the formulas within 4%.
- **Conservation.** Created requests equal finished, failed and running ones, in random designs with random faults.
- **Determinism.** Run to T equals run to T/2, copy, restore, run to T.

## Where it differs from reality

- All instances of a service share one waiting line. Real systems often have one each, and do slightly worse.
- There is no processor, memory, disk or bandwidth, only slots and times. A server does not slow down as it fills up.
- Services call others one after another, never at the same time.
- Writes do not lock each other, and a failover loses no writes.
- Caches do not merge equal requests that miss at the same moment.
- Load balancers and queues do no work that costs time. Queues do not lose messages when they die.
- Health checks are always right and take no time.
- A lost message without a timeout is noticed after 60 seconds.
- Prices are invented round numbers.
