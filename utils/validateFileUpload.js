/**
 * Validates basic metadata of an uploaded file before it is processed.
 * Only reads `name`, `size` and `type`; never reads or modifies the file
 * contents and never mutates the file object.
 *
 * @param {Object|null|undefined} file - File-like object with name, size and type.
 * @param {Object} [options]
 * @param {number} [options.maxSize] - Maximum allowed size in bytes (inclusive).
 * @param {string[]} [options.allowedTypes] - Allowed MIME types. Empty or missing means any type.
 * @returns {{valid: boolean, errors: string[]}}
 */
function validateFileUpload(file, options = {}) {
  const { maxSize, allowedTypes } = options || {};
  const errors = [];

  if (!file || typeof file !== 'object') {
    errors.push('No file was provided.');
    return { valid: false, errors };
  }

  if (typeof file.name !== 'string' || file.name.trim() === '') {
    errors.push('A filename is required.');
  }

  if (typeof file.size !== 'number' || !Number.isFinite(file.size) || file.size < 0) {
    errors.push('File size is invalid.');
  } else if (file.size === 0) {
    errors.push('File is empty.');
  } else if (typeof maxSize === 'number' && file.size > maxSize) {
    errors.push('File size exceeds the maximum allowed size.');
  }

  if (
    Array.isArray(allowedTypes) &&
    allowedTypes.length > 0 &&
    !allowedTypes.includes(file.type)
  ) {
    errors.push('File type is not allowed.');
  }

  return { valid: errors.length === 0, errors };
}

module.exports = validateFileUpload;
