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
  passkeyTraces,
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
  await refusedAs('NOT_USABLE', () => put.passkey());
  f.recovered('wrong code', newCode(), 1);
  await refusedAs('NOT_A_LINK', () => put.passkey());
  f.code(new Device(), code, 1);
  await refusedAs('NOT_USABLE', () => put.act());
  f.acts.pop();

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
    t.equal(await told(() => put.act()), 'CONFLICT NOT_USABLE');
    f.acts.length = kept;
    // A lost phone whose signed revoke is gone doesn't choose the branch.
    const row = c.knex('ApproverPasskey').where({ deviceName: 'phone' });
    await row.clone().update({ revokedAt: '2020-01-01T00:00:00.000Z' });
    f.settle(phone, mine!, 2);
    t.equal(await told(() => put.act()), 'CONFLICT NOT_USABLE');
    f.acts.length = kept;
    await row.clone().update({ revokedAt: null });
    // Nor while a revoke is damaged: nobody knows whose it was.
    await c.knex('ApproverAction').insert({
      ...(await c.knex('ApproverAction').first()),
      name: 'APA-9001',
      action: 'passkey_revoke',
    });
    f.settle(phone, mine!, 2);
    t.equal(await told(() => put.act()), 'CONFLICT NOT_A_LINK');
    f.acts.length = kept;
    await c.knex('ApproverAction').where({ name: 'APA-9001' }).delete();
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

withCompany('360: what is damaged in the file takes away', async (t, c) => {
  const f = new PasskeyFile();
  const put = store(c, f);
  const code = newCode();
  const phone = f.first('phone', code);
  await put.passkey();
  const laptop = f.added('laptop', phone, 1);
  await put.passkey();
  const code2 = f.code(laptop, code, 2);
  await put.act();
  const set = (action: string, values: object) =>
    c.knex('ApproverAction').where({ action }).update(values);

  // A newer code, damaged, and the settings set back to the one before.
  const before = f.kept;
  f.code(laptop, code2, 3);
  await put.act();
  const newest = (await c.knex('ApproverAction').max('name as n'))[0].n;
  const row = await c.knex('ApproverAction').where({ name: newest }).first();
  const damage = (values: object) =>
    c.knex('ApproverAction').where({ name: newest }).update(values);
  await damage({ passkeyAssertion: '{}' });
  await c
    .knex('SingleValue')
    .where({ fieldname: 'recoveryPublicKey' })
    .update({ value: before.recoveryPublicKey });
  t.deepEqual([(await readPasskeys(c.fyo)).codeTaken], [true]);
  f.acts.pop();
  f.kept = before;
  f.recovered('with the ended code', code2, 4);
  t.equal(await told(() => put.passkey()), 'CONFLICT CODE_TAKEN');
  f.rows.pop();
  await damage({ passkeyAssertion: row.passkeyAssertion });
  await c.knex('ApproverAction').where({ name: newest }).delete();

  f.revoke('phone', laptop, 5);
  await put.act();
  await c.knex('ApproverPasskey').update({ revokedAt: null });
  const now = new Date().toISOString();
  t.ok(usable(await readPasskeys(c.fyo), laptop.key.credentialId, now));
  for (const values of [
    { passkeyAssertion: '{}' },
    { passkeyStatement: '{', action: 'rules_save' },
    { passkeyStatement: null, action: 'passkey_revoke' },
  ]) {
    const whole = await c
      .knex('ApproverAction')
      .where({ action: 'passkey_revoke' })
      .first();
    await set('passkey_revoke', values);
    const chain = await readPasskeys(c.fyo);
    t.ok(chain.broken.includes('REVOKE_DAMAGED'), JSON.stringify(values));
    f.recovered('new', code2, 6);
    t.match(await told(() => put.passkey()), /^CONFLICT (REVOKE|LINK)/);
    f.rows.pop();
    await c.knex('ApproverAction').where({ name: whole.name }).update({
      action: whole.action,
      passkeyStatement: whole.passkeyStatement,
      passkeyAssertion: whole.passkeyAssertion,
    });
  }
});

withCompany(
  '360: a revoke in the row alone is signed for later',
  async (t, c) => {
    const f = new PasskeyFile();
    const put = store(c, f);
    const phone = f.first('phone', newCode());
    await put.passkey();
    const laptop = f.added('laptop', phone, 1);
    await put.passkey();
    const row = c.knex('ApproverPasskey').where({ deviceName: 'phone' });
    await row.clone().update({ revokedAt: '2020-01-01T00:00:00.000Z' });
    f.added('by it', phone, 2);
    t.equal(await told(() => put.passkey()), 'CONFLICT NOT_USABLE');
    f.rows.pop();
    const { name } = await row.clone().first();
    t.deepEqual((await readPasskeys(c.fyo)).halfRevoked, [name]);
    f.revoke('phone', laptop, 2);
    t.deepEqual((await put.act()).halfRevoked, []);
    f.revoke('phone', laptop, 3);
    t.equal(await told(() => put.act()), 'CONFLICT REVOKED');
    f.acts.pop();
    f.follows = (await readPasskeys(c.fyo)).head;
    f.added('unknown', laptop, 3);
    f.revoke('unknown', laptop, 4);
    t.equal(await told(() => put.act()), 'CONFLICT REVOKED', 'nobody knows it');
  }
);

withCompany(
  '360: what a passkey signed keeps a first one out',
  async (t, c) => {
    const first = async (why?: object[]) => {
      const f = new PasskeyFile();
      f.first('phone', newCode());
      try {
        await store(c, f).passkey();
        return 'saved';
      } catch (e) {
        const { reason, traces } = (e as { details?: Record<string, unknown> })
          .details!;
        t.deepEqual(traces, why, 'it is named');
        return reason;
      }
    };
    const columns: [string, string, Record<string, string>][] = [
      ['AgentApproval', 'AA-0001', { status: 'approved' }],
      ['AgentApprovalBatch', 'AB-0001', { status: 'approved' }],
      ['ApprovalRuleSet', 'ARS-0001', {}],
      ['ApproverChange', 'ACH-0001', { status: 'done' }],
      [
        'ApproverAction',
        'APA-9001',
        { action: 'rules_save', approverKind: 'human' },
      ],
    ];
    for (const [schemaName, name, other] of columns)
      for (const field of ['passkey', 'passkeyStatement', 'passkeyAssertion']) {
        const row: Record<string, unknown> = { ...other, name, [field]: 'x' };
        // What the table asks for beside it; the file was written by hand.
        const info = (await c.knex.raw(
          `PRAGMA table_info("${schemaName}")`
        )) as {
          name: string;
          notnull: number;
          dflt_value: unknown;
        }[];
        for (const i of info)
          if (i.notnull && i.dflt_value === null && !(i.name in row))
            row[i.name] = 'x';
        await c.knex(schemaName).insert(row);
        t.equal(
          await first([{ schemaName, name }]),
          // Nobody knows what an unreadable action was: a revoke, perhaps.
          schemaName === 'ApproverAction' && field === 'passkeyStatement'
            ? 'REVOKE_DAMAGED'
            : 'NO_FIRST',
          `${schemaName}.${field}`
        );
        await c
          .knex(schemaName)
          .where({ name })
          .update({ [field]: '' });
        if (field === 'passkeyAssertion' && schemaName !== 'ApproverAction')
          t.deepEqual(await passkeyTraces(c.fyo), [], 'an empty one is none');
        await c.knex(schemaName).where({ name }).delete();
      }
    await c.knex('ApproverAction').insert({
      name: 'APA-9001',
      action: 'passkey_add',
      approverId: 'x',
      approverKind: 'human',
      reason: 'x',
      created: 'x',
      createdBy: 'x',
      modified: 'x',
      modifiedBy: 'x',
    });
    t.equal(
      await first([{ schemaName: 'ApproverAction', name: 'APA-9001' }]),
      'NO_FIRST',
      'the record of a passkey that is gone'
    );
    await c.knex('ApproverAction').where({ name: 'APA-9001' }).delete();
    t.equal(await first(), 'saved');
  }
);
