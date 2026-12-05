# validateFileUpload

Validates the metadata (`name`, `size`, `type`) of an uploaded file before the application processes it. It never reads or modifies the file contents and does not mutate the file object.

## Usage

```js
const validateFileUpload = require('./validateFileUpload');

const result = validateFileUpload(req.file, {
  maxSize: 5 * 1024 * 1024,
  allowedTypes: ['image/jpeg', 'image/png', 'application/pdf'],
});

if (!result.valid) {
  console.error(result.errors);
  // e.g. ['File type is not allowed.']
}
```

## Options

| Option         | Type       | Description                                                       |
| -------------- | ---------- | ----------------------------------------------------------------- |
| `maxSize`      | `number`   | Maximum size in bytes, inclusive. Omit to skip the size check.    |
| `allowedTypes` | `string[]` | Allowed MIME types. Omit or pass an empty array to allow any type. |

## Errors

| Condition                          | Message                                          |
| ---------------------------------- | ------------------------------------------------ |
| Missing or non-object file         | `No file was provided.`                          |
| Missing or blank filename          | `A filename is required.`                        |
| Size not a non-negative number     | `File size is invalid.`                          |
| Size is 0                          | `File is empty.`                                 |
| Size above `maxSize`               | `File size exceeds the maximum allowed size.`    |
| MIME type not in `allowedTypes`    | `File type is not allowed.`                      |

All failing rules are reported together in `errors`.
