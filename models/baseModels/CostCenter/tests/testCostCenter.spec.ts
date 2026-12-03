/**
 * Pacioli (#42 P1, lead core2-task r64/r65): the schema for cost centres
 * and projects.
 *
 * - CostCenter is a tree: a parent is a group; a centre can't be its own
 *   parent; its parent can't change once saved, a group's included (moved
 *   under its own child, it would loop); a group with centres under it
 *   stays a group.
 * - Project: a party (optional), a status (open, closed), disabled.
 * - `costCenter` and `project` are on every line that posts (invoice,
 *   journal, shipment, receipt, stock movement) and on order lines; on
 *   ledger rows, read-only; `defaultCostCenter` on accounts and items.
 * - A journal line's cost centre and project are stored and (P2) reach
 *   its expense row; the cash row stays unassigned.
 * - Old files: copies of the fixture files made at earlier masters open
 *   with the new schema, their ledger rows intact and unassigned, and a
 *   cost centre can be added to them.
 *
 * A synthetic Vietnam (TT133, VND) company; all names and figures are
 * made up (shared rule 9).
 */
import Database from 'better-sqlite3';
import { DatabaseManager } from 'backend/database/manager';
import fs from 'fs';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { ModelNameEnum } from 'models/types';
import os from 'os';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import { initializeInstance } from 'setup/initialization';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();

async function refusal(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (e) {
    return (e as Error).message;
  }
  return 'saved';
}
const centre = (name: string, extra: Record<string, unknown> = {}) =>
  fyo.doc.getNewDoc(ModelNameEnum.CostCenter, { name, ...extra }).sync();

test('setup: a VN company', async () => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Công ty TNHH Trung Tâm Chi Phí',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
});

test('cost centres are a tree: a parent is a group, fixed once saved; a group with children stays one', async (t) => {
  await centre('Toàn Công Ty', { isGroup: true });
  await centre('Chi Nhánh Hà Nội', { parentCostCenter: 'Toàn Công Ty' });
  await centre('Chi Nhánh Sài Gòn', { parentCostCenter: 'Toàn Công Ty' });
  t.deepEqual(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.CostCenter, {
        fields: ['name', 'parentCostCenter', 'isGroup'],
        orderBy: 'name',
        order: 'asc',
      })) as Any[]
    ).map((r) => [r.name, r.parentCostCenter ?? null, !!Number(r.isGroup)]),
    [
      ['Chi Nhánh Hà Nội', 'Toàn Công Ty', false],
      ['Chi Nhánh Sài Gòn', 'Toàn Công Ty', false],
      ['Toàn Công Ty', null, true],
    ],
    'a group and two centres under it'
  );
  const underLeaf = await refusal(() =>
    centre('Quầy Một', { parentCostCenter: 'Chi Nhánh Hà Nội' })
  );
  t.ok(
    underLeaf.includes("its parent Chi Nhánh Hà Nội isn't a group"),
    `under a centre that isn't a group: refused (${underLeaf})`
  );
  const own = await refusal(() =>
    centre('Tự Mình', { isGroup: true, parentCostCenter: 'Tự Mình' })
  );
  t.ok(
    own.includes("can't be its own parent") || own.includes('Tự Mình'),
    `its own parent: refused (${own})`
  );
  t.equal(
    (
      await fyo.db.getAllRaw(ModelNameEnum.CostCenter, {
        fields: ['name'],
        filters: { name: ['in', ['Quầy Một', 'Tự Mình']] },
      })
    ).length,
    0,
    'neither saved'
  );

  await centre('Khối Văn Phòng', { isGroup: true });
  const hn = await fyo.doc.getDoc(
    ModelNameEnum.CostCenter,
    'Chi Nhánh Hà Nội',
    {
      skipDocumentCache: true,
    }
  );
  await hn.set('parentCostCenter', 'Khối Văn Phòng');
  const moved = await refusal(() => hn.sync());
  t.ok(
    moved.includes(
      "stays under Toàn Công Ty: a cost centre's parent can't change"
    ),
    `moved to another group: refused (${moved})`
  );

  const group = await fyo.doc.getDoc(ModelNameEnum.CostCenter, 'Toàn Công Ty', {
    skipDocumentCache: true,
  });
  await group.set('isGroup', false);
  const ungroup = await refusal(() => group.sync());
  t.ok(
    ungroup.includes('has cost centres under it') &&
      ungroup.includes('Chi Nhánh Hà Nội'),
    `a group with centres under it made a leaf: refused (${ungroup})`
  );
  const office = await fyo.doc.getDoc(
    ModelNameEnum.CostCenter,
    'Khối Văn Phòng',
    { skipDocumentCache: true }
  );
  await office.set('isGroup', false);
  t.equal(
    await refusal(() => office.sync()),
    'saved',
    'a group with nothing under it can become a leaf'
  );
});

test("a group moved under its own child: refused, so the tree can't loop (verifier-2 r73)", async (t) => {
  await centre('Khối Cha', { isGroup: true });
  await centre('Khối Con', { isGroup: true, parentCostCenter: 'Khối Cha' });
  // The form keeps the parent read-only once saved; code could still set it.
  const parent = await fyo.doc.getDoc(ModelNameEnum.CostCenter, 'Khối Cha', {
    skipDocumentCache: true,
  });
  await parent.set('parentCostCenter', 'Khối Con');
  const loop = await refusal(() => parent.sync());
  t.ok(
    loop.includes("stays under no parent: a cost centre's parent can't change"),
    `a group moved under its own child: refused (${loop})`
  );
  t.deepEqual(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.CostCenter, {
        fields: ['name', 'parentCostCenter'],
        filters: { name: ['in', ['Khối Cha', 'Khối Con']] },
        orderBy: 'name',
        order: 'asc',
      })) as Any[]
    ).map((r) => [r.name, r.parentCostCenter ?? null]),
    [
      ['Khối Cha', null],
      ['Khối Con', 'Khối Cha'],
    ],
    'the stored tree is unchanged: no loop'
  );
});

test('projects: a party, a status (open by default, open or closed), disabled', async (t) => {
  await fyo.doc
    .getNewDoc('Party', { name: 'KH Dự Án', role: 'Customer' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Project, {
      name: 'Dự Án Cầu Giấy',
      party: 'KH Dự Án',
    })
    .sync();
  const row = (await fyo.db.get(ModelNameEnum.Project, 'Dự Án Cầu Giấy', [
    'party',
    'status',
    'disabled',
  ])) as Any;
  t.deepEqual(
    [row.party, row.status, !!Number(row.disabled)],
    ['KH Dự Án', 'open', false],
    "a customer's project, open"
  );
  const bad = await refusal(() =>
    fyo.doc
      .getNewDoc(ModelNameEnum.Project, { name: 'Dự Án Lạ', status: 'paused' })
      .sync()
  );
  t.notEqual(
    bad,
    'saved',
    `a status other than open or closed: refused (${bad})`
  );
});

test('the fields: on every posting line and order line, on ledger rows (read-only), defaults on accounts and items', async (t) => {
  const lines = [
    'SalesInvoiceItem',
    'PurchaseInvoiceItem',
    'JournalEntryAccount',
    'ShipmentItem',
    'PurchaseReceiptItem',
    'StockMovementItem',
    'SalesOrderItem',
    'PurchaseOrderItem',
  ];
  const shape = (schemaName: string, fieldname: string) => {
    const f = fyo.schemaMap[schemaName]?.fields.find(
      (x) => x.fieldname === fieldname
    ) as Any;
    return f ? [f.fieldtype, f.target, !!f.readOnly, !!f.required] : null;
  };
  for (const s of lines) {
    t.deepEqual(
      [shape(s, 'costCenter'), shape(s, 'project')],
      [
        ['Link', 'CostCenter', false, false],
        ['Link', 'Project', false, false],
      ],
      `${s}: costCenter and project, optional`
    );
  }
  t.deepEqual(
    [
      shape('AccountingLedgerEntry', 'costCenter'),
      shape('AccountingLedgerEntry', 'project'),
    ],
    [
      ['Link', 'CostCenter', true, false],
      ['Link', 'Project', true, false],
    ],
    'ledger rows: both, read-only'
  );
  t.deepEqual(
    [shape('Account', 'defaultCostCenter'), shape('Item', 'defaultCostCenter')],
    [
      ['Link', 'CostCenter', false, false],
      ['Link', 'CostCenter', false, false],
    ],
    'defaultCostCenter on accounts and items'
  );
});

test("a journal line's centre and project are stored, and (#42 P2) reach its expense row; the cash row stays unassigned", async (t) => {
  const acc = async (n: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber: n },
      })) as Any[]
    )[0].name as string;
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date('2026-03-10T00:00:00'),
  });
  await je.append('accounts', {
    account: await acc('6422'),
    debit: fyo.pesa(500000),
    credit: fyo.pesa(0),
    costCenter: 'Chi Nhánh Hà Nội',
    project: 'Dự Án Cầu Giấy',
  });
  await je.append('accounts', {
    account: await acc('1111'),
    debit: fyo.pesa(0),
    credit: fyo.pesa(500000),
  });
  await je.sync();
  const stored = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['costCenter', 'project'],
    filters: { parent: je.name! },
    orderBy: 'idx',
    order: 'asc',
  })) as Any[];
  t.deepEqual(
    stored.map((r) => [r.costCenter ?? null, r.project ?? null]),
    [
      ['Chi Nhánh Hà Nội', 'Dự Án Cầu Giấy'],
      [null, null],
    ],
    "the line's centre and project are stored"
  );
  await je.submit();
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit', 'costCenter', 'project'],
    filters: { referenceName: je.name! },
  })) as Any[];
  t.deepEqual(
    rows
      .map((r) => [
        r.account,
        Number(r.debit),
        Number(r.credit),
        r.costCenter ?? null,
        r.project ?? null,
      ])
      .sort(),
    [
      [await acc('1111'), 0, 500000, null, null],
      [await acc('6422'), 500000, 0, 'Chi Nhánh Hà Nội', 'Dự Án Cầu Giấy'],
    ].sort(),
    'two rows; the expense row carries them (P2), the cash row none'
  );
  const unknown = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date('2026-03-11T00:00:00'),
  });
  await unknown.append('accounts', {
    account: await acc('6422'),
    debit: fyo.pesa(1),
    credit: fyo.pesa(0),
    costCenter: 'Không Có',
  });
  await unknown.append('accounts', {
    account: await acc('1111'),
    debit: fyo.pesa(0),
    credit: fyo.pesa(1),
  });
  const r = await refusal(() => unknown.sync());
  t.notEqual(r, 'saved', `a cost centre that doesn't exist: refused (${r})`);
});

closeTestFyo(fyo, __filename);

/* ------------------------------------------------------------------ */
/* Old files                                                            */
/* ------------------------------------------------------------------ */

const FIXTURES = [
  'approval-content-v1/approval-content-v1.books.db',
  'approval-content-v2/approval-content-v2.books.db',
  'approval-content-v3/approval-content-v3.books.db',
];

for (const fixture of FIXTURES) {
  const short = path.basename(fixture);
  test(`an old file (${short}): opens with the new schema, its ledger intact and unassigned; a cost centre can be added`, async (t) => {
    const src = path.join(__dirname, '../../../../tests/fixtures', fixture);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-cc-'));
    const dbPath = path.join(dir, short);
    fs.copyFileSync(src, dbPath);
    // Before: read the copy as it was made, without fyo.
    const raw = new Database(dbPath, { readonly: true });
    const before = raw
      .prepare(
        'select count(*) n, sum(debit) d, sum(credit) c from AccountingLedgerEntry'
      )
      .get() as Any;
    const hadColumn = (
      raw.prepare('pragma table_info(AccountingLedgerEntry)').all() as Any[]
    ).some((c) => c.name === 'costCenter');
    raw.close();
    t.notOk(hadColumn, `${short}: no costCenter column before`);

    const old = new Fyo({
      DatabaseDemux: DatabaseManager,
      AuthDemux: DummyAuthDemux,
      isTest: true,
      isElectron: false,
    });
    old.store.appVersion = '0.37.0';
    try {
      await initializeInstance(dbPath, false, '', old);
      const after = (await old.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['debit', 'credit', 'costCenter', 'project'],
      })) as Any[];
      const sum = (k: string) =>
        Math.round(after.reduce((a, r) => a + Number(r[k]), 0) * 100) / 100;
      t.deepEqual(
        [after.length, sum('debit'), sum('credit')],
        [
          Number(before.n),
          Math.round(Number(before.d ?? 0) * 100) / 100,
          Math.round(Number(before.c ?? 0) * 100) / 100,
        ],
        `${short}: ${after.length} ledger rows, the same totals`
      );
      t.ok(
        after.every((r) => !r.costCenter && !r.project),
        `${short}: every row unassigned`
      );
      for (const s of ['SalesInvoiceItem', 'JournalEntryAccount']) {
        const rows = (await old.db.getAllRaw(s, {
          fields: ['costCenter', 'project'],
        })) as Any[];
        t.ok(
          rows.every((r) => !r.costCenter && !r.project),
          `${short}: ${s}'s ${rows.length} lines unassigned`
        );
      }
      await old.doc
        .getNewDoc(ModelNameEnum.CostCenter, { name: 'Mới', isGroup: true })
        .sync();
      await old.doc
        .getNewDoc(ModelNameEnum.Project, { name: 'Dự Án Mới' })
        .sync();
      t.deepEqual(
        [
          (
            await old.db.getAllRaw(ModelNameEnum.CostCenter, {
              fields: ['name'],
            })
          ).length,
          (await old.db.getAllRaw(ModelNameEnum.Project, { fields: ['name'] }))
            .length,
        ],
        [1, 1],
        `${short}: a cost centre and a project added`
      );
    } finally {
      await old.close();
    }
  });
}
