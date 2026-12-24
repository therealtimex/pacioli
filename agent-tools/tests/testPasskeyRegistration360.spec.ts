/**
 * Issue 360, part 3: a passkey that a device just made. Each refusal is
 * tried alone. All names are made up (shared rule 9).
 */
import { randomBytes } from 'crypto';
import test from 'tape';
import { challengeFor, checkAssertion, PasskeyRefusal } from '../passkeyCheck';
import { checkRegistration, PasskeyRegistration } from '../passkeyRegistration';
import {
  cborMap,
  Device,
  HAS_KEY,
  ORIGIN,
  PRESENT,
  RP_ID,
  VERIFIED,
} from './passkeyDevice360';

const ALL = PRESENT | VERIFIED | HAS_KEY;
const statement = { v: 'registration', chain: 'chain-1' };
const random = randomBytes(32);
const expected = { random, statement, origin: ORIGIN, rpId: RP_ID };
const challenge = challengeFor(random, statement);

test('360: each kind of key is read from what the device says', (t) => {
  for (const algorithm of [-7, -8, -257] as const) {
    const device = new Device(algorithm);
    const made = checkRegistration(
      device.create({ challenge, signCount: 3, flags: ALL | 8 }),
      expected
    );
    t.deepEqual(
      made,
      {
        ok: true,
        key: device.key,
        signCount: 3,
        backupEligible: true,
        backupState: false,
      },
      `${algorithm}`
    );
    const key = made.ok ? made.key : device.key;
    t.ok(
      checkAssertion(device.sign({ challenge }), { ...expected, key }).ok,
      'and checks what it signs'
    );
  }
  t.end();
});

test('360: a registration that is not this one is refused', (t) => {
  const device = new Device();
  const is = (
    why: PasskeyRefusal,
    what: string,
    made: PasskeyRegistration,
    more = {}
  ) =>
    t.deepEqual(
      checkRegistration(made, { ...expected, ...more }),
      { ok: false, why },
      what
    );
  const make = (s: Partial<Parameters<Device['create']>[0]>, key?: Buffer) =>
    device.create({ challenge, ...s }, key);
  is('OTHER_STATEMENT', 'a signature', make({ type: 'webauthn.get' }));
  is('OTHER_STATEMENT', 'other', make({ challenge: randomBytes(64) }));
  is('OTHER_STATEMENT', 'another act', make({}), { statement: { v: 'x' } });
  is('OTHER_ORIGIN', 'another page', make({ origin: 'https://evil.example' }));
  is('OTHER_NAME', 'another name', make({ rpId: 'evil.example' }));
  is('NOT_VERIFIED_BY_DEVICE', 'no check', make({ flags: PRESENT | HAS_KEY }));
  is('NOT_VERIFIED_BY_DEVICE', 'nobody', make({ flags: VERIFIED | HAS_KEY }));
  is('NOT_DEVICE_BOUND', 'on several', make({ flags: ALL | 8 }), {
    deviceBound: true,
  });
  is('MALFORMED', 'in a page', make({ client: { crossOrigin: true } }));
  is('MALFORMED', 'another id', { ...make({}), credentialId: 'b3RoZXI' });
  is('MALFORMED', 'no data', { ...make({}), authenticatorData: '' });
  is('MALFORMED', 'no page', { ...make({}), clientDataJSON: 'e30' });
  is(
    'MALFORMED',
    'no key',
    make({ flags: PRESENT | VERIFIED, more: Buffer.alloc(0) })
  );
  is(
    'MALFORMED',
    'said to have none',
    make({ flags: PRESENT | VERIFIED | 128 })
  );
  for (const length of [1, 17, 18, 20])
    is('MALFORMED', `cut at ${length}`, make({ more: Buffer.alloc(length) }));

  const cose = device.cose();
  const but = (label: number, v: number | Buffer) =>
    cborMap(cose.map(([k, was]) => [k, k === label ? v : was]));
  const good = cborMap(cose);
  const bad: Record<string, Buffer> = {
    'another kind': but(1, 1),
    'an algorithm that is not taken': but(3, -35),
    'another algorithm': but(3, -8),
    'another curve': but(-1, 2),
    'not on the curve': but(-2, Buffer.alloc(32, 7)),
    'a short part': but(-3, Buffer.alloc(3, 7)),
    'a number for bytes': but(-2, 7),
    'one label twice': cborMap([...cose.slice(0, 4), cose[3]]),
    'a part missing': cborMap(cose.slice(0, 4)),
    'cut off': good.subarray(0, good.length - 1),
    nothing: Buffer.alloc(0),
    'no map': Buffer.from([0x80]),
    'a map without an end': Buffer.from([0xbf]),
    'more than there is': Buffer.from([0xa1, 0x01, 0x59, 0xff, 0xff, 0]),
  };
  for (const [what, key] of Object.entries(bad))
    is('BAD_KEY', what, make({}, key));
  const small = new Device(-257);
  is(
    'BAD_KEY',
    'an RSA key that is too short',
    small.create(
      { challenge },
      cborMap(
        small.cose().map(([k, v]) => [k, k === -1 ? Buffer.alloc(128, 201) : v])
      )
    )
  );
  t.end();
});
