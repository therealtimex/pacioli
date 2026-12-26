/**
 * Issue 360, part 3: the ceremonies, from the first question to the row in
 * the company file. The device is played (passkeyDevice360.ts). All names
 * are made up (shared rule 9).
 */
import crypto from 'crypto';
import {
  CEREMONY_MS,
  created,
  letIn,
  rightCode,
  Start,
  Step,
  waitingPasskeys,
} from '../passkeyCeremonies';
import { usable } from '../passkeyChain';
import { readPasskeys } from '../passkeys';
import { newCode, recoveryPublicKey, writeCode } from '../recoveryCode';
import { Device, RP_ID, Signing } from './passkeyDevice360';
import { all, is, MAI, Person, told } from './passkeyPerson360';
import { withCompany } from './rulesCompany359';

withCompany(
  '360: the first passkey, with the code typed back',
  async (t, c) => {
    const owner = new Person(c.fyo);
    const phone = new Device();
    const shown = is(
      await owner.start({ kind: 'first', deviceName: '  My \n phone ' }),
      'type'
    );
    t.match(shown.code, /^([0-9A-Z]{5}-){5}[0-9A-Z]$/);
    t.equal(
      await told(() => owner.type(shown, writeCode(newCode()))),
      'OTHER_CODE',
      'another code'
    );
    t.equal(await told(() => owner.type(shown, 'x')), 'OTHER_CODE');
    t.equal(
      await told(() =>
        created(
          owner.here,
          shown.ceremony,
          phone.create({ challenge: Buffer.alloc(64) })
        )
      ),
      'OTHER_STATEMENT',
      'nothing before the code is typed back'
    );
    const make = is(
      await owner.type(shown, shown.code.toLowerCase().replace(/-/g, ' ')),
      'create'
    );
    t.deepEqual(
      [
        make.options.rp.id,
        make.options.attestation,
        make.options.authenticatorSelection.userVerification,
        make.options.excludeCredentials,
      ],
      [RP_ID, 'none', 'required', []]
    );
    t.equal(await told(() => owner.type(shown)), 'OTHER_STATEMENT', 'once');
    const sign = is(await owner.make(make, phone), 'sign');
    t.equal(sign.statement.v, 'passkey-first-1');
    t.deepEqual(
      (await readPasskeys(c.fyo)).id,
      null,
      'a passkey that was made is not registered yet'
    );
    const { chain } = is(await owner.sign(sign, phone), 'done');
    t.deepEqual(
      [chain.passkeys.size, chain.broken, chain.changed],
      [1, [], []]
    );
    t.ok(usable(chain, phone.key.credentialId, new Date().toISOString()));
    const [row] = await all(c, 'ApproverPasskey');
    t.deepEqual(
      [row.deviceName, row.addedBy, row.addedWith, row.approverCredential],
      ['My phone', 'Owner (synthetic)', 'first', 'owner']
    );
    t.equal(await told(() => owner.sign(sign, phone)), 'CEREMONY_ENDED');
    t.equal(
      await told(() => owner.start({ kind: 'first', deviceName: 'x' })),
      'PASSKEYS_EXIST'
    );

    // The code is nowhere in the file, in any way it was written.
    const tables = (await c.knex.raw(
      "SELECT name FROM sqlite_master WHERE type = 'table'"
    )) as { name: string }[];
    let file = '';
    for (const { name } of tables) file += JSON.stringify(await c.knex(name));
    const letters = shown.code.replace(/-/g, '');
    for (const text of [shown.code, letters])
      t.notOk(file.toUpperCase().includes(text), 'the code is not in the file');
  }
);

withCompany('360: another passkey, and a named approver’s', async (t, c) => {
  const owner = new Person(c.fyo);
  const { device: phone } = await owner.first();
  // The test company has a named approver, APC-0001.
  const mai = new Person(c.fyo, MAI);
  for (const start of [
    { kind: 'first', deviceName: 'x' },
    { kind: 'code', by: await owner.name(phone) },
    { kind: 'recover', deviceName: 'x', typed: 'x' },
    { kind: 'revoke', by: 'x', revoked: 'x' },
  ] as Start[])
    t.equal(await told(() => mai.start(start)), 'OWNER_ONLY', start.kind);

  const tablet = new Device();
  const waits = is(
    await mai.make(
      await mai.start({ kind: 'add', deviceName: 'Tablet' }),
      tablet
    ),
    'wait'
  );
  t.notOk((await readPasskeys(c.fyo)).passkeys.has(tablet.key.credentialId));
  t.equal(await told(async () => waitingPasskeys(mai.here)), 'OWNER_ONLY');
  const by = await owner.name(phone);
  t.equal(await told(() => letIn(mai.here, waits.ceremony, by)), 'OWNER_ONLY');
  const [seen] = waitingPasskeys(owner.here);
  t.deepEqual(
    [seen.deviceName, seen.addedFor, seen.check],
    ['Tablet', 'APC-0001', waits.check],
    'both devices show the same number'
  );
  t.match(waits.check, /^\d{3} \d{3}$/);
  const ask = is(await letIn(owner.here, waits.ceremony, by), 'sign');
  t.deepEqual(
    ask.options.allowCredentials.map((a) => a.id),
    [phone.key.credentialId]
  );
  t.equal(
    await told(() => owner.sign(ask, tablet)),
    'OTHER_PASSKEY',
    'not by itself'
  );
  t.equal(await told(() => mai.sign(ask, phone)), 'CEREMONY_ENDED');
  is(await owner.sign(ask, phone), 'done');
  const chain = await readPasskeys(c.fyo);
  t.equal(
    chain.passkeys.get(tablet.key.credentialId)?.approverCredential,
    'APC-0001'
  );
  t.deepEqual(waitingPasskeys(owner.here), []);
  t.equal(
    await told(async () =>
      owner.start({ kind: 'code', by: await owner.name(tablet) })
    ),
    'NOT_USABLE',
    'and it changes nothing here'
  );

  // The same device twice; a sign-in that ended while it waited.
  const again = is(
    await mai.start({ kind: 'add', deviceName: 'Again' }),
    'create'
  );
  t.deepEqual(
    again.options.excludeCredentials.map((e) => e.id),
    [tablet.key.credentialId]
  );
  t.equal(await told(() => mai.make(again, tablet)), 'PASSKEY_KNOWN');
  const late = await mai.make(again, new Device());
  await c
    .knex('ApproverCredential')
    .where({ name: 'APC-0001' })
    .update({ revokedAt: new Date() });
  t.equal(
    await told(() => letIn(owner.here, late.ceremony, by)),
    'SIGN_IN_ENDED'
  );
  t.equal(
    await letIn(owner.here, late.ceremony, by).then(
      () => 'let in',
      (e: { code?: string }) => e.code
    ),
    'CONFLICT',
    'not the 403 that would sign the owner out'
  );
  t.equal(
    await told(() => mai.start({ kind: 'add', deviceName: 'x' })),
    'SIGN_IN_ENDED'
  );
});

withCompany('360: a new code, a revoke, and the way back', async (t, c) => {
  const owner = new Person(c.fyo);
  const { device: phone, code } = await owner.first();
  const laptop = await owner.another(phone);
  const by = await owner.name(laptop);

  const shown = await owner.start({ kind: 'code', by });
  const { code: code2 } = is(shown, 'type');
  t.ok(await rightCode(owner.here, code), 'the old one works meanwhile');
  is(await owner.sign(await owner.type(shown), laptop), 'done');
  t.equal(await told(() => rightCode(owner.here, code)), 'OTHER_CODE');
  t.ok(await rightCode(owner.here, code2));

  t.equal(
    await told(() => owner.start({ kind: 'revoke', by, revoked: 'PK-x' })),
    'NO_SUCH_PASSKEY'
  );
  const lost = await owner.name(phone);
  is(
    await owner.sign(
      await owner.start({ kind: 'revoke', by, revoked: lost }),
      laptop
    ),
    'done'
  );
  t.equal(
    await told(() => owner.start({ kind: 'revoke', by, revoked: lost })),
    'REVOKED_ALREADY',
    'nobody signs for nothing'
  );
  t.equal(
    await told(() => owner.start({ kind: 'code', by: lost })),
    'NOT_USABLE'
  );

  // The laptop is lost too: only the code is left.
  const start = (typed: string) =>
    owner.start({ kind: 'recover', deviceName: 'New phone', typed });
  t.equal(await told(() => start('7ZKQ4')), 'NOT_A_CODE');
  t.equal(await told(() => start(code)), 'OTHER_CODE');
  const make = await start(code2);
  const fresh = new Device();
  const { chain } = is(await owner.make(make, fresh), 'done');
  const now = new Date().toISOString();
  t.ok(usable(chain, fresh.key.credentialId, now), 'one touch, and it counts');
  t.ok(chain.code?.endsAt, 'the code ends by itself');
  const row = (await all(c, 'ApproverPasskey')).find(
    (r) => r.deviceName === 'New phone'
  );
  t.deepEqual([row.addedWith, row.revokedAt], ['code', null]);
  owner.clock = 25 * 3_600_000;
  t.equal(await told(() => start(code2)), 'CODE_ENDED');
});

withCompany('360: wrong codes keep nobody waiting', async (t, c) => {
  const owner = new Person(c.fyo);
  const { code } = await owner.first();
  for (let i = 0; i < 20; i++)
    t.equal(
      await told(() => rightCode(owner.here, writeCode(newCode()))),
      'OTHER_CODE'
    );
  t.ok(await rightCode(owner.here, code));
});

withCompany('360: the number is the server’s own', async (t, c) => {
  const owner = new Person(c.fyo);
  const { device: phone } = await owner.first();
  const drawn: number[] = [];
  const real = crypto.randomInt;
  // An agent with the owner's key makes a key of its choice, twice.
  const wait = async (device: Device) =>
    is(
      await owner.make(
        await owner.start({ kind: 'add', deviceName: 'Laptop' }),
        device
      ),
      'wait'
    );
  const device = new Device();
  (crypto as any).randomInt = () => drawn.shift();
  try {
    drawn.push(42, 42, 42, 7, 999_999);
    const one = await wait(device);
    const two = await wait(device);
    const three = await wait(new Device());
    t.deepEqual(
      [one.check, two.check, three.check],
      ['000 042', '000 007', '999 999'],
      'one key, two numbers; and never one that waits already'
    );
    // Asked for, and not signed yet: it still waits, for another try.
    const by = await owner.name(phone);
    await letIn(owner.here, two.ceremony, by);
    t.deepEqual(
      waitingPasskeys(owner.here).map((w) => w.check),
      ['000 042', '000 007', '999 999']
    );
    is(
      await owner.sign(await letIn(owner.here, two.ceremony, by), phone),
      'done'
    );
  } finally {
    (crypto as any).randomInt = real;
  }
  const other = await wait(new Device());
  t.match(other.check, /^\d{3} \d{3}$/);
});

withCompany('360: what the device answers has to fit', async (t, c) => {
  const owner = new Person(c.fyo);
  const { device: phone } = await owner.first();
  const laptop = await owner.another(phone);
  const by = await owner.name(phone);
  const revoked = await owner.name(laptop);
  const before = {
    rows: await all(c, 'ApproverPasskey'),
    actions: (await all(c, 'ApproverAction')).length,
  };
  const step = await owner.start({ kind: 'revoke', by, revoked });
  const edits: [string, Partial<Signing>, string][] = [
    ['another page', { origin: 'https://evil.example' }, 'OTHER_ORIGIN'],
    ['another name', { rpId: 'evil.example' }, 'OTHER_NAME'],
    ['nobody looked', { flags: 1 }, 'NOT_VERIFIED_BY_DEVICE'],
    ['another challenge', { challenge: Buffer.alloc(64) }, 'OTHER_STATEMENT'],
    ['a registration', { type: 'webauthn.create' }, 'OTHER_STATEMENT'],
  ];
  for (const [what, signing, why] of edits) {
    owner.signing = signing;
    t.equal(await told(() => owner.sign(step, phone)), why, what);
  }
  owner.signing = {};
  t.equal(await told(() => owner.sign(step, new Device())), 'OTHER_PASSKEY');
  const { company } = owner.here;
  for (const other of [
    { id: 'copy', name: company.name },
    { id: 'main', name: 'Công ty Sen' },
  ]) {
    owner.here.company = other;
    t.equal(await told(() => owner.sign(step, phone)), 'COMPANY_CHANGED');
  }
  owner.here.company = company;
  owner.here.rpId = 'other.example';
  t.equal(
    await told(() => owner.sign(step, phone)),
    'COMPANY_CHANGED',
    'the address was changed meanwhile'
  );
  t.equal(
    await told(() => owner.start({ kind: 'revoke', by, revoked })),
    'NOT_USABLE',
    'a passkey of another address'
  );
  owner.here.rpId = RP_ID;
  t.equal(
    await told(() => owner.start({ kind: 'code', by: 'PK-x' })),
    'NOT_USABLE',
    'one that is not there'
  );
  t.deepEqual(
    [await all(c, 'ApproverPasskey'), (await all(c, 'ApproverAction')).length],
    [before.rows, before.actions],
    'nothing was written'
  );

  // Two of them at once: the second one starts again.
  const other = await owner.start({ kind: 'revoke', by, revoked });
  is(await owner.sign(step, phone), 'done');
  t.equal(await told(() => owner.sign(other, phone)), 'PASSKEYS_CHANGED');
  const [{ usedAt }] = await c
    .knex('PasskeyChallenge')
    .orderBy('expiresAt', 'desc')
    .limit(1);
  t.equal(usedAt, null, 'the challenge wasn’t used up by what was refused');
});

withCompany('360: a passkey that counts has to count up', async (t, c) => {
  const owner = new Person(c.fyo);
  const phone = new Device();
  owner.counts.set(phone, 7);
  await owner.first(phone);
  const count = async () =>
    (await all(c, 'ApproverPasskey')).find((r) => r.deviceName === 'Phone')
      .signCount;
  t.equal(await count(), 7);
  const by = await owner.name(phone);
  const next = async (signCount: number) => {
    owner.counts.set(phone, signCount);
    const shown = await owner.start({ kind: 'code', by });
    const ask = await owner.type(shown);
    return told(() => owner.sign(ask, phone));
  };
  t.equal(await next(7), 'COUNT_WENT_BACK', 'there are two of it');
  t.equal(await next(0), 'COUNT_WENT_BACK');
  t.equal(await next(0), 'COUNT_WENT_BACK');
  t.deepEqual([await next(8), await count()], ['done', 8]);
  // All else is undone, but not that there may be a copy of it.
  const noticed = (await all(c, 'ApproverAction')).filter(
    (a) => a.action === 'passkey_count_went_back'
  );
  t.deepEqual(
    noticed.map((a) => JSON.parse(a.detail)),
    [
      { passkey: by, seen: 7, says: 7 },
      { passkey: by, seen: 7, says: 0 },
    ],
    'each once'
  );
});

withCompany('360: a ceremony ends', async (t, c) => {
  const owner = new Person(c.fyo);
  const phone = new Device();
  const first = () => owner.start({ kind: 'first', deviceName: 'Phone' });
  const shown = await first();
  owner.clock = CEREMONY_MS;
  t.equal(await told(() => owner.type(shown)), 'CEREMONY_ENDED', 'by itself');

  const late = await owner.make(await owner.type(await first()), phone);
  owner.clock += 2 * 60_000 + 1000;
  t.equal(
    await told(() => owner.sign(late, phone)),
    'CHALLENGE_EXPIRED',
    'two minutes to sign'
  );
  const many: Step[] = [];
  for (let i = 0; i < 6; i++) many.push(await first());
  t.equal(
    await told(() => owner.type(many[0])),
    'CEREMONY_ENDED',
    'the oldest'
  );
  t.equal(await told(() => owner.type(many[1])), 'done');

  const invisible = ['\u202e', '\u200b', '\u0007', '\ufeff'];
  for (const deviceName of [
    '',
    '  ',
    'x'.repeat(61),
    ...invisible.map((x) => `La${x}ptop`),
  ])
    t.equal(
      await told(() => owner.start({ kind: 'first', deviceName })),
      'DEVICE_NAME'
    );
  t.deepEqual(await all(c, 'ApproverPasskey'), []);
  t.equal(
    await told(() => owner.start({ kind: 'add', deviceName: 'x' })),
    'NO_PASSKEY',
    'the first one comes first'
  );
});

withCompany('360: a chain of its own for a copy', async (t, c) => {
  const owner = new Person(c.fyo);
  const { device: phone, code, chain: old } = await owner.first();
  const by = await owner.name(phone);
  const shown = await owner.start({ kind: 'chain', by, deviceName: 'New' });
  const { code: code2 } = is(shown, 'type');
  const fresh = new Device();
  const one = is(await owner.make(await owner.type(shown), fresh), 'sign');
  t.equal(one.statement.v, 'passkey-chain-1');
  const two = is(await owner.sign(one, phone), 'sign');
  t.equal(two.statement.v, 'passkey-first-1');
  t.equal((await readPasskeys(c.fyo)).id, old.id, 'not before both signed');
  const { chain } = is(await owner.sign(two, fresh), 'done');
  const now = new Date().toISOString();
  t.notEqual(chain.id, old.id);
  t.ok(usable(chain, fresh.key.credentialId, now));
  t.notOk(usable(chain, phone.key.credentialId, now));
  t.equal(await told(() => rightCode(owner.here, code)), 'OTHER_CODE');
  t.ok(await rightCode(owner.here, code2));
  t.equal(
    chain.code?.publicKey,
    recoveryPublicKey(await rightCode(owner.here, code2), chain.id!)
  );
});

withCompany('360: nothing starts on a damaged chain', async (t, c) => {
  const owner = new Person(c.fyo);
  const { device: phone, code } = await owner.first();
  const laptop = await owner.another(phone);
  const by = await owner.name(laptop);
  is(
    await owner.sign(
      await owner.start({
        kind: 'revoke',
        by,
        revoked: await owner.name(phone),
      }),
      laptop
    ),
    'done'
  );
  await c
    .knex('ApproverAction')
    .where({ action: 'passkey_revoke' })
    .update({ passkeyAssertion: '{}' });
  for (const start of [
    { kind: 'first', deviceName: 'x' },
    { kind: 'add', deviceName: 'x' },
    { kind: 'recover', deviceName: 'x', typed: code },
    { kind: 'chain', deviceName: 'x', by },
    { kind: 'code', by },
    { kind: 'revoke', by, revoked: by },
  ] as Start[])
    t.equal(await told(() => owner.start(start)), 'REVOKE_DAMAGED', start.kind);
  t.equal(
    await told(() => owner.start({ kind: 'settle', by, kept: 'x' })),
    'NO_FORK'
  );
});

withCompany('360: while a passkey waits for the owner', async (t, c) => {
  const owner = new Person(c.fyo);
  const mai = new Person(c.fyo, MAI);
  const { device: phone } = await owner.first();
  const by = await owner.name(phone);
  const start = (who: Person) =>
    who.start({ kind: 'add', deviceName: 'Tablet' });
  const wait = async () => mai.make(await start(mai), new Device());

  const early = await start(mai);
  t.equal(
    await told(() => letIn(owner.here, early.ceremony, by)),
    'CEREMONY_ENDED',
    'nothing was made yet'
  );
  const other = await owner.start({ kind: 'code', by });
  t.equal(
    await told(() => letIn(owner.here, other.ceremony, by)),
    'CEREMONY_ENDED',
    'and that adds none'
  );
  const late = await wait();
  owner.clock = CEREMONY_MS;
  t.equal(
    await told(() => letIn(owner.here, late.ceremony, by)),
    'CEREMONY_ENDED'
  );
  owner.clock = 0;
  const later = await wait();
  t.deepEqual(
    waitingPasskeys(owner.here).map((w) => w.ceremony),
    [later.ceremony]
  );
  owner.clock = CEREMONY_MS;
  t.deepEqual(waitingPasskeys(owner.here), [], 'it ended by itself');
  owner.clock = 0;

  // Mai's sign-in ends after the owner was asked, before the signature.
  const last = await wait();
  const ask = await letIn(owner.here, last.ceremony, by);
  await c
    .knex('ApproverCredential')
    .where({ name: 'APC-0001' })
    .update({ revokedAt: new Date() });
  t.equal(await told(() => owner.sign(ask, phone)), 'SIGN_IN_ENDED');
  t.equal((await all(c, 'ApproverPasskey')).length, 1);
});

withCompany('360: which devices are asked to make no other', async (t, c) => {
  const owner = new Person(c.fyo);
  const { device: phone } = await owner.first();
  const laptop = await owner.another(phone);
  const asked = async () =>
    is(
      await owner.start({ kind: 'add', deviceName: 'x' }),
      'create'
    ).options.excludeCredentials.map((e) => e.id);
  const ids = (...of: Device[]) => of.map((d) => d.key.credentialId).sort();
  t.deepEqual((await asked()).sort(), ids(phone, laptop));
  const revoked = await owner.name(phone);
  is(
    await owner.sign(
      await owner.start({
        kind: 'revoke',
        by: await owner.name(laptop),
        revoked,
      }),
      laptop
    ),
    'done'
  );
  t.deepEqual(await asked(), ids(laptop), 'a revoked one may make another');
  const shown = await owner.start({
    kind: 'chain',
    by: await owner.name(laptop),
    deviceName: 'New',
  });
  t.deepEqual(
    is(await owner.type(shown), 'create').options.excludeCredentials,
    [],
    'and each may in a chain of its own'
  );
});

withCompany('360: a new code whose record is damaged', async (t, c) => {
  const owner = new Person(c.fyo);
  const { device: phone, code } = await owner.first();
  const by = await owner.name(phone);
  const kept = await c
    .knex('SingleValue')
    .where({ fieldname: 'recoveryPublicKey' })
    .first();
  const shown = await owner.start({ kind: 'code', by });
  is(await owner.sign(await owner.type(shown), phone), 'done');
  await c
    .knex('ApproverAction')
    .where({ action: 'recovery_code_new' })
    .update({ passkeyAssertion: '{}' });
  await c
    .knex('SingleValue')
    .where({ fieldname: 'recoveryPublicKey' })
    .update({ value: kept.value });
  t.equal(
    await told(() => rightCode(owner.here, code)),
    'CODE_TAKEN',
    'the one before it doesn’t come back'
  );
  t.equal(
    await told(() => owner.start({ kind: 'code', by })),
    'CODE_TAKEN',
    'nor is one shown that wouldn’t work'
  );
  t.ok(
    usable(
      await readPasskeys(c.fyo),
      phone.key.credentialId,
      new Date().toISOString()
    )
  );
});
