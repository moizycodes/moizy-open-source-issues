/**
 * @typedef {object} CollectionAnalysis
 * @property {boolean} needsPagination `true` when the collection holds more
 *   records than the threshold allows.
 * @property {number} count Number of records in the collection (0 when the
 *   response has no array data).
 * @property {number} threshold The threshold that was applied.
 */

const DEFAULT_THRESHOLD = 100;

/**
 * Analyze an API response and report whether its array collection is large
 * enough to need pagination.
 *
 * A collection needs pagination when its count is strictly greater than the
 * threshold, so a collection exactly at the threshold does not. Responses whose
 * `data` is not an array (or is missing) report `count: 0`. An invalid
 * threshold (not a non-negative safe integer) falls back to 100. The response
 * is never modified, and invalid input never throws.
 *
 * @param {{ url?: string, data?: unknown }} response The API response to check.
 * @param {{ threshold?: number }} [options] Options. `threshold` defaults to 100.
 * @returns {CollectionAnalysis} The analysis result.
 * @example
 * // GET /api/products returns { data: [...5000 products] }
 * analyzeCollectionResponse({ url: '/api/products', data: products }, { threshold: 100 });
 * // => { needsPagination: true, count: 5000, threshold: 100 }
 */
function analyzeCollectionResponse(response, options) {
  const threshold =
    options &&
    typeof options === 'object' &&
    Number.isSafeInteger(options.threshold) &&
    options.threshold >= 0
      ? options.threshold
      : DEFAULT_THRESHOLD;

  const data =
    response !== null && typeof response === 'object' ? response.data : undefined;

  if (!Array.isArray(data)) {
    return { needsPagination: false, count: 0, threshold };
  }

  const count = data.length;
  return { needsPagination: count > threshold, count, threshold };
}

module.exports = analyzeCollectionResponse;
