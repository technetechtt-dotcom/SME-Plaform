import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeBase32,matchStep,seal,open } from '../src/mfa.js';
test('base32 RFC 4648 vectors',()=>{assert.equal(encodeBase32(Buffer.from('foobar')),'MZXW6YTBOI');});
test('RFC 6238 SHA1 vector truncated to six digits and replay prevention',()=>{const secret=Buffer.from('12345678901234567890');assert.equal(matchStep(secret,'287082',-1,59000),1);assert.equal(matchStep(secret,'287082',1,59000),null);assert.equal(matchStep(secret,'abcdef',-1,59000),null);});
test('authenticated encryption round trip and tamper rejection',()=>{const previous=process.env.MFA_ENCRYPTION_KEY;process.env.MFA_ENCRYPTION_KEY='ab'.repeat(32);try{const raw=Buffer.from('test secret');const encrypted=seal(raw);assert.deepEqual(open(encrypted),raw);encrypted[13]^=1;assert.throws(()=>open(encrypted));}finally{if(previous===undefined)delete process.env.MFA_ENCRYPTION_KEY;else process.env.MFA_ENCRYPTION_KEY=previous;}});
