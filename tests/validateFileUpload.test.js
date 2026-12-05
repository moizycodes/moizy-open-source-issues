const test = require('node:test');
const assert = require('node:assert/strict');

const validateFileUpload = require('../utils/validateFileUpload');

const options = {
  maxSize: 5 * 1024 * 1024,
  allowedTypes: ['image/jpeg', 'image/png', 'application/pdf'],
};

test('accepts a valid image upload', () => {
  const file = { name: 'avatar.png', size: 1024, type: 'image/png' };
  assert.deepEqual(validateFileUpload(file, options), { valid: true, errors: [] });
});

test('accepts a valid PDF upload', () => {
  const file = { name: 'cv.pdf', size: 200000, type: 'application/pdf' };
  assert.deepEqual(validateFileUpload(file, options), { valid: true, errors: [] });
});

test('rejects an unsupported MIME type', () => {
  const file = { name: 'run.exe', size: 1024, type: 'application/x-msdownload' };
  assert.deepEqual(validateFileUpload(file, options), {
    valid: false,
    errors: ['File type is not allowed.'],
  });
});

test('rejects a file larger than maxSize', () => {
  const file = { name: 'big.png', size: 5 * 1024 * 1024 + 1, type: 'image/png' };
  assert.deepEqual(validateFileUpload(file, options), {
    valid: false,
    errors: ['File size exceeds the maximum allowed size.'],
  });
});

test('accepts files exactly at and one byte below the size limit', () => {
  const limit = 5 * 1024 * 1024;
  assert.equal(validateFileUpload({ name: 'a.png', size: limit, type: 'image/png' }, options).valid, true);
  assert.equal(validateFileUpload({ name: 'a.png', size: limit - 1, type: 'image/png' }, options).valid, true);
  assert.equal(validateFileUpload({ name: 'a.png', size: limit + 1, type: 'image/png' }, options).valid, false);
});

test('rejects an empty file', () => {
  const file = { name: 'empty.pdf', size: 0, type: 'application/pdf' };
  assert.deepEqual(validateFileUpload(file, options), {
    valid: false,
    errors: ['File is empty.'],
  });
});

test('rejects a missing filename', () => {
  const file = { name: '   ', size: 1024, type: 'image/png' };
  assert.deepEqual(validateFileUpload(file, options), {
    valid: false,
    errors: ['A filename is required.'],
  });
});

test('rejects a missing file object', () => {
  for (const file of [null, undefined, 'not-a-file']) {
    assert.deepEqual(validateFileUpload(file, options), {
      valid: false,
      errors: ['No file was provided.'],
    });
  }
});

test('reports every failing rule at once', () => {
  const file = { name: '', size: 6 * 1024 * 1024, type: 'application/zip' };
  assert.deepEqual(validateFileUpload(file, options), {
    valid: false,
    errors: [
      'A filename is required.',
      'File size exceeds the maximum allowed size.',
      'File type is not allowed.',
    ],
  });
});

test('skips size and type checks when they are not configured', () => {
  const file = { name: 'anything.bin', size: 10 ** 9, type: 'application/octet-stream' };
  assert.deepEqual(validateFileUpload(file), { valid: true, errors: [] });
});

test('does not mutate the file object', () => {
  const file = { name: 'a.png', size: 10, type: 'image/png' };
  const copy = { ...file };
  validateFileUpload(file, options);
  assert.deepEqual(file, copy);
});
