# Security

## What needs protection

Private designs, accounts, the right to edit a room, and the daily limits and money behind the servers. Designs contain no secrets by nature, but names in them may be private.

## Threats and protections

| Threat | Protection | Code |
|---|---|---|
| Opening somebody's private design | Every read and write goes through one place that checks permission. Unknown and private designs get the same answer. Ids are random and cannot be guessed | [designs.ts](../apps/web/src/server/designs.ts) |
| Entering a room without permission | A signed token (HMAC-SHA256) names room, person and role, and is valid for two minutes. It is checked before the room wakes up | [room-token.ts](../packages/shared/src/room-token.ts), [index.ts](../apps/realtime/src/index.ts) |
| A viewer who edits with a changed client | The room ignores document changes from viewers. The browser's own check is only for convenience | [room.ts](../apps/realtime/src/room.ts) |
| Speaking for somebody else in a room | Each connection may only send its own presence, under the name in its token | [room.ts](../apps/realtime/src/room.ts) |
| Broken or hostile data | Requests, saved data and documents are checked with schemas. An invalid setting becomes the default, so a damaged document still opens | [schema.ts](../packages/shared/src/schema.ts), [design-doc.ts](../packages/shared/src/design-doc.ts) |
| Scripts in names (XSS) | React shows names as text. A Content Security Policy only runs scripts with the nonce of the request | [proxy.ts](../apps/web/src/proxy.ts) |
| Another website uses your login (CSRF) | Our own API only accepts requests from our own pages. Better Auth does its own check | [request.ts](../apps/web/src/server/request.ts) |
| Another website opens a room connection | The room server has a list of allowed origins | [index.ts](../apps/realtime/src/index.ts) |
| Showing the app inside another page | `frame-ancestors 'none'` | [proxy.ts](../apps/web/src/proxy.ts) |
| Guessing passwords | At least ten characters, limited attempts, and hashing by Better Auth | [auth.ts](../apps/web/src/server/auth.ts) |
| Flooding | Limits for people, messages and sizes in a room, for requests to the API, and for designs and replays of each person | [room-protocol.ts](../packages/shared/src/room-protocol.ts), [limit.ts](../apps/web/src/server/limit.ts) |
| Designs that are expensive to score | A limit on events, on time and on runs at once | [scoring.ts](../apps/web/src/server/scoring.ts) |
| Invented scores | The browser sends a design, never a result. The server runs it | [scoring.ts](../apps/web/src/server/scoring.ts) |
| Instructions for the AI hidden in names | The model never sees names or ids. Its answer may only change existing settings, is checked twice, and does nothing without a click | [ai-review.ts](../apps/web/src/server/ai-review.ts) |
| A large bill for AI | 10 explanations an hour for each address, 200 a day in total, and a spend limit set by the owner | [review/route.ts](../apps/web/src/app/api/review/route.ts) |

Secrets come from environment variables and are never sent to the browser. `pnpm dev` makes its own, in the ignored folder `.data`.

## Known gaps

- **Withdrawn access has a short tail.** When the owner closes a design, everyone is disconnected. A token signed just before stays valid for up to two minutes. With a changed client, a removed person could enter once more and stay for up to an hour.
- **If the room server cannot be reached** at that moment, people who are connected keep their role until their hour is over.
- **Email addresses are not checked,** because the app sends no email. Somebody can register an address that is not theirs. There is also no password reset.
- **Names are free.** Two people can use the same name in a room.
- **A link is the key.** Whoever gets the link to a shared design or replay can open it. A shared replay cannot be withdrawn in the interface.
- **Limits by address trust the header `x-forwarded-for`.** Vercel sets it itself. On another host, make sure that visitors cannot.
- **Styles are allowed inline** (`style-src 'unsafe-inline'`), because the canvas positions components that way. Scripts are not.
- **Work on the device is not encrypted.** Anyone who uses the same browser profile can open it.
- No outside person has reviewed the security.
