/**
 * Issue 360, part 2: what can change in the tables of the passkeys, the
 * settings only the owner's own act writes, and the version the file needs.
 * All names and figures are made up (shared rule 9).
 */
import { MIN_APP_VERSION, RUNNING } from 'backend/database/neededVersion';
import { readFileSync } from 'fs';
import { PASSKEY_SETTINGS } from 'models/passkeySettings';
import path from 'path';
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
  ApproverPasskey: {
    signCount: 4,
    backupState: true,
    revokedAt: AT,
    revokedBy: 'Owner (synthetic)',
  },
  ApproverChange: {
    status: 'done',
    decidedAt: AT,
    passkey: 'PK-0001',
    passkeyStatement: '{}',
    passkeyAssertion: '{}',
  },
  PasskeyChallenge: { usedAt: AT },
};

withCompany('360: what can change in the passkey tables', async (t, c) => {
  for (const [table, row] of Object.entries(ROWS)) {
    await c.fyo.doc.getNewDoc(table, row, false).sync();
    const { name } = row as { name: string };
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
  const released = readFileSync(
    path.join(__dirname, '../../CHANGELOG.md'),
    'utf8'
  )
    .split(/^## v/m)
    .slice(1)
    .find((s) => s.startsWith(`${PASSKEYS_NEED} `));
  t.ok(
    !released || /#360\b/.test(released),
    `v${PASSKEYS_NEED} is released without the passkeys (issue 360): set PASSKEYS_NEED to the release that ships them`
  );
  t.end();
});
