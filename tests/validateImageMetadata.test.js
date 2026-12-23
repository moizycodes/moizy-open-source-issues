const test = require('node:test');
const assert = require('node:assert/strict');

const validateImageMetadata = require('../utils/validateImageMetadata');

const validMetadata = {
  mimeType: 'image/jpeg',
  size: 245760,
  width: 1920,
  height: 1080,
};

const options = {
  allowedTypes: ['image/jpeg', 'image/png', 'image/webp'],
  maxWidth: 4000,
  maxHeight: 4000,
  maxSize: 5 * 1024 * 1024,
};

function fieldsOf(result) {
  return result.errors.map((error) => error.field);
}

test('accepts valid image metadata', () => {
  assert.deepEqual(validateImageMetadata(validMetadata, options), { valid: true, errors: [] });
});

test('rejects an unsupported MIME type', () => {
  const result = validateImageMetadata({ ...validMetadata, mimeType: 'image/gif' }, options);
  assert.equal(result.valid, false);
  assert.deepEqual(result.errors, [
    { field: 'mimeType', message: 'Image MIME type is not allowed' },
  ]);
});

test('rejects a file that is too large', () => {
  const result = validateImageMetadata({ ...validMetadata, size: 5 * 1024 * 1024 + 1 }, options);
  assert.deepEqual(result.errors, [
    { field: 'size', message: 'Image exceeds the maximum allowed size' },
  ]);
});

test('rejects a file that is too small', () => {
  const result = validateImageMetadata(validMetadata, { minSize: 300000 });
  assert.deepEqual(result.errors, [
    { field: 'size', message: 'Image is smaller than the minimum allowed size' },
  ]);
});

test('rejects width below the minimum', () => {
  const result = validateImageMetadata(validMetadata, { minWidth: 2000 });
  assert.deepEqual(fieldsOf(result), ['width']);
  assert.equal(result.errors[0].message, 'Image width is below the minimum allowed width');
});

test('rejects width above the maximum', () => {
  const result = validateImageMetadata(validMetadata, { maxWidth: 1000 });
  assert.deepEqual(fieldsOf(result), ['width']);
  assert.equal(result.errors[0].message, 'Image width exceeds the maximum allowed width');
});

test('rejects height below the minimum', () => {
  const result = validateImageMetadata(validMetadata, { minHeight: 1200 });
  assert.deepEqual(fieldsOf(result), ['height']);
  assert.equal(result.errors[0].message, 'Image height is below the minimum allowed height');
});

test('rejects height above the maximum', () => {
  const result = validateImageMetadata(validMetadata, { maxHeight: 500 });
  assert.deepEqual(fieldsOf(result), ['height']);
  assert.equal(result.errors[0].message, 'Image height exceeds the maximum allowed height');
});

test('accepts dimensions exactly at the limits', () => {
  const result = validateImageMetadata(validMetadata, {
    minWidth: 1920,
    maxWidth: 1920,
    minHeight: 1080,
    maxHeight: 1080,
    minSize: 245760,
    maxSize: 245760,
  });
  assert.deepEqual(result, { valid: true, errors: [] });
});

test('rejects invalid dimensions', () => {
  for (const bad of [0, -5, NaN, Infinity, '1920', null]) {
    const result = validateImageMetadata({ ...validMetadata, width: bad }, { maxWidth: 4000 });
    assert.deepEqual(fieldsOf(result), ['width'], `width ${String(bad)}`);
    assert.equal(result.errors[0].message, 'Image width is missing or invalid');
  }
});

test('rejects an invalid file size', () => {
  for (const bad of [-1, NaN, '245760', undefined]) {
    const result = validateImageMetadata({ ...validMetadata, size: bad }, { maxSize: 1000000 });
    assert.deepEqual(fieldsOf(result), ['size'], `size ${String(bad)}`);
    assert.equal(result.errors[0].message, 'Image size is missing or invalid');
  }
});

test('handles missing metadata without throwing', () => {
  for (const missing of [undefined, null, 'image.png', 42]) {
    assert.deepEqual(validateImageMetadata(missing, options), {
      valid: false,
      errors: [{ field: 'metadata', message: 'Image metadata is missing' }],
    });
  }
});

test('reports a missing MIME type when allowed types are configured', () => {
  const result = validateImageMetadata({ size: 1000, width: 10, height: 10 }, { allowedTypes: ['image/png'] });
  assert.deepEqual(result.errors, [{ field: 'mimeType', message: 'Image MIME type is missing' }]);
});

test('returns every failure instead of stopping at the first', () => {
  const result = validateImageMetadata(
    { mimeType: 'image/gif', size: 6 * 1024 * 1024, width: 5000, height: 10 },
    { ...options, minHeight: 100 }
  );
  assert.equal(result.valid, false);
  assert.deepEqual(fieldsOf(result), ['mimeType', 'size', 'width', 'height']);
});

test('validates aspect ratio with min and max bounds', () => {
  const wide = { mimeType: 'image/png', size: 1000, width: 1920, height: 1080 };

  assert.equal(validateImageMetadata(wide, { minAspectRatio: 1.5, maxAspectRatio: 2 }).valid, true);

  const tooWide = validateImageMetadata(wide, { maxAspectRatio: 1.5 });
  assert.deepEqual(tooWide.errors, [
    { field: 'aspectRatio', message: 'Image aspect ratio exceeds the maximum allowed ratio' },
  ]);

  const tooTall = validateImageMetadata(wide, { minAspectRatio: 2 });
  assert.deepEqual(tooTall.errors, [
    { field: 'aspectRatio', message: 'Image aspect ratio is below the minimum allowed ratio' },
  ]);
});

test('supports custom validation configuration', () => {
  const avatar = { mimeType: 'image/png', size: 50000, width: 512, height: 512 };
  const result = validateImageMetadata(avatar, {
    allowedTypes: ['image/png'],
    minWidth: 256,
    minHeight: 256,
    maxWidth: 1024,
    maxHeight: 1024,
    minAspectRatio: 1,
    maxAspectRatio: 1,
    maxSize: 100000,
  });
  assert.deepEqual(result, { valid: true, errors: [] });
});

test('treats an empty options object as allowing any valid image', () => {
  assert.deepEqual(validateImageMetadata({ mimeType: 'image/gif', size: 1, width: 1, height: 1 }), {
    valid: true,
    errors: [],
  });
});

test('rejects invalid configuration values', () => {
  assert.throws(() => validateImageMetadata(validMetadata, { allowedTypes: 'image/png' }), TypeError);
  assert.throws(() => validateImageMetadata(validMetadata, { allowedTypes: [''] }), TypeError);
  assert.throws(() => validateImageMetadata(validMetadata, { maxWidth: -1 }), TypeError);
  assert.throws(() => validateImageMetadata(validMetadata, { maxSize: NaN }), TypeError);
  assert.throws(() => validateImageMetadata(validMetadata, { maxAspectRatio: 0 }), TypeError);
  assert.throws(() => validateImageMetadata(validMetadata, null), TypeError);
});

test('rejects a minimum greater than its maximum', () => {
  assert.throws(() => validateImageMetadata(validMetadata, { minWidth: 500, maxWidth: 100 }), RangeError);
  assert.throws(() => validateImageMetadata(validMetadata, { minSize: 10, maxSize: 1 }), RangeError);
});

test('does not mutate the original metadata or options', () => {
  const metadata = { mimeType: 'image/png', size: 1000, width: 100, height: 50 };
  const config = { allowedTypes: ['image/png'], maxWidth: 4000, minAspectRatio: 1 };
  const metadataCopy = JSON.parse(JSON.stringify(metadata));
  const configCopy = JSON.parse(JSON.stringify(config));

  validateImageMetadata(metadata, config);
  validateImageMetadata({ ...metadata, mimeType: 'image/gif' }, config);

  assert.deepEqual(metadata, metadataCopy);
  assert.deepEqual(config, configCopy);
});
