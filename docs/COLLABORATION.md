# Collaboration

## Merging edits

The design is a Yjs document. Every setting of every component is its own key ([design-doc.ts](../packages/shared/src/design-doc.ts)).

- Two people change **different settings** of one component: both changes stay.
- Two people change **the same setting** at the same moment: one of them wins, the same one for everybody.
- Undo only takes back your own changes, and never plays, pauses or faults.

Merging can produce something that nobody made, for example a connection to a component that somebody else just deleted, or a circle. Such parts are left out **when reading**, by the same rules in every browser. The document is not corrected, because then all browsers would correct each other for ever.

## Shared runs

Pressing Play writes a run record into the document: a run id, a seed, a frozen copy of the design, and the playback position. Everybody computes the same run from it. If two people press Play together, one record wins and both see that one.

**The position** is stored as "simulated time X at server time Y, at speed Z". Each browser works out the present from that. The clocks of computers differ, so each browser asks the room for its time four times after connecting, and trusts the fastest answer most.

**Changing the design** does not change a run that is going on. The editor offers to restart it.

**People who come late** get the record and simulate quickly up to the present.

## Late faults

A fault needs a moment to travel. When it arrives, its time has usually passed in the other browsers. They go back to a copy of the state before the fault, add it, and simulate forward again. That gives exactly the state that everybody else has, whatever the order of arrival. Tests check this in [determinism.test.ts](../packages/engine/test/determinism.test.ts) and, with two real browsers, in [rooms.spec.ts](../apps/web/e2e/rooms.spec.ts).

Each fault contains its run id in the key. A fault that arrives after a restart belongs to the old run and is ignored.

## Coming in

1. The browser asks the web server for access. The server checks the session and the link role.
2. It answers with a token that names the room, the person and the role. It is signed and valid for two minutes ([room-token.ts](../packages/shared/src/room-token.ts)).
3. The browser connects to the room with that token.
4. Both sides say what they have and send what the other is missing.

The two servers share only a secret. The room server never asks the database.

After one hour the room asks for a new token. When the owner changes the link role, everybody must reconnect at once, and a removed person gets no new token. One gap remains: a token signed just before stays valid for up to two minutes ([SECURITY.md](SECURITY.md)).

### When the room is still empty

A visitor can arrive before the owner's document has reached the room. Then the visitor starts from the copy on the web server ([server-copy.ts](../apps/web/src/room/server-copy.ts)). That copy contains the Yjs document itself, not only its contents. This matters: a new document with equal contents would be a second history. Yjs would keep one version of each component, and the changes made to the other would be lost.

## Losing the connection

Work goes on, because the document is on the device. [connection.ts](../apps/web/src/room/connection.ts) tries again after growing, random waiting times, so that a whole room does not come back in the same moment. After reconnecting, the comparison of step 4 sends whatever is missing in both directions. There is no list of unsent changes that could get lost.

A dead network does not close a WebSocket. So the browser sends a ping every 20 seconds, and gives up after 50 seconds of silence.

## Cursors and selections

These are not part of the document. They live in the awareness protocol of Yjs and disappear with the person. The room checks that people speak only for themselves and under the name in their token. It collects movements for 40 ms and passes them on together. Without that, 25 people would cause about 9,000 messages a second.

## Sleeping rooms

While nobody sends anything, the room leaves memory and the connections stay open. This is called hibernation, and no time is billed. Everything important is in SQLite or attached to a connection. Pings are answered without waking the room.

## A conflict worth knowing

A new title from the dashboard goes to the room directly. If the room is still empty at that moment, the title in the browser's copy is a competing change, and Yjs keeps the one with the higher client id. The room therefore uses ids from the top of the range, so the newer title wins.
