const test = require('node:test');
const assert = require('node:assert/strict');

const analyzeCollectionResponse = require('../utils/analyzeCollectionResponse');

const makeItems = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1 }));

test('small collection does not need pagination', () => {
  assert.deepEqual(
    analyzeCollectionResponse({ url: '/api/products', data: makeItems(25) }, { threshold: 100 }),
    { needsPagination: false, count: 25, threshold: 100 }
  );
});

test('collection exceeding the threshold needs pagination', () => {
  assert.deepEqual(
    analyzeCollectionResponse({ url: '/api/products', data: makeItems(5000) }, { threshold: 100 }),
    { needsPagination: true, count: 5000, threshold: 100 }
  );
});

test('collection exactly at the threshold does not need pagination', () => {
  assert.deepEqual(
    analyzeCollectionResponse({ data: makeItems(100) }, { threshold: 100 }),
    { needsPagination: false, count: 100, threshold: 100 }
  );
});

test('empty collection does not need pagination', () => {
  assert.deepEqual(
    analyzeCollectionResponse({ data: [] }),
    { needsPagination: false, count: 0, threshold: 100 }
  );
});

test('non-array data reports a count of 0 and does not need pagination', () => {
  assert.deepEqual(
    analyzeCollectionResponse({ data: { items: makeItems(500) } }),
    { needsPagination: false, count: 0, threshold: 100 }
  );
});

test('missing data reports a count of 0 and does not need pagination', () => {
  assert.deepEqual(
    analyzeCollectionResponse({ url: '/api/products' }),
    { needsPagination: false, count: 0, threshold: 100 }
  );
});

test('custom thresholds are applied', () => {
  const data = makeItems(30);
  assert.deepEqual(
    analyzeCollectionResponse({ data }, { threshold: 10 }),
    { needsPagination: true, count: 30, threshold: 10 }
  );
  assert.deepEqual(
    analyzeCollectionResponse({ data }, { threshold: 50 }),
    { needsPagination: false, count: 30, threshold: 50 }
  );
});

test('invalid threshold values fall back to the default of 100', () => {
  const data = makeItems(150);
  for (const threshold of [-1, 1.5, NaN, Infinity, '100', null]) {
    assert.deepEqual(
      analyzeCollectionResponse({ data }, { threshold }),
      { needsPagination: true, count: 150, threshold: 100 }
    );
  }
});

test('invalid response input does not throw', () => {
  for (const response of [null, undefined, 'products', 42]) {
    assert.deepEqual(
      analyzeCollectionResponse(response),
      { needsPagination: false, count: 0, threshold: 100 }
    );
  }
});

test('the response data is not modified', () => {
  const data = makeItems(5);
  const snapshot = JSON.stringify(data);
  const response = { url: '/api/products', data };
  analyzeCollectionResponse(response, { threshold: 2 });
  assert.equal(JSON.stringify(data), snapshot);
  assert.equal(response.data, data);
  assert.equal(data.length, 5);
});
