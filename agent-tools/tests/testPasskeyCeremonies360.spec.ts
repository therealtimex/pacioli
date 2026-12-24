/**
 * Issue 360, part 3: the ceremonies, from the first question to the row in
 * the company file. The device is played (passkeyDevice360.ts). All names
 * are made up (shared rule 9).
 */
import type { Fyo } from 'fyo';
import {
  CEREMONY_MS,
  created,
  Here,
  letIn,
  rightCode,
  signed,
  Start,
  startCeremony,
  Step,
  typedBack,
  waitingPasskeys,
} from '../passkeyCeremonies';
import { usable } from '../passkeyChain';
import { readPasskeys } from '../passkeys';
import { newCode, recoveryPublicKey, writeCode } from '../recoveryCode';
import { Device, ORIGIN, RP_ID, Signing } from './passkeyDevice360';
import { withCompany } from './rulesCompany359';

type Company = Parameters<Parameters<typeof withCompany>[1]>[1];
type Is<N extends Step['next']> = Extract<Step, { next: N }>;

const OWNER = { approverCredential: 'owner', approverId: 'Owner (synthetic)' };
const MAI = { approverCredential: 'APC-0001', approverId: 'Mai (synthetic)' };

function is<N extends Step['next']>(step: Step, next: N): Is<N> {
  if (step.next !== next)
    throw new Error(`the next step is ${step.next}, not ${next}`);
  return step as Is<N>;
}
const told = async (run: () => Promise<unknown>) => {
  try {
    await run();
    return 'done';
  } catch (e) {
    const { reason } = (e as { details?: { reason?: string } }).details ?? {};
    return reason ?? String(e);
  }
};

/** A person with a browser at the listener. */
class Person {
  clock = 0;
  signing: Partial<Signing> = {};
  counts = new Map<Device, number>();
  here: Here;
  constructor(readonly fyo: Fyo, who = OWNER) {
    this.here = {
      fyo,
      company: { id: 'main', name: 'Công ty Hoa Sen' },
      origin: ORIGIN,
      rpId: RP_ID,
      who,
      now: () => new Date(Date.now() + this.clock),
    };
  }
  start = (start: Start) => startCeremony(this.here, start);
  type = (step: Step, typed = is(step, 'type').code) =>
    typedBack(this.here, step.ceremony, typed);
  make = (step: Step, device: Device) =>
    created(
      this.here,
      step.ceremony,
      device.create({
        challenge: Buffer.from(
          is(step, 'create').options.challenge,
          'base64url'
        ),
        ...this.signing,
      })
    );
  sign = (step: Step, device: Device) =>
    signed(
      this.here,
      step.ceremony,
      device.sign({
        challenge: Buffer.from(is(step, 'sign').options.challenge, 'base64url'),
        signCount: this.counts.get(device) ?? 0,
        ...this.signing,
      })
    );
  /** The first passkey, and the code that was written down. */
  async first(device = new Device(), deviceName = 'Phone') {
    const shown = await this.start({ kind: 'first', deviceName });
    const { code } = is(shown, 'type');
    const { chain } = is(
      await this.sign(await this.make(await this.type(shown), device), device),
      'done'
    );
    return { device, code, chain };
  }
  async name(device: Device) {
    const { passkeys } = await readPasskeys(this.fyo);
    return passkeys.get(device.key.credentialId)?.name ?? '?';
  }
  /** Another one of the owner's, let in by `by`. */
  async another(by: Device, deviceName = 'Laptop') {
    const device = new Device();
    const waits = await this.make(
      await this.start({ kind: 'add', deviceName }),
      device
    );
    const ask = await letIn(this.here, waits.ceremony, await this.name(by));
    is(await this.sign(ask, by), 'done');
    return device;
  }
}
const all = (c: Company, table: string) => c.knex(table) as Promise<any[]>;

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

withCompany('360: wrong codes are slowed down', async (t, c) => {
  const owner = new Person(c.fyo);
  const { code } = await owner.first();
  const wrong = () => told(() => rightCode(owner.here, writeCode(newCode())));
  for (let i = 0; i < 20; i++)
    t.equal(
      await told(() => rightCode(owner.here, 'a slip of the pen')),
      'NOT_A_CODE'
    );
  t.deepEqual(
    [await wrong(), await wrong(), await wrong(), await wrong()],
    ['OTHER_CODE', 'OTHER_CODE', 'OTHER_CODE', 'TOO_MANY_TRIES']
  );
  t.equal(
    await told(() => rightCode(owner.here, code)),
    'TOO_MANY_TRIES',
    'the right one too: nothing is said about it'
  );
  owner.clock += 5_001;
  t.equal(await wrong(), 'OTHER_CODE');
  owner.clock += 5_001;
  t.equal(await wrong(), 'TOO_MANY_TRIES', 'twice as long');
  owner.clock += 5_000;
  for (let i = 0; i < 12; i++) {
    await wrong();
    owner.clock += 5 * 60_000;
  }
  t.ok(await rightCode(owner.here, code), 'never longer than five minutes');
  t.equal(await wrong(), 'OTHER_CODE');
  t.equal(await wrong(), 'OTHER_CODE', 'and counted anew');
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
  t.deepEqual([await next(8), await count()], ['done', 8]);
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

  for (const deviceName of ['', '  ', 'x'.repeat(61)])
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
