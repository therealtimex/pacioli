/**
 * Issue 360, part 3: passkeys written into a company file, and read back.
 * All names and figures are made up (shared rule 9).
 */
import { PASSKEY_TABLES } from 'models/passkeySettings';
import { PasskeyProof, StoredPasskey, usable } from '../passkeyChain';
import {
  addPasskey,
  answered,
  askDevice,
  NewPasskey,
  readPasskeys,
  recordPasskeyAct,
} from '../passkeys';
import { statementTimes } from '../passkeyStatements';
import { newCode } from '../recoveryCode';
import { Device } from './passkeyDevice360';
import { PasskeyFile } from './passkeyFile360';
import { Company, told, withCompany } from './rulesCompany359';

const ACT = { approverId: 'Owner (synthetic)', reason: 'synthetic' };

/** Puts the newest link of `f` into the company, as the ceremonies would. */
const store = (c: Company, f: PasskeyFile) => ({
  passkey(row: StoredPasskey = f.rows[f.rows.length - 1]) {
    const { name: _n, addProof, revokedAt: _r, ...passkey } = row;
    return addPasskey(
      c.fyo,
      ACT,
      {
        ...passkey,
        backupEligible: false,
        backupState: false,
        signCount: 0,
        deviceName: row.name,
      } as NewPasskey,
      JSON.parse(addProof) as PasskeyProof
    );
  },
  act() {
    const { statement, assertion } = f.acts[f.acts.length - 1];
    return recordPasskeyAct(
      c.fyo,
      ACT,
      JSON.parse(statement),
      JSON.parse(assertion)
    );
  },
});

withCompany('360: passkeys are written one link at a time', async (t, c) => {
  const f = new PasskeyFile();
  const put = store(c, f);
  const none = await readPasskeys(c.fyo);
  t.deepEqual([none.id, none.broken, none.changed], [null, [], []]);

  const code = newCode();
  const phone = f.first('phone', code);
  await put.passkey();
  const laptop = f.added('laptop', phone, 1);
  await put.passkey();
  f.code(laptop, code, 2);
  await put.act();
  f.revoke('phone', laptop, 3);
  const after = await put.act();
  t.deepEqual(after, await readPasskeys(c.fyo), 'answered as it is read');
  t.deepEqual([after.broken, after.changed, after.halfRevoked], [[], [], []]);
  t.deepEqual([after.id, after.head], [f.read().id, f.read().head]);
  t.equal(after.code?.publicKey, f.kept.recoveryPublicKey);
  const now = new Date().toISOString();
  t.ok(usable(after, laptop.key.credentialId, now));

  const rows = await c.knex('ApproverPasskey').orderBy('addedAt');
  const actions = await c
    .knex('ApproverAction')
    .whereIn('action', [
      'passkey_first',
      'passkey_add',
      'recovery_code_new',
      'passkey_revoke',
    ])
    .orderBy('name');
  t.equal(actions.length, 4, 'each is recorded');
  t.deepEqual(
    rows.map((r: { actionId: string }) => r.actionId),
    actions.slice(0, 2).map((a: { name: string }) => a.name)
  );
  t.equal(rows[0].revokedBy, ACT.approverId);
  const settings = c.fyo.singles.AccountingSettings!;
  t.equal(settings.passkeyChainId, 'chain-1');
  await settings.setAndSync('fullname', 'Owner (synthetic)');
  t.deepEqual((await readPasskeys(c.fyo)).broken, [], 'other settings save');
});

withCompany('360: what is no link is not written', async (t, c) => {
  const f = new PasskeyFile();
  const put = store(c, f);
  const all = async () =>
    JSON.stringify([
      ...(await Promise.all(PASSKEY_TABLES.map((table) => c.knex(table)))),
      await c.knex('ApproverAction'),
      await c.knex('SingleValue').orderBy(['parent', 'fieldname']),
    ]);
  const refusedAs = async (code: string, run: () => Promise<unknown>) => {
    const before = await all();
    t.equal(await told(run), `CONFLICT ${code}`);
    t.equal(await all(), before, 'nothing was written');
  };
  const code = newCode();
  const phone = f.first('phone', code);
  await put.passkey();
  await refusedAs('PASSKEYS_CHANGED', () => put.passkey());

  f.added('stranger', new Device(), 1);
  await refusedAs('NOT_A_LINK', () => put.passkey());
  f.recovered('wrong code', newCode(), 1);
  await refusedAs('NOT_A_LINK', () => put.passkey());
  f.code(new Device(), code, 1);
  await refusedAs('NOT_A_LINK', () => put.act());

  // Two ceremonies at once: the second one starts again.
  f.follows = f.read().head;
  f.added('one', phone, 1);
  await put.passkey();
  f.added('two', phone, 1);
  await refusedAs('PASSKEYS_CHANGED', () => put.passkey());

  // Changed behind Pacioli's back: nothing is added to that.
  f.rows.pop();
  f.follows = null;
  await c
    .knex('SingleValue')
    .where({ fieldname: 'recoveryPublicKey' })
    .update({ value: 'other' });
  f.added('three', phone, 2);
  await refusedAs('OTHER_SETTINGS', () => put.passkey());
});

withCompany('360: nothing starts anew beside a damaged chain', async (t, c) => {
  const again = () => {
    const other = new PasskeyFile();
    other.chain = 'chain-2';
    other.first('again', newCode());
    return told(() => store(c, other).passkey());
  };
  const f = new PasskeyFile();
  const phone = f.first('phone', newCode());
  await store(c, f).passkey();
  t.equal(await again(), 'CONFLICT PASSKEYS_CHANGED', 'nor beside a good one');
  f.added('laptop', phone, 1);
  await store(c, f).passkey();

  const first = () => c.knex('ApproverPasskey').where({ addedWith: 'first' });
  const { addProof, name } = (await first())[0];
  await first().update({ addProof: '{' });
  t.equal(await again(), 'CONFLICT LINK_MISSING', 'the first row damaged');
  const cleared = c
    .knex('SingleValue')
    .whereIn('fieldname', ['passkeyChainId', 'recoveryPublicKey']);
  await cleared.delete();
  t.equal(await again(), 'CONFLICT LINK_MISSING', 'and the settings emptied');
  await c.knex('ApproverPasskey').whereNot({ name }).delete();
  t.equal(await again(), 'CONFLICT NO_FIRST', 'one row that says nothing');
  await c.knex('ApproverPasskey').update({ addProof });
  t.equal(await again(), 'CONFLICT OTHER_SETTINGS', 'whole, without settings');
});

withCompany(
  '360: a fork in the file, and the passkey that settles it',
  async (t, c) => {
    const f = new PasskeyFile();
    const put = store(c, f);
    const code = newCode();
    const phone = f.first('phone', code);
    await put.passkey();
    const at = f.read().head;
    f.code(phone, code, 1);
    await put.act();
    const { head: mine } = f.read();
    // Written by hand, with the code that had ended.
    f.follows = at;
    const thief = f.recovered('thief', code, 0.5);
    f.follows = null;
    await c.knex('ApproverPasskey').insert({
      ...(await c.knex('ApproverPasskey').first()),
      ...f.row('thief'),
    });
    t.deepEqual((await readPasskeys(c.fyo)).broken, ['FORK', 'OTHER_SETTINGS']);
    const kept = f.acts.length;
    f.settle(thief, mine!, 2);
    t.equal(await told(() => put.act()), 'CONFLICT NOT_A_LINK');
    f.acts.length = kept;
    f.settle(phone, mine!, 2);
    const after = await put.act();
    t.deepEqual(
      [after.broken, after.fork, after.setAside],
      [[], null, ['thief']]
    );
  }
);

withCompany(
  '360: a challenge is answered once, for what it asked',
  async (t, c) => {
    const now = new Date();
    const statement = { v: 'x', ...statementTimes(now) };
    const asked = {
      statement,
      subject: 'APR-0001',
      approverCredential: 'owner',
    };
    const { id, random } = await askDevice(c.fyo, asked);
    const wrong = [
      { ...asked, statement: { ...statement, v: 'y' } },
      { ...asked, subject: 'APR-0002' },
      { ...asked, approverCredential: 'APC-0001' },
    ];
    for (const given of wrong)
      t.equal(
        await told(() => answered(c.fyo, id, given)),
        'CONFLICT OTHER_STATEMENT'
      );
    t.equal(
      await told(() => answered(c.fyo, 'PKC-other', asked)),
      'CONFLICT OTHER_STATEMENT'
    );
    const late = new Date(now.getTime() + 2 * 60_000 + 1);
    t.equal(
      await told(() => answered(c.fyo, id, asked, late)),
      'CONFLICT CHALLENGE_EXPIRED'
    );
    t.ok((await answered(c.fyo, id, asked)).equals(random));
    t.equal(
      await told(() => answered(c.fyo, id, asked)),
      'CONFLICT CHALLENGE_USED'
    );

    const old = {
      ...asked,
      statement: { expiresAt: '2026-01-01T00:00:00.000Z' },
    };
    const { id: gone } = await askDevice(c.fyo, old);
    await askDevice(c.fyo, asked);
    const left = (await c.knex('PasskeyChallenge')).map(
      (r: { name: string }) => r.name
    );
    t.deepEqual([left.length, left.includes(gone)], [2, false], 'old ones go');
  }
);
