/**
 * Issue 360, part 1: a passkey's signature on a statement, and the recovery
 * code. Each refusal is tried alone, on an assertion that otherwise holds.
 * All names and figures are made up (shared rule 9).
 */
import { generateKeyPairSync, randomBytes } from 'crypto';
import test from 'tape';
import {
  challengeFor,
  checkAssertion,
  countsUp,
  Expected,
  fromBase64url,
  PasskeyAssertion,
  PasskeyRefusal,
  readAuthenticatorData,
  readPublicKey,
} from '../passkeyCheck';
import {
  allPostingsStored,
  DecisionStatement,
  postingSigned,
  RecoveredPasskeyStatement,
  signedInTime,
  statementTimes,
} from '../passkeyStatements';
import {
  codeSigned,
  newCode,
  readCode,
  recoveryPublicKey,
  signWithCode,
  writeCode,
} from '../recoveryCode';
import { Device, ORIGIN, PRESENT, RP_ID, VERIFIED } from './passkeyDevice360';

const NOW = new Date('2026-12-24T09:00:00.000Z');
const CHAIN = 'chain-1';
const BE = 8;
const BS = 16;

const statementOf = (device: Device): DecisionStatement => ({
  v: 'passkey-decision-1',
  chain: CHAIN,
  company: { id: 'main', name: 'Công ty Hoa Sen' },
  rpId: RP_ID,
  approval: 'APR-0001',
  decision: 'approve',
  reason: 'Seen the bill',
  approverCredential: 'owner',
  passkey: device.key.credentialId,
  action: 'submit',
  contentHash: 'c'.repeat(64),
  posting: 'p'.repeat(64),
  rulesVersion: 2,
  rulesHash: 'r'.repeat(64),
  ...statementTimes(NOW),
});

function ceremony(algorithm: -7 | -8 | -257 = -7) {
  const device = new Device(algorithm);
  const random = randomBytes(32);
  const statement = statementOf(device);
  const expected: Expected = {
    key: device.key,
    random,
    statement,
    origin: ORIGIN,
    rpId: RP_ID,
  };
  const challenge = challengeFor(random, statement);
  return { device, random, statement, expected, challenge };
}

test('issue 360: each kind of key signs, and says what kind of passkey it is', (t) => {
  for (const algorithm of [-7, -8, -257] as const) {
    const { device, expected, challenge } = ceremony(algorithm);
    t.deepEqual(
      checkAssertion(device.sign({ challenge, signCount: 7 }), expected),
      { ok: true, signCount: 7, backupEligible: false, backupState: false },
      `${algorithm}: on one device`
    );
    const flags = PRESENT | VERIFIED | BE | BS;
    t.deepEqual(
      checkAssertion(device.sign({ challenge, flags }), expected),
      { ok: true, signCount: 0, backupEligible: true, backupState: true },
      `${algorithm}: kept on several`
    );
  }
  t.end();
});

test('issue 360: the code and its key stay what they are', (t) => {
  // Worked out apart from Pacioli: whoever has a code on paper needs these.
  const code = Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex');
  t.equal(writeCode(code), '000G4-0R40M-30E20-9185G-R38E1-Y');
  t.equal(
    recoveryPublicKey(code, 'chain-1'),
    'MCowBQYDK2VwAyEACt3M6nZSGWXWD8472Kb58ZJd9HjVUbH3QhviNU6Nkb0'
  );
  t.end();
});

test('issue 360: a signature has no key in its data', (t) => {
  const { device, expected, challenge } = ceremony();
  const flags = PRESENT | VERIFIED | 64;
  t.deepEqual(
    checkAssertion(
      device.sign({ challenge, flags, more: Buffer.alloc(9) }),
      expected
    ),
    { ok: false, why: 'MALFORMED' }
  );
  t.end();
});

test('issue 360: whatever is not exactly this statement is refused', (t) => {
  const { device, random, statement, expected, challenge } = ceremony();
  const good = device.sign({ challenge });
  t.ok(checkAssertion(good, expected).ok, 'holds as it is');
  const is = (
    why: PasskeyRefusal,
    what: string,
    a: PasskeyAssertion,
    e: Partial<Expected> = {}
  ) =>
    t.deepEqual(
      checkAssertion(a, { ...expected, ...e }),
      { ok: false, why },
      what
    );

  for (const [field, value] of Object.entries({
    // An act that comes later (issue 268), by its kind or by its word.
    v: 'passkey-withdrawal-1',
    decision: 'withdraw',
    chain: 'chain-2',
    company: { id: 'b', name: 'Công ty Hoa Sen' },
    rpId: 'other.example',
    approval: 'APR-0002',
    reason: 'Other words',
    approverCredential: 'APC-0001',
    action: 'cancel',
    contentHash: 'd'.repeat(64),
    posting: 'none',
    rulesVersion: 3,
    rulesHash: null,
    expiresAt: '2026-12-24T10:00:00.000Z',
  }))
    is('OTHER_STATEMENT', `another ${field}`, good, {
      statement: { ...statement, [field]: value },
    });
  is('OTHER_STATEMENT', 'one field more', good, {
    statement: { ...statement, note: 1 },
  });
  is('OTHER_STATEMENT', 'other random bytes', good, {
    random: randomBytes(32),
  });
  const creating = device.sign({ challenge, type: 'webauthn.create' });
  is('OTHER_STATEMENT', 'made while registering', creating);
  is(
    'OTHER_ORIGIN',
    'another port',
    device.sign({ challenge, origin: `${ORIGIN}:8443` })
  );
  is(
    'OTHER_ORIGIN',
    'http',
    device.sign({ challenge, origin: 'http://books.example' })
  );
  is('OTHER_NAME', 'another name', device.sign({ challenge, rpId: 'example' }));
  is(
    'NOT_VERIFIED_BY_DEVICE',
    'only present',
    device.sign({ challenge, flags: PRESENT })
  );
  is(
    'NOT_VERIFIED_BY_DEVICE',
    'only verified',
    device.sign({ challenge, flags: VERIFIED })
  );
  is(
    'NOT_DEVICE_BOUND',
    'a passkey that can be on several devices',
    device.sign({ challenge, flags: PRESENT | VERIFIED | BE }),
    { deviceBound: true }
  );
  t.ok(
    checkAssertion(good, { ...expected, deviceBound: true }).ok,
    'one that stays'
  );

  const other = new Device();
  is('OTHER_PASSKEY', "another person's", other.sign({ challenge }));
  is('BAD_SIGNATURE', "another key under this one's id", {
    ...other.sign({ challenge }),
    credentialId: device.key.credentialId,
  });
  const counted = device.sign({ challenge, signCount: 9 });
  is('BAD_SIGNATURE', 'the count changed afterwards', {
    ...good,
    authenticatorData: counted.authenticatorData,
  });
  is('BAD_SIGNATURE', 'no signature in it', { ...good, signature: 'AAAA' });
  t.throws(() => challengeFor(random.subarray(1), statement), /32 random/);
  t.end();
});

test('issue 360: what a browser never gives', (t) => {
  const { device, expected, challenge } = ceremony();
  const good = device.sign({ challenge });
  const is = (what: string, a: PasskeyAssertion, why = 'MALFORMED') =>
    t.deepEqual(checkAssertion(a, expected), { ok: false, why }, what);
  is('padding', { ...good, signature: `${good.signature}=` });
  is('no text', { ...good, signature: 1 as unknown as string });
  is('too short', { ...good, authenticatorData: 'AAAA' });
  is('not JSON', { ...good, clientDataJSON: 'AAAA' });
  is('null', {
    ...good,
    clientDataJSON: Buffer.from('null').toString('base64url'),
  });
  is(
    'inside another page',
    device.sign({ challenge, client: { crossOrigin: true } })
  );
  is(
    'with the outer page',
    device.sign({ challenge, client: { topOrigin: ORIGIN } })
  );
  is('no origin', device.sign({ challenge, client: { origin: undefined } }));
  is(
    'kept elsewhere, but can not be',
    device.sign({ challenge, flags: PRESENT | VERIFIED | BS })
  );
  const more = Buffer.from([0xa0]);
  is('more bytes than announced', device.sign({ challenge, more }));
  const announced = PRESENT | VERIFIED | 128;
  is(
    'fewer bytes than announced',
    device.sign({ challenge, flags: announced })
  );
  t.ok(
    checkAssertion(device.sign({ challenge, flags: announced, more }), expected)
      .ok,
    'extensions, announced'
  );
  t.equal(readAuthenticatorData(Buffer.alloc(36)), null);
  t.equal(fromBase64url('A'), null, 'one letter is no byte');
  t.end();
});

test('issue 360: a stored key has to be of its kind', (t) => {
  const { device, expected, challenge } = ceremony();
  const good = device.sign({ challenge });
  const spki = (k: { export(o: object): string | Buffer }) =>
    (k.export({ format: 'der', type: 'spki' }) as Buffer).toString('base64url');
  const rsa = generateKeyPairSync('rsa', { modulusLength: 1024 }).publicKey;
  const p384 = generateKeyPairSync('ec', { namedCurve: 'P-384' }).publicKey;
  for (const [what, publicKey, algorithm] of [
    ['another algorithm', device.key.publicKey, -8],
    ['an unknown one', device.key.publicKey, -47],
    ['a short RSA key', spki(rsa), -257],
    ['another curve', spki(p384), -7],
    ['no key', 'AAAA', -7],
    ['emptied', '', -7],
  ] as const) {
    t.equal(readPublicKey(publicKey, algorithm), null, what);
    const key = { ...device.key, publicKey, algorithm };
    t.deepEqual(
      checkAssertion(good, { ...expected, key }),
      { ok: false, why: 'BAD_KEY' },
      `${what}: refused, not thrown`
    );
  }
  t.end();
});

test('issue 360: the count, the time and the posting', (t) => {
  t.ok(countsUp(0, 0), 'one that never counts');
  t.ok(countsUp(0, 1));
  t.ok(countsUp(4, 9));
  t.notOk(countsUp(4, 4), 'stands still');
  t.notOk(countsUp(4, 3), 'goes back');
  t.notOk(countsUp(4, 0), 'stopped counting');

  const s = statementTimes(NOW);
  t.ok(signedInTime(s, s.issuedAt));
  t.ok(signedInTime(s, s.expiresAt));
  t.notOk(signedInTime(s, '2026-12-24T08:59:59.999Z'), 'before');
  t.notOk(signedInTime(s, '2026-12-24T09:02:00.001Z'), 'after');
  t.notOk(signedInTime(s, 'x'), 'no time');
  const longer = { ...s, expiresAt: '2027-12-24T09:00:00.000Z' };
  t.notOk(signedInTime(longer, s.issuedAt), 'a statement for a year');

  t.equal(postingSigned('submit', 'h'), 'h');
  t.equal(postingSigned('submit', null), null, 'ask again');
  t.equal(postingSigned('cancel', null), 'none');
  t.equal(postingSigned('confirm', null), 'none');
  t.ok(allPostingsStored([{ posting: [] }, { posting: [{}] }]));
  t.notOk(
    allPostingsStored([{ posting: [{}] }, { posting: null }]),
    'one of two'
  );
  t.notOk(allPostingsStored([]), 'no documents');
  t.end();
});

test('issue 360: the recovery code, written and typed back', (t) => {
  for (const code of [
    Buffer.alloc(16),
    Buffer.alloc(16, 255),
    ...Array.from({ length: 200 }, newCode),
  ]) {
    const text = writeCode(code);
    if (
      !/^([0-9A-HJKMNP-TV-Z]{5}-){5}[0-9A-HJKMNP-TV-Z]$/.test(text) ||
      !readCode(text)?.equals(code)
    )
      t.fail(`${code.toString('hex')} is written ${text}`);
  }
  const code = Buffer.from('00112233445566778899aabbccddeeff', 'hex');
  const text = writeCode(code);
  const typed = text.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o');
  t.ok(readCode(typed.replace(/1/g, 'l'))?.equals(code), 'as people type it');
  for (const wrong of [
    text.slice(1),
    `${text}0`,
    text.replace(/.$/, 'U'),
    '',
    5,
  ])
    t.equal(readCode(wrong), null, `not a code: ${String(wrong)}`);
  t.throws(() => writeCode(Buffer.alloc(15)), /16 bytes/);
  t.end();
});

test('issue 360: a passkey registered with the code can be checked for good', (t) => {
  const code = newCode();
  const key = recoveryPublicKey(code, CHAIN);
  const device = new Device();
  const statement: RecoveredPasskeyStatement = {
    v: 'passkey-recovered-1',
    follows: 'f'.repeat(64),
    recoveryKey: key,
    chain: CHAIN,
    rpId: RP_ID,
    newPasskey: device.key.credentialId,
    publicKey: device.key.publicKey,
    algorithm: device.key.algorithm,
    registrationHash: 'a'.repeat(64),
    at: NOW.toISOString(),
  };
  const signature = signWithCode(code, CHAIN, statement);
  t.ok(codeSigned(key, statement, signature), 'with nothing secret');
  t.equal(recoveryPublicKey(Buffer.from(code), CHAIN), key, 'typed again');
  for (const [field, value] of Object.entries({
    v: 'passkey-withdrawal-1',
    chain: 'chain-2',
    rpId: 'other.example',
    newPasskey: new Device().key.credentialId,
    publicKey: new Device().key.publicKey,
    registrationHash: 'b'.repeat(64),
    at: '2026-12-25T09:00:00.000Z',
  }))
    t.notOk(
      codeSigned(key, { ...statement, [field]: value }, signature),
      `for another ${field}`
    );
  t.notOk(
    codeSigned(recoveryPublicKey(code, 'chain-2'), statement, signature),
    "another company's key of the same code"
  );
  t.notOk(
    codeSigned(key, statement, signWithCode(newCode(), CHAIN, statement)),
    'another code'
  );
  for (const none of [undefined, null, '', 'AAAA', `${signature}=`])
    t.notOk(codeSigned(key, statement, none), `no signature: ${String(none)}`);
  t.notOk(codeSigned('AAAA', statement, signature), 'no key');
  t.notOk(
    codeSigned(device.key.publicKey, statement, signature),
    "a passkey's"
  );
  t.end();
});
