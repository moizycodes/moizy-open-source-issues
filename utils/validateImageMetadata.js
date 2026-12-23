/**
 * Validates already-extracted image metadata against configurable rules.
 *
 * The function never decodes image files and never mutates `metadata` or
 * `options`. It is framework-independent and has no dependencies.
 *
 * Invalid metadata produces validation errors in the result. Invalid
 * configuration (a bad limit value, or a minimum greater than its maximum)
 * throws a TypeError or RangeError, because it is a programming error.
 *
 * @example
 * const result = validateImageMetadata(
 *   { mimeType: 'image/jpeg', size: 245760, width: 1920, height: 1080 },
 *   {
 *     allowedTypes: ['image/jpeg', 'image/png', 'image/webp'],
 *     maxWidth: 4000,
 *     maxHeight: 4000,
 *     maxSize: 5 * 1024 * 1024,
 *   }
 * );
 * // { valid: true, errors: [] }
 *
 * @param {Object|null|undefined} metadata - Metadata with `mimeType`, `size`, `width` and `height`.
 * @param {Object} [options]
 * @param {string[]} [options.allowedTypes] - Allowed MIME types. Omit to allow any type.
 * @param {number} [options.minSize] - Minimum size in bytes (inclusive).
 * @param {number} [options.maxSize] - Maximum size in bytes (inclusive).
 * @param {number} [options.minWidth] - Minimum width in pixels (inclusive).
 * @param {number} [options.maxWidth] - Maximum width in pixels (inclusive).
 * @param {number} [options.minHeight] - Minimum height in pixels (inclusive).
 * @param {number} [options.maxHeight] - Maximum height in pixels (inclusive).
 * @param {number} [options.minAspectRatio] - Minimum width / height (inclusive).
 * @param {number} [options.maxAspectRatio] - Maximum width / height (inclusive).
 * @returns {{valid: boolean, errors: Array<{field: string, message: string}>}}
 * @throws {TypeError} If an option has the wrong type or value.
 * @throws {RangeError} If a minimum is greater than its maximum.
 */
function validateImageMetadata(metadata, options = {}) {
  const config = validateOptions(options);
  const errors = [];

  if (!metadata || typeof metadata !== 'object') {
    errors.push({ field: 'metadata', message: 'Image metadata is missing' });
    return { valid: false, errors };
  }

  if (config.allowedTypes) {
    if (typeof metadata.mimeType !== 'string' || metadata.mimeType === '') {
      errors.push({ field: 'mimeType', message: 'Image MIME type is missing' });
    } else if (!config.allowedTypes.includes(metadata.mimeType)) {
      errors.push({ field: 'mimeType', message: 'Image MIME type is not allowed' });
    }
  }

  if (hasAnyRule(config, ['minSize', 'maxSize'])) {
    if (!isNonNegativeNumber(metadata.size)) {
      errors.push({ field: 'size', message: 'Image size is missing or invalid' });
    } else {
      if (config.minSize !== undefined && metadata.size < config.minSize) {
        errors.push({ field: 'size', message: 'Image is smaller than the minimum allowed size' });
      }
      if (config.maxSize !== undefined && metadata.size > config.maxSize) {
        errors.push({ field: 'size', message: 'Image exceeds the maximum allowed size' });
      }
    }
  }

  const dimensionsNeeded = hasAnyRule(config, [
    'minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'minAspectRatio', 'maxAspectRatio',
  ]);
  if (dimensionsNeeded) {
    const widthValid = isPositiveNumber(metadata.width);
    const heightValid = isPositiveNumber(metadata.height);

    if (!widthValid) {
      errors.push({ field: 'width', message: 'Image width is missing or invalid' });
    } else {
      if (config.minWidth !== undefined && metadata.width < config.minWidth) {
        errors.push({ field: 'width', message: 'Image width is below the minimum allowed width' });
      }
      if (config.maxWidth !== undefined && metadata.width > config.maxWidth) {
        errors.push({ field: 'width', message: 'Image width exceeds the maximum allowed width' });
      }
    }

    if (!heightValid) {
      errors.push({ field: 'height', message: 'Image height is missing or invalid' });
    } else {
      if (config.minHeight !== undefined && metadata.height < config.minHeight) {
        errors.push({ field: 'height', message: 'Image height is below the minimum allowed height' });
      }
      if (config.maxHeight !== undefined && metadata.height > config.maxHeight) {
        errors.push({ field: 'height', message: 'Image height exceeds the maximum allowed height' });
      }
    }

    if (widthValid && heightValid && hasAnyRule(config, ['minAspectRatio', 'maxAspectRatio'])) {
      const ratio = metadata.width / metadata.height;
      if (config.minAspectRatio !== undefined && ratio < config.minAspectRatio) {
        errors.push({ field: 'aspectRatio', message: 'Image aspect ratio is below the minimum allowed ratio' });
      }
      if (config.maxAspectRatio !== undefined && ratio > config.maxAspectRatio) {
        errors.push({ field: 'aspectRatio', message: 'Image aspect ratio exceeds the maximum allowed ratio' });
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

const SIZE_AND_DIMENSION_KEYS = [
  'minSize', 'maxSize', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight',
];
const ASPECT_RATIO_KEYS = ['minAspectRatio', 'maxAspectRatio'];

/**
 * Checks the configuration and returns a normalised copy. Throws on bad input.
 * @param {Object} options
 * @returns {Object} A new object containing only the known, validated keys.
 */
function validateOptions(options) {
  if (options === null || typeof options !== 'object') {
    throw new TypeError('options must be an object');
  }

  const config = {};

  if (options.allowedTypes !== undefined) {
    if (
      !Array.isArray(options.allowedTypes) ||
      options.allowedTypes.some((type) => typeof type !== 'string' || type === '')
    ) {
      throw new TypeError('allowedTypes must be an array of non-empty strings');
    }
    config.allowedTypes = [...options.allowedTypes];
  }

  for (const key of SIZE_AND_DIMENSION_KEYS) {
    if (options[key] !== undefined) {
      if (!isNonNegativeNumber(options[key])) {
        throw new TypeError(`${key} must be a non-negative finite number`);
      }
      config[key] = options[key];
    }
  }

  for (const key of ASPECT_RATIO_KEYS) {
    if (options[key] !== undefined) {
      if (!isPositiveNumber(options[key])) {
        throw new TypeError(`${key} must be a positive finite number`);
      }
      config[key] = options[key];
    }
  }

  assertOrdered(config, 'minSize', 'maxSize');
  assertOrdered(config, 'minWidth', 'maxWidth');
  assertOrdered(config, 'minHeight', 'maxHeight');
  assertOrdered(config, 'minAspectRatio', 'maxAspectRatio');

  return config;
}

function assertOrdered(config, minKey, maxKey) {
  if (config[minKey] !== undefined && config[maxKey] !== undefined && config[minKey] > config[maxKey]) {
    throw new RangeError(`${minKey} must not be greater than ${maxKey}`);
  }
}

function hasAnyRule(config, keys) {
  return keys.some((key) => config[key] !== undefined);
}

function isNonNegativeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isPositiveNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

module.exports = validateImageMetadata;
