/**
 * Issue 360, part 2: what can change in the tables of the passkeys, the
 * settings only the owner's own act writes, and the version the file needs.
 * All names and figures are made up (shared rule 9).
 */
import { MIN_APP_VERSION, RUNNING } from 'backend/database/neededVersion';
import { readdirSync, readFileSync } from 'fs';
import { PASSKEY_SETTINGS } from 'models/passkeySettings';
import path from 'path';
import { inOneRequest, keptInRequest } from 'models/requestReads';
import test from 'tape';
import { Version } from 'utils/version';
import { needVersion, PASSKEYS_NEED } from '../needVersion';
import { refusal, withCompany } from './rulesCompany359';

const AT = '2026-12-24T09:00:00.000Z';
const ROWS: Record<string, Record<string, string | number | boolean>> = {
  ApproverPasskey: {
    name: 'PK-0001',
    credentialId: 'Y3JlZA',
    approverCredential: 'owner',
    chain: 'chain-1',
    rpId: 'approve.example.test',
    publicKey: 'a2V5',
    algorithm: -7,
    backupEligible: false,
    backupState: false,
    signCount: 0,
    deviceName: 'Phone (synthetic)',
    addedAt: AT,
    addedBy: 'Owner (synthetic)',
    addedWith: 'first',
    actionId: 'APA-0001',
    addProof: '{}',
  },
  ApproverChange: {
    name: 'ACH-0001',
    route: '/rules',
    member: 'rules',
    old: 'null',
    new: '[]',
    reason: 'synthetic',
    proposedBy: 'Owner (synthetic)',
    proposedAt: AT,
    status: 'pending',
  },
  PasskeyChallenge: {
    name: 'PKC-0001',
    challenge: 'Y2hhbGxlbmdl',
    statementHash: 'aa',
    subject: 'AA-0001',
    approverCredential: 'owner',
    expiresAt: AT,
  },
};
const MAY: Record<string, Record<string, string | number | boolean>> = {
  ApproverPasskey: { backupState: true },
  ApproverChange: {},
  PasskeyChallenge: {},
};
/** Once, from empty to a value. */
const ONCE: Record<string, [string, Record<string, string>]> = {
  ApproverPasskey: [
    'revokedAt',
    { revokedAt: AT, revokedBy: 'Owner (synthetic)' },
  ],
  ApproverChange: [
    'decidedAt',
    {
      decidedAt: AT,
      status: 'done',
      passkey: 'PK-0001',
      passkeyStatement: '{}',
      passkeyAssertion: '{}',
    },
  ],
  PasskeyChallenge: ['usedAt', { usedAt: AT }],
};

withCompany('360: what can change in the passkey tables', async (t, c) => {
  for (const [table, row] of Object.entries(ROWS)) {
    const { name } = row as { name: string };
    for (const [f, v] of Object.entries(ONCE[table][1]))
      if (f !== 'status')
        t.match(
          String(
            await refusal(() =>
              c.fyo.doc.getNewDoc(table, { ...row, [f]: v }, false).sync()
            )
          ),
          new RegExp(`Refused to insert a ${table} \\(${f}\\)`),
          `${table}.${f}: not in a new row`
        );
    await c.fyo.doc.getNewDoc(table, row, false).sync();
    const read = () => c.knex(table).where({ name }).first();

    // Every column of the table, so that one added later is asked about too.
    const columns = c.fyo.schemaMap[table]!.fields.map(
      (f) => f.fieldname
    ).filter((f) => f !== 'name' && !(f in MAY[table]));
    const before = await read();
    for (const f of columns) {
      if (['created', 'createdBy', 'modified', 'modifiedBy'].includes(f))
        continue;
      t.match(
        String(
          await refusal(() =>
            c.fyo.db.update(table, { name, ...MAY[table], [f]: 'other' })
          )
        ),
        new RegExp(`Refused to update a ${table} \\(${f}\\)`),
        `${table}.${f}`
      );
    }
    t.match(
      String(await refusal(() => c.fyo.db.rename(table, name, 'OTHER'))),
      /Refused to rename/
    );
    t.deepEqual(await read(), before, `${table}: nothing was written`);

    await c.fyo.db.update(table, { name, ...MAY[table] });
    const now = await read();
    for (const [f, v] of Object.entries(MAY[table]))
      t.equal(String(now[f]), String(v === true ? 1 : v), `${table}.${f}`);

    const [field, values] = ONCE[table];
    t.equal(await c.fyo.db.updateOneWay(table, 'OTHER', field, values), false);
    for (const wrong of [
      { ...values, name: 'OTHER' },
      { ...values, created: AT },
      { ...values, [field]: '' },
    ])
      t.match(
        String(
          await refusal(() => c.fyo.db.updateOneWay(table, name, field, wrong))
        ),
        /isn't set this way/
      );
    t.match(
      String(
        await refusal(() =>
          c.fyo.db.updateOneWay(table, name, 'createdBy', { createdBy: 'x' })
        )
      ),
      /isn't set this way/
    );
    t.deepEqual(await read(), now, `${table}: nothing was written`);
    // Issue 378 keeps a read in one request until one of its tables is written.
    let others = 0;
    await inOneRequest(c.fyo, async () => {
      // `async`: a query by itself would run again each time it is awaited.
      const row = async () => (await read()) as Record<string, unknown>;
      const kept = async () =>
        (await keptInRequest(c.fyo, table, row, [table]))[field];
      const other = () =>
        keptInRequest(c.fyo, 'x', () => Promise.resolve(++others), ['Party']);
      t.equal(await kept(), now[field], `${table}: kept`);
      await other();
      t.equal(await c.fyo.db.updateOneWay(table, name, field, values), true);
      t.equal(await kept(), values[field], `${table}: read again once written`);
      await other();
    });
    t.equal(others, 1, 'and it ends no read of another table');
    const set = await read();
    for (const [f, v] of Object.entries(values)) t.equal(set[f], v, f);
    const later = { ...values, [field]: '2027-01-01T00:00:00.000Z' };
    t.equal(await c.fyo.db.updateOneWay(table, name, field, later), false);
    for (const f of Object.keys(values))
      for (const v of [null, '', 'pending'])
        t.match(
          String(await refusal(() => c.fyo.db.update(table, { name, [f]: v }))),
          /Refused to update/,
          `${table}.${f} isn't set back to ${String(v)}`
        );
    t.deepEqual(await read(), set, `${table}: it stands`);

    const gone = String(await refusal(() => c.fyo.db.delete(table, name)));
    if (table === 'PasskeyChallenge') t.notOk(await read(), 'cleared away');
    else {
      t.match(gone, /Refused to delete/);
      t.match(
        String(await refusal(() => c.fyo.db.deleteAll(table, { name }))),
        /Refused to deleteAll/
      );
      t.ok(await read(), `${table}: still there`);
    }
  }
});

withCompany('360: how often a passkey signed only goes up', async (t, c) => {
  const row = ROWS.ApproverPasskey;
  const name = String(row.name);
  await c.fyo.doc.getNewDoc('ApproverPasskey', row, false).sync();
  const to = (signCount: number) =>
    c.fyo.db.updateOneWay('ApproverPasskey', name, 'signCount', { signCount });
  const is = async () =>
    (await c.knex('ApproverPasskey').where({ name }).first()).signCount;
  t.deepEqual([await to(7), await is()], [true, 7]);
  for (const count of [7, 6]) t.equal(await to(count), false, `${count}`);
  t.match(String(await refusal(() => to(0))), /isn't set this way/);
  t.match(
    String(
      await refusal(() =>
        c.fyo.db.update('ApproverPasskey', { name, signCount: 1 })
      )
    ),
    /Refused to update/
  );
  t.deepEqual([await is(), await to(8), await is()], [7, true, 8]);
});

withCompany('360: a table that names no such field', async (t, c) => {
  t.match(
    String(
      await refusal(() =>
        c.fyo.db.updateOneWay('Party', 'x', 'email', {
          email: 'a@example.test',
        })
      )
    ),
    /isn't set this way/
  );
});

withCompany('360: the settings of the passkeys', async (t, c) => {
  const settings = c.fyo.singles.AccountingSettings!;
  for (const f of PASSKEY_SETTINGS) {
    await settings.set(f, 'other.example.test');
    t.match(
      String(await refusal(() => settings.sync())),
      /Only the owner changes how approvals are signed/,
      f
    );
    await settings.load();
  }
  // The owner's act writes past the model; then nothing else takes it away.
  await c.fyo.db.update('AccountingSettings', {
    approvalRpId: 'approve.example.test',
  });
  await settings.load();
  await settings.setAndSync('fullname', 'Owner (synthetic)');
  await settings.set('approvalRpId', null);
  t.match(
    String(await refusal(() => settings.sync())),
    /Only the owner changes how approvals are signed/,
    'nor emptied'
  );
  await settings.load();
  t.equal(settings.approvalRpId, 'approve.example.test', 'kept');
});

withCompany('360: the oldest Pacioli that may open it', async (t, c) => {
  const needs = async () =>
    (
      await c
        .knex('SingleValue')
        .where({ parent: 'SystemSettings', fieldname: MIN_APP_VERSION })
    )[0]?.value ?? null;
  const expected = Version.gt(PASSKEYS_NEED, RUNNING) ? RUNNING : PASSKEYS_NEED;
  await needVersion(c.fyo, PASSKEYS_NEED);
  t.equal(await needs(), expected);
  await needVersion(c.fyo, '0.0.1');
  t.equal(await needs(), expected, 'never lowered');
});

test('360: the version that the passkeys need is the one that brings them', (t) => {
  /** What is wrong with this number, by the releases in the changelog. */
  const wrong = (changelog: string, need: string) => {
    const releases = changelog
      .split(/^## v/m)
      .slice(1)
      .map((text) => ({ version: text.split(' ')[0], text }));
    // An entry's own "Refs": v0.4.56 names issue 360 as not in there yet.
    const brings = releases.filter((r) => /Refs [^)\n]*#360\b/.test(r.text));
    const first = brings[brings.length - 1]?.version;
    if (first) return first === need ? null : `v${first} brings them`;
    const without = releases.find((r) => !Version.gt(need, r.version));
    return without ? `v${without.version} is out without them` : null;
  };
  const changelog = readFileSync(
    path.join(__dirname, '../../CHANGELOG.md'),
    'utf8'
  );
  t.equal(
    wrong(changelog, PASSKEYS_NEED),
    null,
    `PASSKEYS_NEED (${PASSKEYS_NEED}) has to be the first release with the passkeys (issue 360)`
  );

  const without = (v: string) => `## v${v} (preview)\n\nNot here yet (#360).\n`;
  const bringing = (v: string) => `## v${v} (preview)\n\n- New (Refs #360).\n`;
  const old = without('1.0.1');
  for (const [releases, says] of [
    [old, null],
    [bringing('1.0.2') + old, null],
    [bringing('1.0.3') + bringing('1.0.2') + old, null],
    [without('1.0.2') + old, 'v1.0.2 is out without them'],
    [without('1.0.3') + old, 'v1.0.3 is out without them'],
    [bringing('1.0.3') + old, 'v1.0.3 brings them'],
    [bringing('1.0.3') + without('1.0.2') + old, 'v1.0.3 brings them'],
    [bringing('1.0.1'), 'v1.0.1 brings them'],
  ] as const)
    t.equal(wrong(releases, '1.0.2'), says, says ?? 'right');
  t.end();
});

withCompany('360: what an approver did is written once', async (t, c) => {
  const table = 'ApproverAction';
  // The test company's setup recorded some.
  const before = await c.knex(table);
  t.ok(before.length);
  const { name } = before[0];
  const { db, doc } = c.fyo;
  const ways: Record<string, () => Promise<unknown>> = {
    update: () => db.update(table, { name, reason: 'other' }),
    rename: () => db.rename(table, name, 'APA-9999'),
    delete: () => db.delete(table, name),
    deleteAll: () => db.deleteAll(table, { name }),
  };
  for (const [op, way] of Object.entries(ways))
    t.match(
      String(await refusal(way)),
      new RegExp(`Refused to ${op} an ApproverAction`)
    );
  const loaded = await doc.getDoc(table, name);
  t.match(
    String(await refusal(() => loaded.setAndSync('reason', 'other'))),
    /Refused to update/
  );
  await refusal(() => loaded.delete());
  t.deepEqual(await c.knex(table), before, 'nothing was written');
});

test('360: only the repair has its permit', (t) => {
  const root = path.resolve(__dirname, '../..');
  const found: string[] = [];
  const look = (dir: string) => {
    for (const e of readdirSync(path.join(root, dir), {
      withFileTypes: true,
    })) {
      const at = `${dir}/${e.name}`;
      if (e.isDirectory()) {
        if (!['tests', 'node_modules'].includes(e.name)) look(at);
      } else if (
        /\.(ts|vue|js|mjs)$/.test(e.name) &&
        readFileSync(path.join(root, at), 'utf8').includes('PASSKEY_REPAIR')
      )
        found.push(at);
    }
  };
  for (const dir of [
    'agent-tools',
    'backend',
    'fyo',
    'models',
    'server',
    'ui/src',
  ])
    look(dir);
  t.deepEqual(found.sort(), [
    'agent-tools/passkeyCopy.ts',
    'models/baseModels/ApproverAction/ApproverAction.ts',
    'models/baseModels/ApproverPasskey/ApproverPasskey.ts',
  ]);
  t.end();
});
