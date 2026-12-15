# createEventDeduplicator

In-memory helper that reports whether an event identifier has already been processed within a time window. It needs no database or external service.

It does **not** guarantee exactly-once processing across application restarts, multiple server instances, or concurrent workers.

## Usage

```js
const { createEventDeduplicator } = require('./utils/createEventDeduplicator');

const deduplicator = createEventDeduplicator({ ttlMs: 60_000 });

deduplicator.check('event-123'); // { duplicate: false, firstSeenAt: 1700000000000 }
deduplicator.check('event-123'); // { duplicate: true,  firstSeenAt: 1700000000000 }
```

## API

- `createEventDeduplicator({ ttlMs, now? })`
  - `ttlMs` (required): positive, finite number of milliseconds.
  - `now` (optional): clock function returning milliseconds. Defaults to `Date.now`. Inject a controllable clock in tests.
  - Throws `TypeError` for a missing or invalid `ttlMs`, or a non-function `now`.
- `check(eventId)` returns `{ duplicate, firstSeenAt }`. The first occurrence is recorded and reported as `duplicate: false`. Repeats are `duplicate: true` with the original `firstSeenAt`.
- `cleanup()` removes expired entries and returns how many were removed.
- `size()` returns the number of tracked entries, including expired ones not yet cleaned up.
- `clear()` removes all tracked entries.

## Design notes

- An entry is a duplicate while `now - firstSeenAt < ttlMs`. At exactly `ttlMs` it has expired, and the identifier is recorded again as new.
- Identifiers must be non-empty strings or finite numbers. Anything else, including whitespace-only strings, throws `TypeError`. Numeric `7` and string `'7'` are tracked as different identifiers.
- Expired entries are not removed automatically. Call `cleanup()` periodically to bound memory use.
- Caller-provided options are not mutated.
