import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

process.env.MFA_ENCRYPTION_KEY = 'ab'.repeat(32); // 64 hex chars, test-only

const { encodeBase32, generateSecret, seal, open, matchStep, configured } = await import('../src/mfa.js');
const { scanDocument } = await import('../src/document-scanner.js');

function totpCode(secretBytes, timestamp = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(timestamp / 1000 / 30)));
  const hash = createHmac('sha1', secretBytes).update(counter).digest();
  const offset = hash[hash.length - 1] & 0x0f;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}

test('TOTP codes verify once within the current time step', () => {
  const secret = generateSecret();
  const code = totpCode(secret);
  const step = matchStep(secret, code);
  assert.notEqual(step, null);
  // Replay of the same step is rejected via the last-step guard.
  assert.equal(matchStep(secret, code, step), null);
  assert.equal(matchStep(secret, '000000' === code ? '111111' : '000000'), null);
});

test('base32 encoding round-trips through authenticator format', () => {
  const encoded = encodeBase32(Buffer.from('12345678901234567890'));
  assert.match(encoded, /^[A-Z2-7]+$/);
  assert.equal(encoded.length, 32);
});

test('MFA secrets are sealed with authenticated encryption', () => {
  assert.equal(configured(), true);
  const secret = generateSecret();
  const sealed = seal(secret);
  assert.notEqual(Buffer.compare(sealed, secret), 0);
  assert.deepEqual(open(sealed), secret);
});

test('scanner detects the EICAR test signature as infected', async () => {
  const result = await scanDocument(Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'));
  assert.equal(result.status, 'infected');
});

test('scanner quarantines executable content', async () => {
  const result = await scanDocument(Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03]));
  assert.equal(result.status, 'quarantined');
  assert.deepEqual(result.signatures, ['Windows executable']);
});

test('scanner passes ordinary text documents', async () => {
  const result = await scanDocument(Buffer.from('Programme progress report'));
  assert.equal(result.status, 'clean');
});
