/**
 * Issue 361: four of the owner's acts name their audit record after the
 * customer or supplier. The record of the books has such a name only under an
 * id, and what is kept of a check too. Synthetic companies only (rule 9).
 */
import DatabaseCore from 'backend/database/core';
import { LEDGER_LINK } from 'backend/database/ledgerRecord';
import { ROW_KEY } from 'backend/database/rowKeys';
import BetterSQLite3 from 'better-sqlite3';
import { ModelNameEnum } from 'models/types';
import fs from 'fs';
import os from 'os';
import path from 'path';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { leaveOut } from 'tests/harness/ledgerRecords';
import { booksCheckPage, runBooksCheck } from '../booksCheck';
import { setFctTermsByOwner } from '../fctTermsOwner';
import { turnLedgerRecordOn } from '../ledgerRecordActs';
import { correctPartyGstRegistrationNumber } from '../partyGstCorrection';
import { setPayee1099ByOwner } from '../payee1099Owner';
import { setRelatedPartyByOwner } from '../relatedPartyOwner';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-acts-'));
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: 'synthetic',
};
const PARTY = 'Marked Person';

const SG = {
  ...{ country: 'Singapore', currency: 'SGD' },
  chartOfAccounts: 'Singapore - Chart of Accounts',
};
const VN = {
  ...{ country: 'Vietnam', currency: 'VND' },
  chartOfAccounts: 'Vietnam - Hệ thống tài khoản TT133',
};
const US = { country: 'United States', currency: 'USD' };
type TestFyo = ReturnType<typeof getTestFyo>;
const ACTS: [
  string,
  object,
  Record<string, unknown>,
  (fyo: TestFyo) => Promise<{ auditRecord: string | null }>
][] = [
  [
    'a customer’s GST number',
    SG,
    { role: 'Customer', taxId: 'M91234567X' },
    (fyo) =>
      correctPartyGstRegistrationNumber(
        fyo,
        { party: PARTY, from: 'M91234567X', to: 'M98765432K' },
        owner
      ),
  ],
  [
    'a related party',
    VN,
    { role: 'Both' },
    (fyo) =>
      setRelatedPartyByOwner(fyo, { party: PARTY, relationship: 'a' }, owner),
  ],
  [
    'a foreign contractor',
    VN,
    { role: 'Supplier' },
    (fyo) =>
      setFctTermsByOwner(
        fyo,
        { party: PARTY, foreignContractor: true } as never,
        owner
      ),
  ],
  [
    'a payee of a 1099',
    US,
    { role: 'Supplier' },
    (fyo) =>
      setPayee1099ByOwner(
        fyo,
        {
          ...{ party: PARTY, is1099Payee: true, form: 'NEC' },
          ...{ box: '1a', tin: '000-00-0000' },
        } as never,
        owner
      ),
  ],
];

for (const [n, [what, where, party, act]] of ACTS.entries())
  test(`361: ${what}: the audit record's name is a customer's`, async (t) => {
    const file = path.join(dir, `${n}.books.db`);
    const fyo = getTestFyo();
    // Another program changes these books on purpose, further down.
    const cores: DatabaseCore[] = [];
    const { connect } = DatabaseCore.prototype;
    DatabaseCore.prototype.connect = async function (this: DatabaseCore) {
      cores.push(this);
      await connect.call(this);
    };
    await setupInstance(
      file,
      {
        ...getTestSetupWizardOptions(),
        ...where,
        companyName: 'Synthetic Acts Co',
      },
      fyo
    ).finally(() => (DatabaseCore.prototype.connect = connect));
    cores.forEach(leaveOut);
    await turnLedgerRecordOn(fyo, undefined, owner);
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, { name: PARTY, ...party })
      .sync();
    const { auditRecord } = await act(fyo);
    t.ok(auditRecord?.endsWith(`#${PARTY}`), 'the act names it so');

    const outside = <T>(run: (db: BetterSQLite3.Database) => T): T => {
      const db = new BetterSQLite3(file);
      try {
        return run(db);
      } finally {
        db.close();
      }
    };
    const links = () =>
      outside((db) =>
        JSON.stringify(db.prepare(`select * from ${LEDGER_LINK}`).all())
      );
    t.ok(links().includes('AuditRecord'), 'it is in the record');
    t.notOk(links().includes(PARTY), 'no link has the name');
    t.notOk(/M91234567X|M98765432K|000-00-0000/.test(links()), 'nor a number');
    const id = outside((db) =>
      db
        .prepare(
          `select id from ${ROW_KEY} where tbl = 'AuditRecord' and "row" = ?`
        )
        .pluck()
        .get(auditRecord)
    ) as string;
    t.ok(id.startsWith('#') && links().includes(id), 'its id');

    // Another program changes it: what is kept has the id too.
    outside((db) =>
      db
        .prepare(`update AuditRecord set note = 'other' where name = ?`)
        .run(auditRecord)
    );
    await runBooksCheck(fyo);
    const [found, ...more] = (await booksCheckPage(fyo)).documents;
    t.deepEqual([found?.schemaName, more], ['AuditRecord', []]);
    const kept = outside((db) =>
      JSON.stringify([
        db
          .prepare(
            `select value from SingleValue where parent = 'SystemSettings'`
          )
          .all(),
        db.prepare(`select detail, reason from ApproverAction`).all(),
        db.prepare(`select * from ${LEDGER_LINK}`).all(),
      ]).replace(/\\"party\\":\\"[^"]*"/g, '')
    );
    t.notOk(kept.includes(PARTY), 'nothing kept of the check has the name');
    await fyo.purgeCache();
    await fyo.db.close();
  });

test('361: only the owner’s route has what a row held', (t) => {
  const uses: string[] = [];
  const look = (at: string) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true })) {
      const f = path.join(at, e.name);
      if (e.isDirectory()) {
        if (!/^(node_modules|tests|dist.*)$/.test(e.name)) look(f);
      } else if (
        f.endsWith('.ts') &&
        /\bledgerValues\(|\bbooksCheckForOwner\b/.test(
          fs.readFileSync(f, 'utf8')
        )
      )
        uses.push(f);
    }
  };
  ['agent-tools', 'server', 'backend', 'fyo', 'models'].forEach(look);
  t.deepEqual(uses.sort(), [
    'agent-tools/booksCheck.ts',
    'agent-tools/ledgerRecordActs.ts',
    'backend/database/bespoke.ts',
    'fyo/core/dbHandler.ts',
    'server/routes/booksCheck.ts',
  ]);
  t.end();
});

test.onFinish(() => fs.rmSync(dir, { recursive: true, force: true }));
