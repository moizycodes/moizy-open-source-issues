const test = require('node:test');
const assert = require('node:assert/strict');

const detectSensitiveFields = require('../utils/detectSensitiveFields');

test('reports safe with no findings when no sensitive fields exist', () => {
  assert.deepEqual(detectSensitiveFields({ id: 1, name: 'Abdul' }), {
    safe: true,
    findings: []
  });
});

test('reports one sensitive field with its full path', () => {
  assert.deepEqual(detectSensitiveFields({ user: { passwordHash: 'x' } }), {
    safe: false,
    findings: [
      { path: '$.user.passwordHash', field: 'passwordHash', rule: 'sensitive_field' }
    ]
  });
});

test('reports multiple sensitive fields in depth-first order', () => {
  const response = {
    user: {
      passwordHash: 'a',
      profile: { resetToken: 'b' },
      refreshToken: 'c'
    }
  };

  assert.deepEqual(detectSensitiveFields(response).findings, [
    { path: '$.user.passwordHash', field: 'passwordHash', rule: 'sensitive_field' },
    { path: '$.user.profile.resetToken', field: 'resetToken', rule: 'sensitive_field' },
    { path: '$.user.refreshToken', field: 'refreshToken', rule: 'sensitive_field' }
  ]);
});

test('finds sensitive fields inside arrays of objects using indexed paths', () => {
  const response = {
    users: [{ id: 1 }, { id: 2, secret: 'x' }]
  };

  assert.deepEqual(detectSensitiveFields(response).findings, [
    { path: '$.users[1].secret', field: 'secret', rule: 'sensitive_field' }
  ]);
});

test('finds sensitive fields in nested arrays at the root', () => {
  const response = [{ password: 'p' }, [{ privateKey: 'k' }]];

  assert.deepEqual(detectSensitiveFields(response).findings, [
    { path: '$[0].password', field: 'password', rule: 'sensitive_field' },
    { path: '$[1][0].privateKey', field: 'privateKey', rule: 'sensitive_field' }
  ]);
});

test('matches field names case-insensitively and reports the key as written', () => {
  const result = detectSensitiveFields({ PASSWORDHASH: 'a', AccessToken: 'b' });

  assert.deepEqual(result.findings, [
    { path: '$.PASSWORDHASH', field: 'PASSWORDHASH', rule: 'sensitive_field' },
    { path: '$.AccessToken', field: 'AccessToken', rule: 'sensitive_field' }
  ]);
});

test('detects custom field names passed in options.fields', () => {
  const result = detectSensitiveFields(
    { internalNotes: 'n', id: 1 },
    { fields: ['internalNotes'] }
  );

  assert.deepEqual(result.findings, [
    { path: '$.internalNotes', field: 'internalNotes', rule: 'sensitive_field' }
  ]);
});

test('uses only custom fields when includeDefaults is false', () => {
  const result = detectSensitiveFields(
    { password: 'p', internalNotes: 'n' },
    { fields: ['internalNotes'], includeDefaults: false }
  );

  assert.deepEqual(result.findings, [
    { path: '$.internalNotes', field: 'internalNotes', rule: 'sensitive_field' }
  ]);
});

test('does not treat similar but non-sensitive names as sensitive', () => {
  const response = {
    tokenCount: 3,
    passwordLength: 12,
    secretary: 'Jo',
    resetTokenExpiry: '2026-01-01',
    keys: []
  };

  assert.deepEqual(detectSensitiveFields(response), { safe: true, findings: [] });
});

test('handles empty objects and arrays', () => {
  assert.deepEqual(detectSensitiveFields({}), { safe: true, findings: [] });
  assert.deepEqual(detectSensitiveFields([]), { safe: true, findings: [] });
});

test('handles null, undefined, and primitive inputs safely', () => {
  for (const input of [null, undefined, 'password', 42, true]) {
    assert.deepEqual(detectSensitiveFields(input), { safe: true, findings: [] });
  }
});

test('reports the same field name at different paths separately', () => {
  const response = {
    secret: 'top',
    nested: { secret: 'inner' }
  };

  assert.deepEqual(detectSensitiveFields(response).findings, [
    { path: '$.secret', field: 'secret', rule: 'sensitive_field' },
    { path: '$.nested.secret', field: 'secret', rule: 'sensitive_field' }
  ]);
});

test('does not modify the input', () => {
  const response = {
    user: { passwordHash: 'a', tags: [{ resetToken: 'b' }] }
  };
  const snapshot = JSON.parse(JSON.stringify(response));

  detectSensitiveFields(response, { fields: ['tags'] });

  assert.deepEqual(response, snapshot);
});

test('never includes sensitive values in findings', () => {
  const secretValue = 'super-secret-value-123';
  const response = {
    password: secretValue,
    nested: [{ accessToken: secretValue }]
  };

  const serialized = JSON.stringify(detectSensitiveFields(response));

  assert.equal(serialized.includes(secretValue), false);
});

test('skips circular references without recursing forever', () => {
  const response = { name: 'loop', passwordHash: 'h' };
  response.self = response;

  assert.deepEqual(detectSensitiveFields(response).findings, [
    { path: '$.passwordHash', field: 'passwordHash', rule: 'sensitive_field' }
  ]);
});

test('uses bracket notation for keys that are not identifiers', () => {
  const response = { 'reset-token': { 'private key': 'k', privateKey: 'x' } };

  assert.deepEqual(detectSensitiveFields(response).findings, [
    {
      path: '$["reset-token"].privateKey',
      field: 'privateKey',
      rule: 'sensitive_field'
    }
  ]);
});
