'use strict';

/**
 * Event Deduplicator
 *
 * Framework-independent, in-memory helper that reports whether an event
 * identifier has already been processed within a time window (TTL).
 * It does not guarantee exactly-once processing across restarts, multiple
 * server instances, or concurrent workers.
 *
 * @example
 * const { createEventDeduplicator } = require('./utils/createEventDeduplicator');
 *
 * const deduplicator = createEventDeduplicator({ ttlMs: 60_000 });
 *
 * deduplicator.check('event-123'); // { duplicate: false, firstSeenAt: 1000 }
 * deduplicator.check('event-123'); // { duplicate: true, firstSeenAt: 1000 }
 */

/**
 * @param {*} eventId
 * @returns {boolean}
 */
const isValidEventId = (eventId) => {
  if (typeof eventId === 'string') {
    return eventId.trim() !== '';
  }

  return typeof eventId === 'number' && Number.isFinite(eventId);
};

/**
 * Creates an in-memory event deduplicator.
 *
 * An identifier is a duplicate while `now - firstSeenAt < ttlMs`. Once
 * `now - firstSeenAt >= ttlMs` the entry has expired and the identifier is
 * treated as new again.
 *
 * @param {Object} options
 * @param {number} options.ttlMs - Positive, finite window in milliseconds.
 * @param {() => number} [options.now=Date.now] - Injectable clock returning
 *   milliseconds. Use a controllable function in tests.
 * @returns {{
 *   check: (eventId: string|number) => { duplicate: boolean, firstSeenAt: number },
 *   cleanup: () => number,
 *   size: () => number,
 *   clear: () => void
 * }}
 * @throws {TypeError} If options is not an object, `ttlMs` is not a positive finite number,
 *   or `now` is provided but is not a function.
 */
function createEventDeduplicator(options) {
  if (options === null || typeof options !== 'object') {
    throw new TypeError('createEventDeduplicator requires an options object');
  }

  const { ttlMs } = options;

  if (typeof ttlMs !== 'number' || !Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new TypeError('ttlMs must be a positive finite number');
  }

  const now = options.now === undefined ? Date.now : options.now;

  if (typeof now !== 'function') {
    throw new TypeError('now must be a function when provided');
  }

  /** @type {Map<string|number, number>} identifier -> firstSeenAt */
  const seen = new Map();

  const isExpired = (firstSeenAt, currentTime) => currentTime - firstSeenAt >= ttlMs;

  return {
    /**
     * Records the first occurrence of an identifier, or reports a repeat.
     *
     * @param {string|number} eventId - Non-empty string or finite number.
     * @returns {{ duplicate: boolean, firstSeenAt: number }}
     * @throws {TypeError} If the identifier is not a non-empty string or finite number.
     */
    check(eventId) {
      if (!isValidEventId(eventId)) {
        throw new TypeError('eventId must be a non-empty string or a finite number');
      }

      const currentTime = now();
      const firstSeenAt = seen.get(eventId);

      if (firstSeenAt !== undefined && !isExpired(firstSeenAt, currentTime)) {
        return { duplicate: true, firstSeenAt };
      }

      seen.set(eventId, currentTime);
      return { duplicate: false, firstSeenAt: currentTime };
    },

    /**
     * Removes expired entries.
     *
     * @returns {number} The number of entries removed.
     */
    cleanup() {
      const currentTime = now();
      let removed = 0;

      for (const [eventId, firstSeenAt] of seen) {
        if (isExpired(firstSeenAt, currentTime)) {
          seen.delete(eventId);
          removed++;
        }
      }

      return removed;
    },

    /**
     * @returns {number} The number of tracked entries, including any not yet cleaned up.
     */
    size() {
      return seen.size;
    },

    /**
     * Removes all tracked identifiers.
     */
    clear() {
      seen.clear();
    },
  };
}

module.exports = { createEventDeduplicator };
