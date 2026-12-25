/**
 * Issue 360, part 3: the copy of the passkeys' chain beside the company file,
 * and what is put back from it. All names are made up (shared rule 9).
 */
import { usable } from '../passkeyChain';
import { keepPasskeys, passkeyRepair, putPasskeysBack } from '../passkeyCopy';
import { setPasskeysMemory } from '../passkeyMemory';
import { readPasskeys } from '../passkeys';
import { passkeyState } from '../passkeyState';
import { Device } from './passkeyDevice360';
import { all, Company, is, OWNER, Person, told } from './passkeyPerson360';
import { withCompany } from './rulesCompany359';

const ACT = { approverId: OWNER.approverId, reason: 'A row was damaged' };
const PASSKEYS = 'ApproverPasskey';
const ACTIONS = 'ApproverAction';

/** A copy in memory, and a company with a revoked phone and a laptop. */
async function company(c: Company) {
  const beside: { text: string | null; writes: number } = {
    text: null,
    writes: 0,
  };
  setPasskeysMemory({
    read: () => beside.text,
    write: (_id, text) => {
      beside.text = text;
      beside.writes++;
    },
  });
  const owner = new Person(c.fyo);
  const { device: phone, code } = await owner.first();
  const laptop = await owner.another(phone);
  is(
    await owner.sign(
      await owner.start({
        kind: 'revoke',
        by: await owner.name(laptop),
        revoked: await owner.name(phone),
      }),
      laptop
    ),
    'done'
  );
  const row = (deviceName: string) => c.knex(PASSKEYS).where({ deviceName });
  const revoke = () => c.knex(ACTIONS).where({ action: 'passkey_revoke' });
  const works = async (device: Device) =>
    !!usable(
      await readPasskeys(c.fyo),
      device.key.credentialId,
      new Date().toISOString()
    );
  const back = () => putPasskeysBack(c.fyo, ACT);
  return { beside, owner, phone, laptop, code, row, revoke, works, back };
}
const parsed = (text: string | null) =>
  JSON.parse(text!) as Record<'passkeys' | 'acts', Record<string, unknown>[]>;

withCompany('360: the copy is kept with each link', async (t, c) => {
  const { beside, code } = await company(c);
  t.equal(beside.writes, 3, 'one for each');
  const { passkeys, acts } = parsed(beside.text);
  t.deepEqual(
    [passkeys.map((p) => p.deviceName).sort(), acts.map((a) => a.action)],
    [['Laptop', 'Phone'], ['passkey_revoke']]
  );
  t.notOk(beside.text!.includes(code), 'no code');
  await keepPasskeys(c.fyo);
  t.equal(beside.writes, 3, 'nothing new, nothing written');
  beside.text = null;
  await keepPasskeys(c.fyo);
  t.equal(parsed(beside.text).passkeys.length, 2, 'made again when opened');
  t.equal(await told(() => putPasskeysBack(c.fyo, ACT)), 'NOTHING_TO_PUT_BACK');

  // What is damaged in the file doesn't get into the copy.
  const before = beside.text;
  await c
    .knex(PASSKEYS)
    .where({ deviceName: 'Laptop' })
    .update({ addProof: '{' });
  await keepPasskeys(c.fyo);
  t.deepEqual(parsed(beside.text), parsed(before));
  setPasskeysMemory({
    read: () => null,
    write: () => {
      throw new Error('disk full (synthetic)');
    },
  });
  t.equal(await keepPasskeys(c.fyo), false, 'a full disk stops no ceremony');
  setPasskeysMemory(null);
});

withCompany('360: a damaged row goes back as it was', async (t, c) => {
  const { row, revoke, works, back, laptop, phone } = await company(c);
  const [first] = await row('Phone').clone();
  const [act] = await revoke().clone();
  const unlike = ({ created, createdBy, modified, modifiedBy, ...r }: any) => r;
  const when = (row: any) => new Date(row.created).toISOString();

  await row('Phone').clone().update({ addProof: '{', deviceName: 'Phone' });
  t.notOk(await works(laptop));
  const { names } = await back();
  t.deepEqual(names, [first.name]);
  t.deepEqual(unlike((await row('Phone').clone())[0]), unlike(first));
  t.ok(await works(laptop));
  t.notOk(await works(phone), 'the revoked one stays revoked');
  const [record] = (await all(c, ACTIONS)).filter(
    (a) => a.action === 'passkeys_put_back'
  );
  const detail = JSON.parse(record.detail);
  t.deepEqual(detail.rows, [first.name]);
  t.equal(
    detail.replaced[PASSKEYS][0].addProof,
    '{',
    'what stood there is in the record'
  );

  // The row gone, and the column with it: the revoke says it.
  await row('Phone').clone().delete();
  await back();
  t.ok((await row('Phone').clone())[0].revokedAt, 'revoked again in the row');

  for (const damage of [
    { passkeyAssertion: '{}' },
    { passkeyStatement: '{' },
    { passkeyStatement: null },
  ]) {
    await revoke().clone().update(damage);
    t.notOk(await works(laptop), JSON.stringify(damage));
    t.deepEqual((await back()).names, [act.name]);
    t.ok(await works(laptop));
    const [now] = await revoke().clone();
    t.deepEqual(unlike(now), unlike(act));
    t.equal(when(now), when(act), 'and when it was done');
  }
  t.equal(await told(back), 'NOTHING_TO_PUT_BACK');

  // Under another label it is still what was signed.
  await revoke().clone().update({ action: 'settings_change' });
  await row('Phone').clone().update({ revokedAt: null });
  t.notOk(await works(phone), 'the label takes no revoke back');
  setPasskeysMemory(null);
});

withCompany('360: the newest passkey, and its count', async (t, c) => {
  const { owner, laptop, row, back, works } = await company(c);
  owner.counts.set(laptop, 41);
  const tablet = await owner.another(laptop, 'Tablet');
  owner.counts.set(laptop, 42);
  is(
    await owner.sign(
      await owner.type(
        await owner.start({ kind: 'code', by: await owner.name(laptop) })
      ),
      laptop
    ),
    'done'
  );
  await row('Laptop').clone().delete();
  await back();
  t.equal(
    (await row('Laptop').clone())[0].signCount,
    42,
    'the highest that it signed, not the one from when it was added'
  );
  t.ok(await works(laptop));
  t.ok(await works(tablet));

  // Nothing follows the newest one; the action that recorded it names it.
  const last = await owner.another(laptop, 'Last').catch(() => null);
  t.equal(last, null, 'the count has to go on');
  owner.counts.set(laptop, 43);
  const third = await owner.another(laptop, 'Third');
  await row('Third').clone().delete();
  t.deepEqual((await readPasskeys(c.fyo)).broken, [], 'nothing else is hurt');
  t.notOk(await works(third));
  await back();
  t.ok(await works(third));
  setPasskeysMemory(null);
});

withCompany('360: an older file, with a copy that has more', async (t, c) => {
  const { beside, owner, laptop, back } = await company(c);
  const tables = [PASSKEYS, ACTIONS, 'SingleValue'];
  const older = await Promise.all(tables.map((x) => all(c, x)));
  owner.counts.set(laptop, 0);
  await owner.another(laptop, 'Tablet');
  const newer = beside.text;
  for (const [i, table] of tables.entries()) {
    await c.knex(table).delete();
    for (const r of older[i]) await c.knex(table).insert(r);
  }
  const { chain, onlyInCopy } = await passkeyRepair(c.fyo);
  t.deepEqual([chain, onlyInCopy.length], [null, 1], 'shown');
  t.equal(await told(back), 'NOTHING_TO_PUT_BACK', 'and not put back');
  await keepPasskeys(c.fyo);
  t.deepEqual(
    parsed(beside.text).passkeys.length,
    parsed(newer).passkeys.length,
    'and it stays in the copy'
  );

  for (const text of ['', '{', '[]', '{"passkeys":[1],"acts":[]}']) {
    beside.text = text;
    t.equal((await passkeyRepair(c.fyo)).copy, 'none', `copy: ${text}`);
  }
  setPasskeysMemory(null);
});

withCompany('360: no first passkey in an older file', async (t, c) => {
  const { beside } = await company(c);
  for (const table of [PASSKEYS, ACTIONS, 'PasskeyChallenge'])
    await c.knex(table).delete();
  await c
    .knex('SingleValue')
    .whereIn('fieldname', ['passkeyChainId', 'recoveryPublicKey'])
    .delete();
  const first = () => new Person(c.fyo).first();
  const kept = beside.text;
  for (const text of [kept, '{']) {
    beside.text = text;
    t.equal(await told(first), 'OLDER_FILE', 'the copy shows that some were');
  }
  t.deepEqual(await all(c, PASSKEYS), []);
  beside.text = null;
  await first();
  t.equal((await all(c, PASSKEYS)).length, 1, 'with no copy it is the first');
  setPasskeysMemory(null);
});

withCompany('360: the count and the revoke, each alone', async (t, c) => {
  const { beside, owner, laptop, row, back } = await company(c);
  owner.counts.set(laptop, 7);
  await owner.another(laptop, 'Tablet');
  const good = beside.text;
  const putBackWith = async (deviceName: string, edit: object) => {
    const copy = parsed(good);
    Object.assign(
      copy.passkeys.find((p) => p.deviceName === deviceName)!,
      edit
    );
    beside.text = JSON.stringify(copy);
    await row(deviceName).clone().delete();
    await back();
    return (await row(deviceName).clone())[0];
  };
  t.equal((await putBackWith('Laptop', { signCount: 0 })).signCount, 7);
  t.equal((await putBackWith('Laptop', { signCount: 9 })).signCount, 9);
  const phone = await putBackWith('Phone', { revokedAt: null });
  t.ok(phone.revokedAt, 'the signed revoke says it alone');

  // What the damaged row itself still says.
  const stood = async (deviceName: string, edit: object) => {
    beside.text = good;
    await row(deviceName)
      .clone()
      .update({ addProof: '{', ...edit });
    await back();
    return (await row(deviceName).clone())[0];
  };
  t.equal((await stood('Laptop', { signCount: 20 })).signCount, 20);
  const sooner = '2026-01-01T00:00:00.000Z';
  const again = await stood('Phone', { revokedAt: sooner, revokedBy: 'Mai' });
  t.deepEqual([again.revokedAt, again.revokedBy], [sooner, 'Mai']);
  t.equal((await stood('Tablet', { revokedAt: sooner })).revokedAt, sooner);
  setPasskeysMemory(null);
});

withCompany('360: at a fork nothing gets into the copy', async (t, c) => {
  const { beside, owner, laptop, row, back } = await company(c);
  const tables = [PASSKEYS, ACTIONS];
  const older = await Promise.all(tables.map((x) => all(c, x)));
  await owner.another(laptop, 'Tablet');
  const [tablet] = await row('Tablet').clone();
  for (const [i, table] of tables.entries()) {
    await c.knex(table).delete();
    for (const r of older[i]) await c.knex(table).insert(r);
  }
  const before = beside.text;
  await owner.another(laptop, 'Watch');
  await c.knex(PASSKEYS).insert(tablet);
  t.ok((await readPasskeys(c.fyo)).fork);
  // As the page tells the two ways apart, and who says which one stays.
  const { fork, damaged, passkeys, events } = await passkeyState(c.fyo);
  t.deepEqual(events, [], 'nothing was put back');
  t.deepEqual(
    fork?.branches
      .map((b) => b.steps.map((s) => [s.deviceName, s.action, !!s.at]))
      .sort(),
    [[['Tablet', null, true]], [['Watch', null, true]]]
  );
  t.equal(damaged?.reason, 'FORK');
  t.ok(fork!.settledBy.length > 0);
  t.ok(fork!.settledBy.every((n) => passkeys.some((p) => p.name === n)));
  beside.text = before;
  t.equal(await keepPasskeys(c.fyo), true);
  t.equal(beside.text, before, 'nobody knows yet which branch is the one');
  t.equal(await told(back), 'NOTHING_TO_PUT_BACK');
  setPasskeysMemory(null);
});

withCompany('360: a copy that somebody changed', async (t, c) => {
  const { beside, row, revoke, back, owner, laptop } = await company(c);
  const good = beside.text;
  await row('Phone').clone().update({ addProof: '{' });
  const before = [await all(c, PASSKEYS), await all(c, ACTIONS)];
  const change = (edit: (copy: ReturnType<typeof parsed>) => void) => {
    const copy = parsed(good);
    edit(copy);
    beside.text = JSON.stringify(copy);
  };
  change((copy) => (copy.passkeys[0].publicKey = new Device().key.publicKey));
  t.equal(await told(back), 'NOTHING_TO_PUT_BACK', 'another key');
  change((copy) => (copy.passkeys[0].approverCredential = 'APC-0001'));
  t.equal(await told(back), 'NOTHING_TO_PUT_BACK', 'another person');
  t.deepEqual([await all(c, PASSKEYS), await all(c, ACTIONS)], before);

  // The newest link, a revoke, is gone whole: nothing in the file names it.
  // The phone must not come back without it.
  beside.text = good;
  const [gone] = await revoke().clone();
  await revoke().clone().delete();
  t.equal(await told(back), 'NOTHING_TO_PUT_BACK', 'a revoke that is lost');
  change((copy) => (copy.acts[0].action = 'rules_save'));
  t.equal(await told(back), 'NOTHING_TO_PUT_BACK', 'whatever its label says');
  // A copy that knows of no revoke, but its row does.
  change((copy) => (copy.acts = []));
  t.ok(parsed(beside.text).passkeys.some((p) => p.revokedAt));
  await back();
  t.ok((await row('Phone').clone())[0].revokedAt, 'the row says it');
  await c.knex(ACTIONS).where({ action: 'passkeys_put_back' }).delete();
  await c.knex(ACTIONS).insert(gone);

  // What nothing signs is taken from what was signed, where it says it.
  const laptopName = await owner.name(laptop);
  is(
    await owner.sign(
      await owner.type(await owner.start({ kind: 'code', by: laptopName })),
      laptop
    ),
    'done'
  );
  const kept = parsed(beside.text);
  kept.acts.find((a) => a.name === gone.name)!.action = 'rules_save';
  beside.text = JSON.stringify(kept);
  await revoke().clone().delete();
  await back();
  t.equal((await revoke().clone()).length, 1, 'the action is what it signed');

  // Its number went to another act, which stays as it is.
  await revoke().clone().update({
    action: 'rules_save',
    passkeyStatement: null,
    passkeyAssertion: null,
  });
  t.equal(await told(back), 'NOTHING_TO_PUT_BACK', 'the number is taken');
  setPasskeysMemory(null);
});
