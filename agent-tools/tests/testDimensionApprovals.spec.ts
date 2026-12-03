/**
 * Pacioli (#42 P2, lead core2-task r65 conditions 2-4 as revised in r68):
 * cost centres and projects in what an approval signs.
 *
 * Each line's `costCenter` and `project` are in its posting content only
 * when set (models/posting/postingContent.ts dimensionsOf), in no SHAPED_*
 * list. So:
 * - an approval stored before (here: shape 3, a copy of
 *   tests/fixtures/approval-content-v3, made at 1d7ef9b6) still matches its
 *   unchanged draft and posts it, with no dimensions;
 * - a dimension added to the draft after that old approval makes it stale,
 *   on an invoice and a journal (the fixture) and on a stock line (a fresh
 *   shipment approved without one): an approval never covers a dimension
 *   it didn't sign;
 * - on drafts approved with dimensions, one changed or cleared makes the
 *   approval stale, on an invoice, a journal and a shipment; approved and
 *   unchanged, they post with them.
 *
 * Synthetic US companies; all names and figures are made up (rule 9).
 */
import { DatabaseManager } from 'backend/database/manager';
import fs from 'fs';
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { registerPostingGate } from 'models/posting/gate';
import { ModelNameEnum } from 'models/types';
import os from 'os';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import { initializeInstance } from 'setup/initialization';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const FIXTURE = path.join(
  __dirname,
  '../../tests/fixtures/approval-content-v3/approval-content-v3.books.db'
);
const OLD_TOKEN = 'fixture-approver-token-acv3-0123456789';
const NEW_TOKEN = 'test-approver-token-dimensions-0001';

const approve = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
let seq = 0;
function tools(fyo: Fyo) {
  const write = async (tool: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `dims-approval-${tool}-${++seq}`,
        agentId: 'dims-agent',
        reason: 'dimension approvals test',
        ...input,
      })
    ).result as Any;
  const submit = async (schemaName: string, name: string) => {
    try {
      await write('submit_document', { schemaName, name });
      return 'posted';
    } catch (e) {
      return e instanceof AgentToolError ? e.code : String(e);
    }
  };
  const load = (schemaName: string, name: string) =>
    fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true });
  /** Sets `field` on the draft's line `i` (0-based) and saves it. */
  const setLine = async (
    schemaName: string,
    name: string,
    table: string,
    i: number,
    field: 'costCenter' | 'project',
    value: string | null
  ) => {
    const doc = await load(schemaName, name);
    await ((doc as Any)[table] as Doc[])[i].set(field, value);
    await doc.sync();
  };
  const approveNow = async (
    schemaName: string,
    name: string,
    token: string
  ) => {
    const req = await write('request_approval', { schemaName, name });
    await decideApproval(fyo, req.approval.id, approve, token);
  };
  const ledger = async (name: string) =>
    (
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'costCenter', 'project'],
        filters: { referenceName: name, reverted: false },
      })) as Any[]
    )
      .filter((r) => r.costCenter || r.project)
      .map((r) => [r.account, r.costCenter, r.project ?? null]);
  return { write, submit, load, setLine, approveNow, ledger };
}

/* ------------------------------------------------------------------ */
/* Old approvals: a copy of the file made at 1d7ef9b6 (shape 3)          */
/* ------------------------------------------------------------------ */

let old: Fyo;
test('old approvals: open a copy of the file made at 1d7ef9b6; add a cost centre and a project to it', async () => {
  process.env.PACIOLI_APPROVER_TOKEN = OLD_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-dims-'));
  const dbPath = path.join(dir, 'acv3.books.db');
  fs.copyFileSync(FIXTURE, dbPath);
  old = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  old.store.appVersion = '0.37.0';
  registerPostingGate(old, approvalsPostingGate);
  await initializeInstance(dbPath, false, '', old);
  await old.doc
    .getNewDoc(ModelNameEnum.CostCenter, { name: 'Branch East' })
    .sync();
  await old.doc.getNewDoc(ModelNameEnum.Project, { name: 'Proj North' }).sync();
});

test('an old approval still matches its unchanged draft and posts it, with no dimensions (JV-1001)', async (t) => {
  const T = tools(old);
  t.equal(
    await T.submit('JournalEntry', 'JV-1001'),
    'posted',
    'JV-1001 posted'
  );
  t.deepEqual(await T.ledger('JV-1001'), [], 'its rows unassigned');
});

test('a dimension added after an old approval: stale (SINV-1001, an invoice line; JV-1002 is batch-pending, so a fresh journal below)', async (t) => {
  const T = tools(old);
  await T.setLine(
    'SalesInvoice',
    'SINV-1001',
    'items',
    0,
    'costCenter',
    'Branch East'
  );
  t.equal(
    await T.submit('SalesInvoice', 'SINV-1001'),
    'APPROVAL_STALE',
    'SINV-1001 (approved at 1d7ef9b6) given a cost centre: stale'
  );
  await T.setLine('SalesInvoice', 'SINV-1001', 'items', 0, 'costCenter', null);
  await T.setLine(
    'SalesInvoice',
    'SINV-1001',
    'items',
    0,
    'project',
    'Proj North'
  );
  t.equal(
    await T.submit('SalesInvoice', 'SINV-1001'),
    'APPROVAL_STALE',
    'given a project instead: stale'
  );
  await T.setLine('SalesInvoice', 'SINV-1001', 'items', 0, 'project', null);
  t.equal(
    await T.submit('SalesInvoice', 'SINV-1001'),
    'posted',
    'both cleared again: the old approval matches, and it posts'
  );
  await old.close();
});

/* ------------------------------------------------------------------ */
/* New approvals: a fresh US company                                    */
/* ------------------------------------------------------------------ */

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const T = tools(fyo);
const STOCK = 'Dim Widget';
const LOC = 'Dim Store';

async function journal(
  lines: {
    account: string;
    debit: number;
    credit: number;
    costCenter?: string;
    project?: string;
  }[]
) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date('2026-05-04T00:00:00'),
  });
  for (const l of lines) {
    await je.append('accounts', {
      ...l,
      debit: fyo.pesa(l.debit),
      credit: fyo.pesa(l.credit),
    } as Any);
  }
  await je.sync();
  return je.name!;
}
async function invoice(line: Record<string, unknown>) {
  const inv = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Dim Customer',
    date: new Date('2026-05-04T00:00:00'),
  });
  await inv.set('party', 'Dim Customer');
  await inv.append('items', {
    item: 'Dim Service',
    quantity: 1,
    rate: 100,
    ...line,
  } as Any);
  await inv.sync();
  return inv.name!;
}
async function shipment(line: Record<string, unknown>) {
  const s = fyo.doc.getNewDoc('Shipment', {
    party: 'Dim Customer',
    date: new Date('2026-05-04T00:00:00'),
  });
  await s.append('items', {
    item: STOCK,
    location: LOC,
    quantity: 1,
    rate: 20,
    ...line,
  } as Any);
  await s.sync();
  return s.name!;
}

test('new approvals: a US company with centres, a project, a service and a stocked item', async () => {
  process.env.PACIOLI_APPROVER_TOKEN = NEW_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Dimension Approvals Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const name of ['East', 'West']) {
    await fyo.doc.getNewDoc(ModelNameEnum.CostCenter, { name }).sync();
  }
  await fyo.doc.getNewDoc(ModelNameEnum.Project, { name: 'Alpha' }).sync();
  await fyo.doc
    .getNewDoc('Party', { name: 'Dim Customer', role: 'Customer' })
    .sync();
  await fyo.doc
    .getNewDoc('Party', { name: 'Dim Supplier', role: 'Supplier' })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Dim Service',
      rate: 100,
      itemType: 'Service',
      for: 'Both',
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', { name: STOCK, rate: 20, for: 'Both', trackItem: true })
    .sync();
  await fyo.doc.getNewDoc('Location', { name: LOC }).sync();
  const pr = fyo.doc.getNewDoc('PurchaseReceipt', {
    party: 'Dim Supplier',
    date: new Date('2026-05-01T00:00:00'),
  });
  await pr.append('items', {
    item: STOCK,
    location: LOC,
    quantity: 10,
    rate: 12,
  });
  await pr.sync();
  await T.approveNow('PurchaseReceipt', pr.name!, NEW_TOKEN);
  await T.submit('PurchaseReceipt', pr.name!);
});

test('a dimension added after an approval without one: stale, on a journal and a shipment line too', async (t) => {
  const je = await journal([
    { account: 'Office Rent', debit: 50, credit: 0 },
    { account: 'Cash', debit: 0, credit: 50 },
  ]);
  await T.approveNow('JournalEntry', je, NEW_TOKEN);
  await T.setLine('JournalEntry', je, 'accounts', 0, 'costCenter', 'East');
  t.equal(
    await T.submit('JournalEntry', je),
    'APPROVAL_STALE',
    'a journal line given a cost centre: stale'
  );
  const s = await shipment({});
  await T.approveNow('Shipment', s, NEW_TOKEN);
  await T.setLine('Shipment', s, 'items', 0, 'project', 'Alpha');
  t.equal(
    await T.submit('Shipment', s),
    'APPROVAL_STALE',
    'a shipment line given a project: stale'
  );
});

test('approved with dimensions: changed or cleared, stale; unchanged, it posts with them', async (t) => {
  const inv = await invoice({ costCenter: 'East', project: 'Alpha' });
  await T.approveNow('SalesInvoice', inv, NEW_TOKEN);
  await T.setLine('SalesInvoice', inv, 'items', 0, 'costCenter', 'West');
  t.equal(
    await T.submit('SalesInvoice', inv),
    'APPROVAL_STALE',
    'an invoice line moved East → West: stale'
  );
  await T.approveNow('SalesInvoice', inv, NEW_TOKEN);
  t.equal(await T.submit('SalesInvoice', inv), 'posted', 're-approved: posted');
  t.deepEqual(
    await T.ledger(inv),
    [['Service', 'West', 'Alpha']],
    'its income row (Service): West, Alpha'
  );

  const je = await journal([
    {
      account: 'Office Rent',
      debit: 30,
      credit: 0,
      costCenter: 'East',
      project: 'Alpha',
    },
    { account: 'Cash', debit: 0, credit: 30 },
  ]);
  await T.approveNow('JournalEntry', je, NEW_TOKEN);
  await T.setLine('JournalEntry', je, 'accounts', 0, 'project', null);
  t.equal(
    await T.submit('JournalEntry', je),
    'APPROVAL_STALE',
    "a journal line's project cleared: stale"
  );
  await T.setLine('JournalEntry', je, 'accounts', 0, 'project', 'Alpha');
  t.equal(
    await T.submit('JournalEntry', je),
    'posted',
    'restored as approved: posted'
  );
  t.deepEqual(
    await T.ledger(je),
    [['Office Rent', 'East', 'Alpha']],
    'its expense row: East, Alpha'
  );

  const s = await shipment({ costCenter: 'East' });
  await T.approveNow('Shipment', s, NEW_TOKEN);
  await T.setLine('Shipment', s, 'items', 0, 'costCenter', 'West');
  t.equal(
    await T.submit('Shipment', s),
    'APPROVAL_STALE',
    'a shipment line moved East → West: stale'
  );
  await T.approveNow('Shipment', s, NEW_TOKEN);
  t.equal(await T.submit('Shipment', s), 'posted', 're-approved: posted');
  t.deepEqual(
    (await T.ledger(s)).map((r) => [r[1], r[2]]),
    [['West', null]],
    'its cost of sales: West'
  );
});

test("core-dev core r59: a default that arrives after a draft's last save: requested, approved and submitted, it posts with it (invoice, journal, shipment)", async (t) => {
  const setDefault = async (schema: string, name: string, centre: string) =>
    (await fyo.doc.getDoc(schema, name)).setAndSync(
      'defaultCostCenter',
      centre
    );
  const inv = await invoice({});
  const je = await journal([
    { account: 'Office Rent', debit: 40, credit: 0 },
    { account: 'Cash', debit: 0, credit: 40 },
  ]);
  const s = await shipment({});
  await setDefault('Item', 'Dim Service', 'East');
  await setDefault('Account', 'Office Rent', 'West');
  await setDefault('Item', STOCK, 'East');
  for (const [schemaName, name, expected] of [
    ['SalesInvoice', inv, [['Service', 'East', null]]],
    ['JournalEntry', je, [['Office Rent', 'West', null]]],
  ] as const) {
    await T.approveNow(schemaName, name, NEW_TOKEN);
    t.equal(
      await T.submit(schemaName, name),
      'posted',
      `${schemaName}: approved after the default arrived, it posts (no stale loop)`
    );
    t.deepEqual(
      await T.ledger(name),
      expected,
      `${schemaName}: the default on its row`
    );
  }
  await T.approveNow('Shipment', s, NEW_TOKEN);
  t.equal(await T.submit('Shipment', s), 'posted', 'Shipment: it posts');
  t.deepEqual(
    (await T.ledger(s)).map((r) => r[1]),
    ['East'],
    'Shipment: its cost of sales on East'
  );
});

test('a default that arrives after the approval: stale (never posted unsigned), and re-approved it posts with it', async (t) => {
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Dim Consult',
      rate: 70,
      itemType: 'Service',
      for: 'Both',
    })
    .sync();
  const inv = await invoice({ item: 'Dim Consult' });
  await T.approveNow('SalesInvoice', inv, NEW_TOKEN);
  await (
    await fyo.doc.getDoc('Item', 'Dim Consult')
  ).setAndSync('defaultCostCenter', 'West');
  t.equal(
    await T.submit('SalesInvoice', inv),
    'APPROVAL_STALE',
    'the default set after the approval: stale'
  );
  await T.approveNow('SalesInvoice', inv, NEW_TOKEN);
  t.equal(await T.submit('SalesInvoice', inv), 'posted', 're-approved: posted');
  t.deepEqual(
    await T.ledger(inv),
    [['Service', 'West', null]],
    'with West on its income row'
  );
});

test("verifier-2 r79: a stock movement saved before its item's default: requested, approved and submitted, it posts with it", async (t) => {
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Dim Part',
      rate: 5,
      for: 'Both',
      trackItem: true,
    })
    .sync();
  const pr = fyo.doc.getNewDoc('PurchaseReceipt', {
    party: 'Dim Supplier',
    date: new Date('2026-05-01T00:00:00'),
  });
  await pr.append('items', {
    item: 'Dim Part',
    location: LOC,
    quantity: 5,
    rate: 4,
  });
  await pr.sync();
  await T.approveNow('PurchaseReceipt', pr.name!, NEW_TOKEN);
  await T.submit('PurchaseReceipt', pr.name!);
  const m = fyo.doc.getNewDoc('StockMovement', {
    movementType: 'MaterialIssue',
    date: new Date('2026-05-06T00:00:00'),
  });
  await m.append('items', {
    item: 'Dim Part',
    fromLocation: LOC,
    quantity: 1,
    rate: 4,
    account: 'Office Rent',
  } as Any);
  await m.sync();
  t.equal(
    (m.items as Any[])[0].costCenter ?? null,
    null,
    'saved with no centre'
  );
  await (
    await fyo.doc.getDoc('Item', 'Dim Part')
  ).setAndSync('defaultCostCenter', 'East');
  await T.approveNow('StockMovement', m.name!, NEW_TOKEN);
  t.equal(
    await T.submit('StockMovement', m.name!),
    'posted',
    'approved after the default arrived, it posts'
  );
  t.deepEqual(
    await T.ledger(m.name!),
    [['Office Rent', 'East', null]],
    'Office Rent on East'
  );
});

closeTestFyo(fyo, __filename);
