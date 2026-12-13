/**
 * Pacioli (#42 P2, lead core2-task r65/r68): cost centres and projects on
 * the ledger, on a Vietnam (TT133, VND) company under FIFO.
 *
 * - No dimensions: the same rows as before (one per account, and party).
 * - A line's cost centre and project reach the income or expense row it
 *   posts; balance-sheet rows (receivable, payable, tax, stock, cash) never
 *   carry them; totals by dimension add up to the account's total.
 * - Defaults: the line's own, else its item's, else its account's (an
 *   income or expense account, an enabled leaf centre only).
 * - Refused at save, naming the line: a group or disabled centre, a closed
 *   or disabled project, a dimension on a balance-sheet invoice or journal
 *   line. A posted document saved again (its cancel) is not judged again.
 * - A shipment's cost of sales splits by its lines' dimensions, adding up
 *   to the same total; a stock movement's adjustment row carries them.
 * - A cancel nets to zero per account, centre and project.
 * - Documents made from an order take its lines' dimensions.
 * - A return carries its source line's dimensions, never a default
 *   (verifier-2 r75): a note's goods return, a shipment's or invoice's
 *   return of a line posted without any.
 * - Deleting a centre or project in use is refused in words, naming each
 *   use; an unused one is deleted.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import {
  cancelOrder,
  closeOrder,
  confirmOrder,
} from 'models/baseModels/Order/orderActions';
import {
  draftInvoiceFromOrder,
  draftStockTransferFromOrder,
} from 'models/baseModels/Order/orderDocuments';
import { draftStockReturnForInvoiceReturn } from 'models/inventory/invoiceReturnStock';
import { draftStockTransferFromInvoice } from 'models/inventory/stockLinks';
import { assertLineDimensions } from 'models/baseModels/CostCenter/dimensions';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo: Fyo = getTestFyo();
const day = (d: string) => new Date(`2026-${d}T00:00:00`);
const code = new Map<string, string>();
const acc = (n: string) => code.get(n)!;
const STOCK = 'Hàng Phân Bổ';
const SERVICE = 'Dịch Vụ Tư Vấn';
const LOC = 'Kho Phân Bổ';

async function refusal(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (e) {
    return `${String((e as Any).code ?? '')} ${(e as Error).message}`.trim();
  }
  return 'saved';
}

/** A document's live and reversal ledger rows: account, Dr, Cr, centre, project. */
async function rowsOf(name: string, reverted?: boolean) {
  return (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit', 'costCenter', 'project'],
      filters: {
        referenceName: name,
        ...(reverted === undefined ? {} : { reverted }),
      },
    })) as Any[]
  )
    .map((r) => [
      r.account,
      Number(r.debit),
      Number(r.credit),
      r.costCenter ?? null,
      r.project ?? null,
    ])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

async function invoice(
  schemaName: string,
  date: string,
  lines: Record<string, unknown>[],
  submit = true
) {
  const sales = schemaName === 'SalesInvoice';
  const doc = fyo.doc.getNewDoc(schemaName, {
    party: sales ? 'KH Phân Bổ' : 'NCC Phân Bổ',
    date: day(date),
    account: acc(sales ? '131' : '331'),
  });
  await doc.set('party', sales ? 'KH Phân Bổ' : 'NCC Phân Bổ');
  for (const l of lines) await doc.append('items', { ...l } as Any);
  await doc.sync();
  if (submit) await doc.submit();
  return doc;
}

async function journal(
  date: string,
  lines: Record<string, unknown>[],
  submit = true
) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: day(date),
  });
  for (const l of lines) await doc.append('accounts', { ...l } as Any);
  await doc.sync();
  if (submit) await doc.submit();
  return doc;
}
const dr = (account: string, amount: number, extra = {}) => ({
  account: acc(account),
  debit: fyo.pesa(amount),
  credit: fyo.pesa(0),
  ...extra,
});
const cr = (account: string, amount: number, extra = {}) => ({
  account: acc(account),
  debit: fyo.pesa(0),
  credit: fyo.pesa(amount),
  ...extra,
});

test('setup: a VN company (FIFO), centres, projects, a stocked item with a default centre, a service', async () => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Công ty TNHH Phân Bổ Chi Phí',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[]) {
    if (r.accountNumber) code.set(String(r.accountNumber), r.name);
  }
  await fyo.doc.getNewDoc('Location', { name: LOC }).sync();
  await (
    await fyo.doc.getDoc('InventorySettings')
  ).setAndSync('defaultLocation', LOC);
  for (const [name, extra] of [
    ['Toàn Công Ty', { isGroup: true }],
    ['CN Hà Nội', { parentCostCenter: 'Toàn Công Ty' }],
    ['CN Sài Gòn', { parentCostCenter: 'Toàn Công Ty' }],
    ['CN Cũ', { parentCostCenter: 'Toàn Công Ty' }],
    ['CN Tắt', { parentCostCenter: 'Toàn Công Ty', disabled: true }],
  ] as const) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.CostCenter, { name, ...extra })
      .sync();
  }
  for (const [name, extra] of [
    ['DA Một', {}],
    ['DA Đóng', { status: 'closed' }],
    ['DA Tắt', { disabled: true }],
  ] as const) {
    await fyo.doc.getNewDoc(ModelNameEnum.Project, { name, ...extra }).sync();
  }
  await fyo.doc
    .getNewDoc('Party', {
      name: 'KH Phân Bổ',
      role: 'Customer',
      defaultAccount: acc('131'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'NCC Phân Bổ',
      role: 'Supplier',
      defaultAccount: acc('331'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: STOCK,
      rate: 300000,
      for: 'Both',
      trackItem: true,
      incomeAccount: acc('5111'),
      defaultCostCenter: 'CN Sài Gòn',
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: SERVICE,
      rate: 100000,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: acc('5113'),
      expenseAccount: acc('6422'),
    })
    .sync();
  // 6421 (selling expenses) defaults to CN Hà Nội.
  await (
    await fyo.doc.getDoc('Account', acc('6421'))
  ).setAndSync('defaultCostCenter', 'CN Hà Nội');
  // 20 received at 200,000.
  const pr = fyo.doc.getNewDoc('PurchaseReceipt', {
    party: 'NCC Phân Bổ',
    date: day('01-05'),
  });
  await pr.append('items', {
    item: STOCK,
    location: LOC,
    quantity: 20,
    rate: 200000,
  });
  await pr.sync();
  await pr.submit();
});

test('no dimensions: the same rows as before, one per account', async (t) => {
  const inv = await invoice('SalesInvoice', '02-01', [
    { item: SERVICE, quantity: 1, rate: 100000 },
    { item: SERVICE, quantity: 2, rate: 100000 },
  ]);
  t.deepEqual(
    await rowsOf(inv.name!),
    [
      [acc('131'), 300000, 0, null, null],
      [acc('5113'), 0, 300000, null, null],
    ],
    'two lines on one income account: one row, unassigned'
  );
  const je = await journal('02-02', [dr('6422', 50000), cr('1111', 50000)]);
  t.deepEqual(
    await rowsOf(je.name!),
    [
      [acc('1111'), 0, 50000, null, null],
      [acc('6422'), 50000, 0, null, null],
    ],
    'a journal: two rows, unassigned'
  );
});

test("a line's centre and project reach its income row; the receivable stays one row; by centre the rows add up", async (t) => {
  const inv = await invoice('SalesInvoice', '02-03', [
    {
      item: SERVICE,
      quantity: 1,
      rate: 100000,
      costCenter: 'CN Hà Nội',
      project: 'DA Một',
    },
    { item: SERVICE, quantity: 2, rate: 100000, costCenter: 'CN Sài Gòn' },
    { item: SERVICE, quantity: 4, rate: 100000 },
  ]);
  t.deepEqual(
    await rowsOf(inv.name!),
    [
      [acc('131'), 700000, 0, null, null],
      [acc('5113'), 0, 100000, 'CN Hà Nội', 'DA Một'],
      [acc('5113'), 0, 200000, 'CN Sài Gòn', null],
      [acc('5113'), 0, 400000, null, null],
    ],
    'three income rows (Hà Nội with DA Một, Sài Gòn, unassigned) = 700,000; one receivable row'
  );
});

test('defaults: the line, else its item, else its account (income or expense, an enabled leaf); the project from the line only', async (t) => {
  const inv = await invoice(
    'SalesInvoice',
    '02-04',
    [
      { item: STOCK, quantity: 1, rate: 300000 },
      { item: STOCK, quantity: 1, rate: 300000, costCenter: 'CN Hà Nội' },
    ],
    false
  );
  t.deepEqual(
    (inv.items as Doc[]).map((r) => r.costCenter ?? null),
    ['CN Sài Gòn', 'CN Hà Nội'],
    "the item's default (CN Sài Gòn) where the line names none; the line's own wins"
  );
  const je = await journal(
    '02-05',
    [dr('6421', 80000), cr('1111', 80000)],
    false
  );
  t.deepEqual(
    (je.accounts as Doc[]).map((r) => r.costCenter ?? null),
    ['CN Hà Nội', null],
    "6421's default on its line; none on the cash line (a balance-sheet account)"
  );
  await (
    await fyo.doc.getDoc('Account', acc('811'))
  ).setAndSync('defaultCostCenter', 'CN Cũ');
  await (
    await fyo.doc.getDoc(ModelNameEnum.CostCenter, 'CN Cũ')
  ).setAndSync('disabled', true);
  const off = await journal(
    '02-05',
    [dr('811', 1000), cr('1111', 1000)],
    false
  );
  t.equal(
    (off.accounts as Doc[])[0].costCenter ?? null,
    null,
    "a disabled default isn't filled in"
  );
  await (
    await fyo.doc.getDoc(ModelNameEnum.CostCenter, 'CN Cũ')
  ).setAndSync('disabled', false);
  await inv.submit();
  t.deepEqual(
    (await rowsOf(inv.name!)).filter((r) => r[0] === acc('5111')),
    [
      [acc('5111'), 0, 300000, 'CN Hà Nội', null],
      [acc('5111'), 0, 300000, 'CN Sài Gòn', null],
    ],
    'posted: an income row per centre'
  );
});

test('refused at save, naming the line: a group or disabled centre, a closed or disabled project, a balance-sheet line', async (t) => {
  const cases: [string, () => Promise<unknown>, string][] = [
    [
      'a group centre',
      () =>
        journal(
          '02-06',
          [dr('6422', 1, { costCenter: 'Toàn Công Ty' }), cr('1111', 1)],
          false
        ),
      'COST_CENTER_GROUP',
    ],
    [
      'a disabled centre',
      () =>
        journal(
          '02-06',
          [dr('6422', 1, { costCenter: 'CN Tắt' }), cr('1111', 1)],
          false
        ),
      'COST_CENTER_DISABLED',
    ],
    [
      'a closed project',
      () =>
        invoice(
          'SalesInvoice',
          '02-06',
          [{ item: SERVICE, quantity: 1, rate: 1, project: 'DA Đóng' }],
          false
        ),
      'PROJECT_CLOSED',
    ],
    [
      'a disabled project',
      () =>
        invoice(
          'PurchaseInvoice',
          '02-06',
          [{ item: SERVICE, quantity: 1, rate: 1, project: 'DA Tắt' }],
          false
        ),
      'PROJECT_DISABLED',
    ],
    [
      'a centre on a journal cash line',
      () =>
        journal(
          '02-06',
          [dr('6422', 1), cr('1111', 1, { costCenter: 'CN Hà Nội' })],
          false
        ),
      'DIMENSION_ON_BALANCE_SHEET',
    ],
    [
      'a project on a stocked purchase line (3389, goods received not billed)',
      () =>
        invoice(
          'PurchaseInvoice',
          '02-06',
          [{ item: STOCK, quantity: 1, rate: 1, project: 'DA Một' }],
          false
        ),
      'DIMENSION_ON_BALANCE_SHEET',
    ],
  ];
  for (const [what, fn, expected] of cases) {
    const r = await refusal(fn);
    t.ok(
      r.startsWith(expected) && r.includes('line '),
      `${what}: ${expected}, naming the line (${r.slice(0, 110)})`
    );
  }
  const bought = await invoice(
    'PurchaseInvoice',
    '02-06',
    [{ item: STOCK, quantity: 1, rate: 1 }],
    false
  );
  t.equal(
    (bought.items as Doc[])[0].costCenter ?? null,
    null,
    "a stocked purchase line (3389) takes no default: the item's centre goes to its cost of sales"
  );
});

test('lead r75: each refusal names its table, line (0-based) and field, for a tool to map without reading words', async (t) => {
  const parts = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      const x = e as Any;
      return [x.code, x.table ?? null, x.line ?? null, x.field ?? null];
    }
    return 'saved';
  };
  const cases: [string, () => Promise<unknown>, unknown[]][] = [
    [
      'a group centre on a journal’s second line',
      () =>
        journal(
          '02-06',
          [
            dr('6422', 1),
            dr('6421', 1, { costCenter: 'Toàn Công Ty' }),
            cr('1111', 2),
          ],
          false
        ),
      ['COST_CENTER_GROUP', 'accounts', 1, 'costCenter'],
    ],
    [
      'a disabled centre on a journal’s first line',
      () =>
        journal(
          '02-06',
          [dr('6422', 1, { costCenter: 'CN Tắt' }), cr('1111', 1)],
          false
        ),
      ['COST_CENTER_DISABLED', 'accounts', 0, 'costCenter'],
    ],
    [
      'a closed project on an invoice’s second line',
      () =>
        invoice(
          'SalesInvoice',
          '02-06',
          [
            { item: SERVICE, quantity: 1, rate: 1 },
            { item: SERVICE, quantity: 1, rate: 1, project: 'DA Đóng' },
          ],
          false
        ),
      ['PROJECT_CLOSED', 'items', 1, 'project'],
    ],
    [
      'a disabled project on a purchase invoice’s first line',
      () =>
        invoice(
          'PurchaseInvoice',
          '02-06',
          [{ item: SERVICE, quantity: 1, rate: 1, project: 'DA Tắt' }],
          false
        ),
      ['PROJECT_DISABLED', 'items', 0, 'project'],
    ],
    [
      'a centre on a journal’s cash line (the second)',
      () =>
        journal(
          '02-06',
          [dr('6422', 1), cr('1111', 1, { costCenter: 'CN Hà Nội' })],
          false
        ),
      ['DIMENSION_ON_BALANCE_SHEET', 'accounts', 1, 'costCenter'],
    ],
    [
      'only a project on a stocked purchase line (3389): the field is project',
      () =>
        invoice(
          'PurchaseInvoice',
          '02-06',
          [{ item: STOCK, quantity: 1, rate: 1, project: 'DA Một' }],
          false
        ),
      ['DIMENSION_ON_BALANCE_SHEET', 'items', 0, 'project'],
    ],
  ];
  for (const [what, fn, expected] of cases) {
    t.deepEqual(
      await parts(fn),
      expected,
      `${what}: ${JSON.stringify(expected)}`
    );
  }
});

test("a posted document isn't judged again: its centre disabled, it cancels; the cancel nets to zero per centre and project", async (t) => {
  const inv = await invoice('SalesInvoice', '02-07', [
    {
      item: SERVICE,
      quantity: 1,
      rate: 100000,
      costCenter: 'CN Cũ',
      project: 'DA Một',
    },
  ]);
  await (
    await fyo.doc.getDoc(ModelNameEnum.CostCenter, 'CN Cũ')
  ).setAndSync('disabled', true);
  const doc = await fyo.doc.getDoc('SalesInvoice', inv.name!, {
    skipDocumentCache: true,
  });
  t.equal(
    await refusal(() => doc.cancel()),
    'saved',
    'cancelled with CN Cũ disabled'
  );
  const net = new Map<string, number>();
  for (const r of await rowsOf(inv.name!)) {
    const k = `${String(r[0])}|${String(r[3])}|${String(r[4])}`;
    net.set(k, (net.get(k) ?? 0) + Number(r[1]) - Number(r[2]));
  }
  t.ok(
    [...net.values()].every((v) => v === 0) &&
      [...net.keys()].some((k) => k.includes('CN Cũ|DA Một')),
    `every account, centre and project nets to zero (${[...net.keys()].join(
      '; '
    )})`
  );
  await (
    await fyo.doc.getDoc(ModelNameEnum.CostCenter, 'CN Cũ')
  ).setAndSync('disabled', false);
});

test("a shipment's cost of sales splits by its lines' centres, adding up; its stock row is one; a return splits back", async (t) => {
  const s = fyo.doc.getNewDoc('Shipment', {
    party: 'KH Phân Bổ',
    date: day('02-08'),
  });
  await s.append('items', { item: STOCK, location: LOC, quantity: 2 });
  await s.append('items', {
    item: STOCK,
    location: LOC,
    quantity: 3,
    costCenter: 'CN Hà Nội',
    project: 'DA Một',
  });
  await s.sync();
  t.deepEqual(
    (s.items as Doc[]).map((r) => r.costCenter ?? null),
    ['CN Sài Gòn', 'CN Hà Nội'],
    "the first line takes the item's default"
  );
  await s.submit();
  const rows = await rowsOf(s.name!);
  const cogs = rows.filter((r) => r[3] !== null);
  const stock = rows.filter((r) => r[3] === null);
  t.deepEqual(
    cogs.map((r) => [r[1], r[3], r[4]]),
    [
      [400000, 'CN Sài Gòn', null],
      [600000, 'CN Hà Nội', 'DA Một'],
    ],
    'cost of sales: 2 × 200,000 to Sài Gòn, 3 × 200,000 to Hà Nội (DA Một)'
  );
  t.deepEqual(
    stock.map((r) => [r[1], r[2]]),
    [[0, 1000000]],
    'stock in hand: one row, 1,000,000 = the parts'
  );
  const back = (withReturnReason(await (s as Any).getReturnDoc())) as Any;
  await back.set('date', day('02-09'));
  await back.sync();
  await back.submit();
  t.deepEqual(
    (await rowsOf(back.name!))
      .filter((r) => r[3] !== null)
      .map((r) => [r[2], r[3], r[4]]),
    [
      [400000, 'CN Sài Gòn', null],
      [600000, 'CN Hà Nội', 'DA Một'],
    ],
    "the return: cost of sales back to each line's centre"
  );
  const plain = fyo.doc.getNewDoc('Shipment', {
    party: 'KH Phân Bổ',
    date: day('02-10'),
  });
  await plain.append('items', {
    item: STOCK,
    location: LOC,
    quantity: 1,
    costCenter: null,
  });
  await plain.sync();
  await (plain.items as Doc[])[0].set('costCenter', null);
  await plain.sync();
  t.equal(
    (plain.items as Doc[])[0].costCenter ?? null,
    'CN Sài Gòn',
    "a line left empty takes the item's default again (to post unassigned, clear the item's)"
  );
});

test("a stock movement: an expense line carries its centre and project; the default adjustment account (1381, a balance-sheet account) and stock in hand don't", async (t) => {
  const m = fyo.doc.getNewDoc('StockMovement', {
    movementType: 'MaterialIssue',
    date: day('02-11'),
  });
  await m.append('items', {
    item: STOCK,
    fromLocation: LOC,
    quantity: 1,
    rate: 200000,
    account: acc('811'),
    project: 'DA Một',
  });
  await m.append('items', {
    item: STOCK,
    fromLocation: LOC,
    quantity: 1,
    rate: 200000,
    project: 'DA Một',
  });
  await m.sync();
  await m.submit();
  const carried = (await rowsOf(m.name!)).filter(
    (r) => r[3] !== null || r[4] !== null
  );
  t.deepEqual(
    carried,
    [[acc('811'), 200000, 0, 'CN Sài Gòn', 'DA Một']],
    "only the 811 row carries them: CN Sài Gòn (the item's default) and DA Một"
  );
  t.equal(
    (await rowsOf(m.name!)).length,
    3,
    'three rows: 811, the default adjustment account and stock in hand'
  );
});

test("documents made from an order take its lines' centre and project", async (t) => {
  const so = fyo.doc.getNewDoc('SalesOrder', {
    party: 'KH Phân Bổ',
    date: day('03-01'),
  });
  await so.append('items', {
    item: STOCK,
    transferQuantity: 2,
    rate: fyo.pesa(300000),
    costCenter: 'CN Hà Nội',
    project: 'DA Một',
  });
  await so.sync();
  const ref = { schemaName: 'SalesOrder', name: so.name! } as Any;
  await confirmOrder(fyo, { ...ref, by: 'dims-test', reason: 'thử' });
  const inv = await draftInvoiceFromOrder(fyo, { ...ref, date: '2026-03-02' });
  const shp = await draftStockTransferFromOrder(fyo, {
    ...ref,
    date: '2026-03-02',
    location: LOC,
  });
  const lineOf = async (schema: string, name: string) =>
    (
      (await fyo.db.getAllRaw(`${schema}Item`, {
        fields: ['costCenter', 'project'],
        filters: { parent: name },
      })) as Any[]
    ).map((r) => [r.costCenter ?? null, r.project ?? null]);
  t.deepEqual(
    [
      await lineOf('SalesInvoice', inv.name),
      await lineOf('Shipment', shp.name),
    ],
    [[['CN Hà Nội', 'DA Một']], [['CN Hà Nội', 'DA Một']]],
    "the invoice's and the shipment's lines: CN Hà Nội, DA Một"
  );
});

/** Net Dr − Cr per account, centre and project over the given documents. */
async function netByDimension(names: string[]) {
  const net = new Map<string, number>();
  for (const name of names) {
    for (const r of await rowsOf(name)) {
      const k = `${String(r[0])}|${String(r[3])}|${String(r[4])}`;
      net.set(k, (net.get(k) ?? 0) + Number(r[1]) - Number(r[2]));
    }
  }
  return net;
}

test("verifier-2 r75: a credit note's goods return carries the shipment line's centre and project, not the item's default; each nets to zero", async (t) => {
  const inv = await invoice('SalesInvoice', '04-01', [
    {
      item: STOCK,
      quantity: 2,
      rate: 300000,
      costCenter: 'CN Hà Nội',
      project: 'DA Một',
    },
  ]);
  const shp = await draftStockTransferFromInvoice(fyo, {
    invoiceType: 'SalesInvoice',
    invoice: inv.name!,
    date: '2026-04-01',
    location: LOC,
  });
  const s = await fyo.doc.getDoc('Shipment', shp.name, {
    skipDocumentCache: true,
  });
  await s.submit();
  const credit = (withReturnReason(await (inv as Any).getReturnDoc())) as Any;
  credit.date = day('04-02');
  await credit.runFormulas();
  await credit.sync();
  await credit.submit();
  const out = await draftStockReturnForInvoiceReturn(fyo, {
    invoiceType: 'SalesInvoice',
    creditNote: credit.name!,
  });
  const back = await fyo.doc.getDoc('Shipment', out.drafts[0].name, {
    skipDocumentCache: true,
  });
  t.deepEqual(
    (back.items as Doc[]).map((r) => [r.costCenter ?? null, r.project ?? null]),
    [['CN Hà Nội', 'DA Một']],
    "the goods' return line: CN Hà Nội, DA Một (the item's default is CN Sài Gòn)"
  );
  await back.submit();
  const net = await netByDimension([
    inv.name!,
    s.name!,
    credit.name!,
    back.name!,
  ]);
  t.ok(
    [...net.values()].every((v) => v === 0) &&
      [...net.keys()].some((k) => k.includes('CN Hà Nội|DA Một')),
    `invoice, shipment, credit note and goods' return: every account, centre and project nets to zero (${
      [...net.entries()]
        .filter(([, v]) => v !== 0)
        .map(([k, v]) => `${k} ${v}`)
        .join('; ') || 'all zero'
    })`
  );
});

test('verifier-2 r76: one item on two lines (CN Hà Nội, CN Sài Gòn), only the Hà Nội line credited: its goods go back against the Hà Nội shipment line', async (t) => {
  const inv = await invoice('SalesInvoice', '04-06', [
    { item: STOCK, quantity: 1, rate: 300000, costCenter: 'CN Hà Nội' },
    { item: STOCK, quantity: 1, rate: 300000, costCenter: 'CN Sài Gòn' },
  ]);
  const shp = await draftStockTransferFromInvoice(fyo, {
    invoiceType: 'SalesInvoice',
    invoice: inv.name!,
    date: '2026-04-06',
    location: LOC,
  });
  const s = await fyo.doc.getDoc('Shipment', shp.name, {
    skipDocumentCache: true,
  });
  t.deepEqual(
    (s.items as Doc[]).map((r) => [r.quantity, r.costCenter ?? null]),
    [
      [1, 'CN Hà Nội'],
      [1, 'CN Sài Gòn'],
    ],
    'the shipment carries both lines'
  );
  await s.submit();
  const credit = (withReturnReason(await (inv as Any).getReturnDoc())) as Any;
  credit.remove('items', 1);
  credit.date = day('04-07');
  await credit.runFormulas();
  await credit.sync();
  t.deepEqual(
    (credit.items as Doc[]).map((r) => [r.quantity, r.costCenter ?? null]),
    [[-1, 'CN Hà Nội']],
    'the credit note: the Hà Nội line only'
  );
  await credit.submit();
  const out = await draftStockReturnForInvoiceReturn(fyo, {
    invoiceType: 'SalesInvoice',
    creditNote: credit.name!,
  });
  const back = await fyo.doc.getDoc('Shipment', out.drafts[0].name, {
    skipDocumentCache: true,
  });
  t.deepEqual(
    (back.items as Doc[]).map((r) => [r.quantity, r.costCenter ?? null]),
    [[-1, 'CN Hà Nội']],
    "its goods' return: against the shipment's Hà Nội line, not its last line"
  );
  await back.submit();
  const net = await netByDimension([
    inv.name!,
    s.name!,
    credit.name!,
    back.name!,
  ]);
  const at = (n: string, c: string) => net.get(`${acc(n)}|${c}|null`) ?? 0;
  t.deepEqual(
    [
      [at('5111', 'CN Hà Nội'), at('632', 'CN Hà Nội')],
      [at('5111', 'CN Sài Gòn'), at('632', 'CN Sài Gòn')],
    ],
    [
      [0, 0],
      [-300000, 200000],
    ],
    'CN Hà Nội: revenue and cost of sales both 0; CN Sài Gòn keeps its sale (300,000) and its cost (200,000)'
  );
});

test("verifier-2 r77 note 1: no shipment line has the note line's dimensions (its centre changed after posting, as stored before lead r71's (i)): the item's other line is taken", async (t) => {
  const inv = await invoice('SalesInvoice', '04-08', [
    { item: STOCK, quantity: 1, rate: 300000, costCenter: 'CN Hà Nội' },
  ]);
  const shp = await draftStockTransferFromInvoice(fyo, {
    invoiceType: 'SalesInvoice',
    invoice: inv.name!,
    date: '2026-04-08',
    location: LOC,
  });
  const s = await fyo.doc.getDoc('Shipment', shp.name, {
    skipDocumentCache: true,
  });
  await s.submit();
  // lead core-task r71 (i): a shipment made from the invoice can no longer
  // be posted on a centre its invoice line doesn't have; one posted before
  // that rule is the case here, its line's centre moved as stored.
  await fyo.db.update('ShipmentItem', {
    name: (s.items as Doc[])[0].name!,
    costCenter: 'CN Sài Gòn',
  });
  const credit = (withReturnReason(await (inv as Any).getReturnDoc())) as Any;
  credit.date = day('04-09');
  await credit.runFormulas();
  await credit.sync();
  await credit.submit();
  const out = await draftStockReturnForInvoiceReturn(fyo, {
    invoiceType: 'SalesInvoice',
    creditNote: credit.name!,
  });
  t.deepEqual(
    [
      out.drafts.map((d) => [d.returnAgainst, d.lines.map((l) => l.quantity)]),
      out.notReturned,
    ],
    [[[s.name, [-1]]], []],
    'the Hà Nội note line goes back against the Sài Gòn shipment line: 1 drafted, nothing unreturned'
  );
});

test("verifier-2 r77 note 2: a note's earlier return comes off its own line's dimensions: the redraft takes Sài Gòn, not Hà Nội", async (t) => {
  // Sold 1 Sài Gòn and 2 Hà Nội; shipped 2 Hà Nội (S1), then 1 Sài Gòn (S2);
  // credited 1 of each.
  const inv = await invoice('SalesInvoice', '04-10', [
    { item: STOCK, quantity: 1, rate: 300000, costCenter: 'CN Sài Gòn' },
    { item: STOCK, quantity: 2, rate: 300000, costCenter: 'CN Hà Nội' },
  ]);
  const ship = async (date: string, quantity: number, costCenter: string) => {
    const doc = fyo.doc.getNewDoc('Shipment', {
      party: 'KH Phân Bổ',
      date: day(date),
      backReference: inv.name,
    });
    await doc.append('items', {
      item: STOCK,
      location: LOC,
      quantity,
      costCenter,
    } as Any);
    await doc.sync();
    await doc.submit();
    return doc.name!;
  };
  const s1 = await ship('04-10', 2, 'CN Hà Nội');
  const s2 = await ship('04-11', 1, 'CN Sài Gòn');
  const credit = (withReturnReason(await (inv as Any).getReturnDoc())) as Any;
  await (credit.items as Doc[])[1].set('quantity', -1);
  credit.date = day('04-12');
  await credit.runFormulas();
  await credit.sync();
  t.deepEqual(
    (credit.items as Doc[]).map((r) => [r.quantity, r.costCenter ?? null]),
    [
      [-1, 'CN Sài Gòn'],
      [-1, 'CN Hà Nội'],
    ],
    'the credit note: 1 Sài Gòn, 1 Hà Nội'
  );
  await credit.submit();
  const ask = () =>
    draftStockReturnForInvoiceReturn(fyo, {
      invoiceType: 'SalesInvoice',
      creditNote: credit.name!,
    });
  const first = await ask();
  const lines = (d: Any) =>
    d.drafts.map((x: Any) => [
      x.returnAgainst,
      x.lines.map((l: Any) => l.quantity),
    ]);
  t.deepEqual(
    lines(first),
    [
      [s2, [-1]],
      [s1, [-1]],
    ],
    '1 against S2 (Sài Gòn), 1 against S1 (Hà Nội)'
  );
  // Keep the Hà Nội return; discard the Sài Gòn one; draft again.
  await (
    await fyo.doc.getDoc('Shipment', first.drafts[0].name, {
      skipDocumentCache: true,
    })
  ).delete();
  const again = await ask();
  t.deepEqual(
    lines(again),
    [[s2, [-1]]],
    'the redraft: against S2, the Sài Gòn line (the kept return was Hà Nội)'
  );
});

test("a return of a line posted without dimensions stays without them after its item gains a default (a shipment's, an invoice's)", async (t) => {
  const plain = 'Hàng Chưa Gán';
  await fyo.doc
    .getNewDoc('Item', {
      name: plain,
      rate: 50000,
      for: 'Both',
      trackItem: true,
      incomeAccount: acc('5111'),
    })
    .sync();
  const pr = fyo.doc.getNewDoc('PurchaseReceipt', {
    party: 'NCC Phân Bổ',
    date: day('04-03'),
  });
  await pr.append('items', {
    item: plain,
    location: LOC,
    quantity: 5,
    rate: 30000,
  });
  await pr.sync();
  await pr.submit();
  const s = fyo.doc.getNewDoc('Shipment', {
    party: 'KH Phân Bổ',
    date: day('04-04'),
  });
  await s.append('items', { item: plain, location: LOC, quantity: 2 });
  await s.sync();
  await s.submit();
  const inv = await invoice('SalesInvoice', '04-04', [
    { item: plain, quantity: 2, rate: 50000 },
  ]);
  await (
    await fyo.doc.getDoc('Item', plain)
  ).setAndSync('defaultCostCenter', 'CN Hà Nội');
  const sBack = (withReturnReason(await (s as Any).getReturnDoc())) as Any;
  await sBack.set('date', day('04-05'));
  await sBack.sync();
  const iBack = (withReturnReason(await (inv as Any).getReturnDoc())) as Any;
  iBack.date = day('04-05');
  await iBack.runFormulas();
  await iBack.sync();
  t.deepEqual(
    [
      (sBack.items as Doc[]).map((r) => r.costCenter ?? null),
      (iBack.items as Doc[]).map((r) => r.costCenter ?? null),
    ],
    [[null], [null]],
    "the shipment's return and the credit note: no cost centre (the item's new default isn't taken)"
  );
  await sBack.submit();
  await iBack.submit();
  const net = await netByDimension([
    s.name!,
    sBack.name!,
    inv.name!,
    iBack.name!,
  ]);
  t.ok(
    [...net.values()].every((v) => v === 0),
    'each nets to zero, unassigned'
  );
});

test("core-dev's core r66 (lead r78): a default that appears after a document posts is never written into it, on a re-save of the same instance or by a payment", async (t) => {
  // Two invoices posted with no centre on 5113 (no default yet).
  const a = await invoice('SalesInvoice', '04-22', [
    { item: SERVICE, quantity: 1, rate: 2000 },
  ]);
  const b = await invoice('SalesInvoice', '04-22', [
    { item: SERVICE, quantity: 1, rate: 3000 },
  ]);
  const before = [await rowsOf(a.name!), await rowsOf(b.name!)];
  // Then 5113 gains a default.
  await (
    await fyo.doc.getDoc('Account', acc('5113'))
  ).setAndSync('defaultCostCenter', 'CN Hà Nội');
  const storedLine = async (name: string) =>
    (
      (await fyo.db.getAllRaw('SalesInvoiceItem', {
        fields: ['costCenter'],
        filters: { parent: name },
      })) as Any[]
    ).map((r) => r.costCenter ?? null);
  try {
    // (a) A set and a re-save on the same posted instance.
    await a.set('terms', 'Thanh toán trong 30 ngày');
    await a.sync();
    t.deepEqual(
      [await storedLine(a.name!), (a.items as Doc[])[0].costCenter ?? null],
      [[null], null],
      'a set and a re-save of the posted invoice: its line still has no centre, stored or in memory'
    );
    // (b) A payment in full: its afterSubmit writes the outstanding amount
    // back through the same cached instance.
    t.equal(
      await fyo.doc.getDoc('SalesInvoice', b.name!),
      b,
      "the payment's afterSubmit gets this same cached instance"
    );
    const payment = (b as Any).getPayment() as Doc;
    await payment.set('date', day('04-23'));
    if (!payment.paymentAccount) {
      await payment.set('paymentAccount', acc('1111'));
    }
    await payment.sync();
    await payment.submit();
    t.deepEqual(
      [
        await storedLine(b.name!),
        Number(
          (
            (await fyo.db.get('SalesInvoice', b.name!, [
              'outstandingAmount',
            ])) as Any
          ).outstandingAmount
        ),
      ],
      [[null], 0],
      'paid in full: outstanding 0, and its line still has no centre'
    );
    t.deepEqual(
      [await rowsOf(a.name!), await rowsOf(b.name!)],
      before,
      'both ledgers are as posted (no centre on any row)'
    );
  } finally {
    await (
      await fyo.doc.getDoc('Account', acc('5113'))
    ).setAndSync('defaultCostCenter', null);
  }
});

test('verifier-2 r84: one instance saved, submitted, its centre disabled, then cancelled: not judged again, and it nets to zero', async (t) => {
  // The same Doc instance throughout, so the guard's per-save answer is
  // what decides: a stale "draft" answer would refuse the cancel.
  const inv = await invoice(
    'SalesInvoice',
    '04-21',
    [{ item: SERVICE, quantity: 1, rate: 5000, costCenter: 'CN Cũ' }],
    false
  );
  await inv.submit();
  await (
    await fyo.doc.getDoc(ModelNameEnum.CostCenter, 'CN Cũ')
  ).setAndSync('disabled', true);
  t.equal(
    await refusal(() => inv.cancel()),
    'saved',
    'the same instance cancels with CN Cũ disabled'
  );
  const net = await netByDimension([inv.name!]);
  t.ok(
    [...net.values()].every((v) => v === 0) &&
      [...net.keys()].some((k) => k.includes('|CN Cũ|')),
    'every account and centre nets to zero, CN Cũ included'
  );
  await (
    await fyo.doc.getDoc(ModelNameEnum.CostCenter, 'CN Cũ')
  ).setAndSync('disabled', false);
});

test("lead r80 (verifier-2 r90): an order's lines are checked without reading a `submitted` it doesn't have", async (t) => {
  const so = fyo.doc.getNewDoc('SalesOrder', {
    party: 'KH Phân Bổ',
    date: day('04-24'),
  });
  await so.append('items', {
    item: STOCK,
    transferQuantity: 1,
    rate: fyo.pesa(300000),
    costCenter: 'CN Hà Nội',
    project: 'DA Một',
  });
  await so.sync();
  t.equal(
    await refusal(() => assertLineDimensions(so)),
    'saved',
    'a stored order with a valid centre and project: no refusal (and no database error)'
  );
  await so.append('items', {
    item: STOCK,
    transferQuantity: 1,
    rate: fyo.pesa(300000),
    project: 'DA Đóng',
  });
  let parts: unknown[] = [];
  try {
    await assertLineDimensions(so);
  } catch (e) {
    const x = e as Any;
    parts = [x.code, x.table, x.line, x.field];
  }
  t.deepEqual(
    parts,
    ['PROJECT_CLOSED', 'items', 1, 'project'],
    'a closed project on its second line: PROJECT_CLOSED on items[1].project'
  );
});

test('lead core2-task r85 (verifier-2 r44 note 2): a leaf on any line or ledger row stays a leaf; an unused one becomes a group; a group with children stays one', async (t) => {
  const leaf = async (name: string) =>
    fyo.doc
      .getNewDoc(ModelNameEnum.CostCenter, {
        name,
        parentCostCenter: 'Toàn Công Ty',
      })
      .sync();
  const toGroup = (name: string, isGroup = true) =>
    refusal(async () =>
      (
        await fyo.doc.getDoc(ModelNameEnum.CostCenter, name, {
          skipDocumentCache: true,
        })
      ).setAndSync('isGroup', isGroup)
    );
  const stored = async (name: string) =>
    Number(
      (
        (await fyo.db.getAllRaw(ModelNameEnum.CostCenter, {
          fields: ['isGroup'],
          filters: { name },
        })) as Any[]
      )[0].isGroup
    );

  // A posted invoice line (and so its income row).
  await leaf('CN Đã Ghi');
  const inv = await invoice('SalesInvoice', '04-25', [
    { item: SERVICE, quantity: 1, rate: 100000, costCenter: 'CN Đã Ghi' },
  ]);
  const posted = await toGroup('CN Đã Ghi');
  t.equal(
    posted,
    `Cost centre CN Đã Ghi is used on 1 line (SalesInvoice ${inv.name} (posted)) and 1 ledger row, so it stays a leaf: as a group, they would read as the group's own. Add a new group with new cost centres under it instead, and disable CN Đã Ghi (disabled) to retire it.`,
    'a posted line: refused, naming the line, its document and the ledger row'
  );
  t.equal(await stored('CN Đã Ghi'), 0, 'it stays a leaf');

  // Only a ledger row: the posted line's centre moved in storage.
  await leaf('CN Sổ Cái');
  const only = await invoice('SalesInvoice', '04-25', [
    { item: SERVICE, quantity: 1, rate: 100000, costCenter: 'CN Sổ Cái' },
  ]);
  await fyo.db.update('SalesInvoiceItem', {
    name: ((only as Any).items[0] as Any).name,
    costCenter: null,
  });
  const ledgerOnly = await toGroup('CN Sổ Cái');
  t.ok(
    ledgerOnly.startsWith(
      'Cost centre CN Sổ Cái is used on 1 ledger row, so it stays a leaf'
    ),
    `a ledger row with no line: refused, naming the row (${ledgerOnly.slice(
      0,
      80
    )}…)`
  );
  t.equal(await stored('CN Sổ Cái'), 0, 'it stays a leaf');

  // A draft's line, and an order's: each would be refused at its next save.
  await leaf('CN Nháp');
  const draft = await journal(
    '04-25',
    [dr('6422', 50000, { costCenter: 'CN Nháp' }), cr('1111', 50000)],
    false
  );
  t.ok(
    (await toGroup('CN Nháp')).includes(
      `1 line (JournalEntry ${draft.name} (draft))`
    ),
    'a draft journal line: refused'
  );
  await leaf('CN Đơn Hàng');
  const so = fyo.doc.getNewDoc('SalesOrder', {
    party: 'KH Phân Bổ',
    date: day('04-25'),
  });
  await so.append('items', {
    item: STOCK,
    transferQuantity: 1,
    rate: fyo.pesa(300000),
    costCenter: 'CN Đơn Hàng',
  });
  await so.sync();
  t.ok(
    (await toGroup('CN Đơn Hàng')).includes(
      `1 line (SalesOrder ${so.name} (draft))`
    ),
    "an order's line: refused"
  );

  // Unused: it becomes a group, and takes a centre under it.
  await leaf('CN Trống');
  t.equal(await toGroup('CN Trống'), 'saved', 'an unused leaf becomes a group');
  t.equal(await stored('CN Trống'), 1, 'stored as a group');
  await fyo.doc
    .getNewDoc(ModelNameEnum.CostCenter, {
      name: 'CN Trống Con',
      parentCostCenter: 'CN Trống',
    })
    .sync();

  // A group with children stays one.
  t.equal(
    await toGroup('CN Trống', false),
    'Cost centre CN Trống has cost centres under it (CN Trống Con), so it stays a group.',
    'a group with a centre under it: refused as a leaf'
  );
  t.equal(await stored('CN Trống'), 1, 'it stays a group');
});

/** A refusal's code and where it points, or 'saved'. */
async function refusedAt(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    const x = e as Any;
    return [x.code ?? x.name, x.table ?? null, x.line ?? null, x.field ?? null];
  }
  return 'saved';
}
const centreOf = async (name: string, isGroup = true) =>
  (
    await fyo.doc.getDoc(ModelNameEnum.CostCenter, name, {
      skipDocumentCache: true,
    })
  ).setAndSync('isGroup', isGroup);
const newLeaf = (name: string) =>
  fyo.doc
    .getNewDoc(ModelNameEnum.CostCenter, {
      name,
      parentCostCenter: 'Toàn Công Ty',
    })
    .sync();
async function saveQuote(lines: Record<string, unknown>[]) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesQuote, {
    party: 'KH Phân Bổ',
    date: day('04-26'),
    account: acc('131'),
  });
  await doc.set('party', 'KH Phân Bổ');
  for (const l of lines) await doc.append('items', { ...l } as Any);
  await doc.sync();
  return doc;
}
async function newOrder(
  schemaName: string,
  lines: Record<string, unknown>[]
): Promise<Doc> {
  const doc = fyo.doc.getNewDoc(schemaName, {
    party:
      schemaName === ModelNameEnum.SalesOrder ? 'KH Phân Bổ' : 'NCC Phân Bổ',
    date: day('04-26'),
  });
  for (const l of lines)
    await doc.append('items', {
      item: SERVICE,
      transferQuantity: 1,
      rate: fyo.pesa(100000),
      ...l,
    } as Any);
  return doc;
}

test('lead core2-task r86 item 1: a quote line counts as a use: a quote-only centre stays a leaf and is not deleted; five documents named, then a count', async (t) => {
  await newLeaf('CN Báo Giá');
  const q = await saveQuote([
    { item: SERVICE, quantity: 1, rate: 100000, costCenter: 'CN Báo Giá' },
  ]);
  const asGroup = await refusal(() => centreOf('CN Báo Giá'));
  t.ok(
    asGroup.startsWith(
      `Cost centre CN Báo Giá is used on 1 line (SalesQuote ${q.name} (draft)), so it stays a leaf`
    ),
    `a draft quote's line: made a group, refused (${asGroup.slice(0, 90)}…)`
  );
  const del = await refusal(async () =>
    (
      await fyo.doc.getDoc(ModelNameEnum.CostCenter, 'CN Báo Giá', {
        skipDocumentCache: true,
      })
    ).delete()
  );
  t.ok(
    del.startsWith('DIMENSION_IN_USE') &&
      del.includes(`SalesQuote ${q.name} (draft)`),
    `deleted: refused, naming the quote (${del.slice(0, 90)}…)`
  );
  await q.submit();
  t.ok(
    (await refusal(() => centreOf('CN Báo Giá'))).includes(
      `SalesQuote ${q.name} (submitted)`
    ),
    'a submitted quote reads as submitted, not posted'
  );

  // verifier-2 r88 probe c: seven drafts, five named.
  await newLeaf('CN Bảy');
  for (let i = 0; i < 7; i++)
    await invoice(
      'SalesInvoice',
      '04-26',
      [{ item: SERVICE, quantity: 1, rate: 100000, costCenter: 'CN Bảy' }],
      false
    );
  const seven = await refusal(() => centreOf('CN Bảy'));
  t.ok(
    seven.startsWith('Cost centre CN Bảy is used on 7 lines (') &&
      seven.includes(', and 2 more documents), so it stays a leaf') &&
      (seven.match(/SalesInvoice \S+ \(draft\)/g) ?? []).length === 5,
    `seven drafts: five named, "and 2 more documents" (${seven.slice(0, 60)}…)`
  );
});

test('lead core2-task r86 item 2: an order or quote line on a group, disabled or unknown centre (or unknown project) is refused at save, naming the line', async (t) => {
  for (const schemaName of [
    ModelNameEnum.SalesOrder,
    ModelNameEnum.PurchaseOrder,
  ]) {
    t.deepEqual(
      await refusedAt(async () =>
        (
          await newOrder(schemaName, [{}, { costCenter: 'Toàn Công Ty' }])
        ).sync()
      ),
      ['COST_CENTER_GROUP', 'items', 1, 'costCenter'],
      `${schemaName}: a group centre on line 2, refused on items[1].costCenter`
    );
    t.deepEqual(
      await refusedAt(async () =>
        (await newOrder(schemaName, [{ costCenter: 'CN Tắt' }])).sync()
      ),
      ['COST_CENTER_DISABLED', 'items', 0, 'costCenter'],
      `${schemaName}: a disabled centre, refused`
    );
  }
  t.deepEqual(
    await refusedAt(async () =>
      (
        await newOrder(ModelNameEnum.SalesOrder, [
          { costCenter: 'CN Không Có' },
        ])
      ).sync()
    ),
    ['COST_CENTER_UNKNOWN', 'items', 0, 'costCenter'],
    'an unknown centre: refused in words, not by the database'
  );
  t.deepEqual(
    await refusedAt(async () =>
      (
        await newOrder(ModelNameEnum.SalesOrder, [{ project: 'DA Không Có' }])
      ).sync()
    ),
    ['PROJECT_UNKNOWN', 'items', 0, 'project'],
    'an unknown project: refused in words'
  );
  t.deepEqual(
    await refusedAt(() =>
      saveQuote([
        {
          item: SERVICE,
          quantity: 1,
          rate: 100000,
          costCenter: 'Toàn Công Ty',
        },
      ])
    ),
    ['COST_CENTER_GROUP', 'items', 0, 'costCenter'],
    'a quote: a group centre refused'
  );
  t.deepEqual(
    await refusedAt(() =>
      saveQuote([
        { item: SERVICE, quantity: 1, rate: 100000, costCenter: 'CN Tắt' },
      ])
    ),
    ['COST_CENTER_DISABLED', 'items', 0, 'costCenter'],
    'a quote: a disabled centre refused'
  );
  t.equal(
    await refusal(async () =>
      (
        await newOrder(ModelNameEnum.SalesOrder, [{ costCenter: 'CN Hà Nội' }])
      ).sync()
    ),
    'saved',
    'an enabled leaf: saved'
  );
});

test('lead core2-task r86 item 2: an order or quote saved before on a centre since disabled or made a group still opens, confirms, closes and cancels; a changed or new line on it is refused', async (t) => {
  // Disabled since: the real path.
  await newLeaf('CN Sẽ Tắt');
  const so = await newOrder(ModelNameEnum.SalesOrder, [
    { costCenter: 'CN Sẽ Tắt' },
  ]);
  await so.sync();
  await (
    await fyo.doc.getDoc(ModelNameEnum.CostCenter, 'CN Sẽ Tắt', {
      skipDocumentCache: true,
    })
  ).setAndSync('disabled', true);
  const ref = { schemaName: ModelNameEnum.SalesOrder, name: so.name! } as Any;
  const open = await fyo.doc.getDoc(ModelNameEnum.SalesOrder, so.name!, {
    skipDocumentCache: true,
  });
  t.equal(
    (open as Any).items[0].costCenter,
    'CN Sẽ Tắt',
    'it opens, its line on the disabled centre'
  );
  await (open as Any).items[0].set('transferQuantity', 2);
  t.equal(
    await refusal(() => open.sync()),
    'saved',
    "another field of that line changed: saved (its centre isn't judged again)"
  );
  await open.append('items', {
    item: SERVICE,
    transferQuantity: 1,
    rate: fyo.pesa(100000),
    costCenter: 'CN Sẽ Tắt',
  } as Any);
  t.deepEqual(
    await refusedAt(() => open.sync()),
    ['COST_CENTER_DISABLED', 'items', 1, 'costCenter'],
    'a new line on it: refused'
  );
  t.equal(
    await refusal(() =>
      confirmOrder(fyo, { ...ref, by: 'dims-test', reason: 'thử' })
    ),
    'saved',
    'it confirms'
  );
  t.equal(
    await refusal(() =>
      closeOrder(fyo, { ...ref, by: 'dims-test', reason: 'thử' })
    ),
    'saved',
    'it closes'
  );

  // A group since: stored as before r85 (the line on a centre then made a
  // group), by a raw write.
  const so2 = await newOrder(ModelNameEnum.SalesOrder, [
    { costCenter: 'CN Hà Nội' },
  ]);
  await so2.sync();
  await fyo.db.update('SalesOrderItem', {
    name: (so2 as Any).items[0].name,
    costCenter: 'Toàn Công Ty',
  });
  const open2 = await fyo.doc.getDoc(ModelNameEnum.SalesOrder, so2.name!, {
    skipDocumentCache: true,
  });
  t.equal(
    (open2 as Any).items[0].costCenter,
    'Toàn Công Ty',
    'one stored on a group opens'
  );
  await (open2 as Any).items[0].set('costCenter', 'Cả Nước');
  t.deepEqual(
    (await refusedAt(() => open2.sync()))[0],
    'COST_CENTER_UNKNOWN',
    "that line's centre changed (to a name that isn't one): judged"
  );
  const open3 = await fyo.doc.getDoc(ModelNameEnum.SalesOrder, so2.name!, {
    skipDocumentCache: true,
  });
  await (open3 as Any).items[0].set('project', 'DA Một');
  t.deepEqual(
    await refusedAt(() => open3.sync()),
    ['COST_CENTER_GROUP', 'items', 0, 'costCenter'],
    "that line's project changed: the line is judged again, its group refused"
  );
  t.equal(
    await refusal(() =>
      cancelOrder(fyo, {
        schemaName: ModelNameEnum.SalesOrder,
        name: so2.name!,
        by: 'dims-test',
        reason: 'thử',
      })
    ),
    'saved',
    'it cancels'
  );

  const q = await saveQuote([
    { item: SERVICE, quantity: 1, rate: 100000, costCenter: 'CN Hà Nội' },
  ]);
  await fyo.db.update('SalesQuoteItem', {
    name: (q as Any).items[0].name,
    costCenter: 'Toàn Công Ty',
  });
  const oq = await fyo.doc.getDoc(ModelNameEnum.SalesQuote, q.name!, {
    skipDocumentCache: true,
  });
  await (oq as Any).items[0].set('quantity', 2);
  t.equal(
    await refusal(() => oq.sync()),
    'saved',
    'a quote stored on a group: opens and saves with its line unchanged'
  );
  t.equal(await refusal(() => oq.submit()), 'saved', 'and submits');
});

test("lead core2-task r86b: an item's or account's default centre, set or changed, is an enabled leaf; one stored before on a group still saves unchanged; a default doesn't block leaf → group", async (t) => {
  const codeOf = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      return `${String((e as Any).code)}: ${(e as Error).message}`;
    }
    return 'saved';
  };
  const item = (name: string, defaultCostCenter: string) =>
    fyo.doc
      .getNewDoc('Item', {
        name,
        rate: 100000,
        for: 'Both',
        itemType: 'Service',
        incomeAccount: acc('5113'),
        defaultCostCenter,
      })
      .sync();
  t.equal(
    await codeOf(() => item('DV Nhóm', 'Toàn Công Ty')),
    'DEFAULT_COST_CENTER_GROUP: Item DV Nhóm: its default cost centre (defaultCostCenter) Toàn Công Ty is a group; a default takes a cost centre under it.',
    'a new item on a group: refused, naming the field'
  );
  t.ok(
    (await codeOf(() => item('DV Tắt', 'CN Tắt'))).startsWith(
      'DEFAULT_COST_CENTER_DISABLED: Item DV Tắt: its default cost centre (defaultCostCenter) CN Tắt is disabled'
    ),
    'a new item on a disabled centre: refused'
  );
  t.ok(
    (await codeOf(() => item('DV Lạ', 'CN Không Có'))).startsWith(
      'DEFAULT_COST_CENTER_UNKNOWN:'
    ),
    'an unknown centre: refused in words'
  );
  const account = await fyo.doc.getDoc('Account', acc('6422'), {
    skipDocumentCache: true,
  });
  t.ok(
    (
      await codeOf(() =>
        account.setAndSync('defaultCostCenter', 'Toàn Công Ty')
      )
    ).startsWith('DEFAULT_COST_CENTER_GROUP: Account'),
    "an account's default set to a group: refused"
  );

  // Decision 3: a default doesn't block leaf → group; the item still saves.
  await item('DV Mặc Định', 'CN Hà Nội');
  await fyo.doc
    .getNewDoc(ModelNameEnum.CostCenter, {
      name: 'CN Chỉ Mặc Định',
      parentCostCenter: 'Toàn Công Ty',
    })
    .sync();
  await (
    await fyo.doc.getDoc('Item', 'DV Mặc Định', { skipDocumentCache: true })
  ).setAndSync('defaultCostCenter', 'CN Chỉ Mặc Định');
  t.equal(
    await codeOf(async () =>
      (
        await fyo.doc.getDoc(ModelNameEnum.CostCenter, 'CN Chỉ Mặc Định', {
          skipDocumentCache: true,
        })
      ).setAndSync('isGroup', true)
    ),
    'saved',
    "a leaf that is only an item's default becomes a group"
  );
  const old = await fyo.doc.getDoc('Item', 'DV Mặc Định', {
    skipDocumentCache: true,
  });
  t.equal(
    old.defaultCostCenter,
    'CN Chỉ Mặc Định',
    'the item opens, its default now a group'
  );
  t.equal(
    await codeOf(() => old.setAndSync('rate', fyo.pesa(120000))),
    'saved',
    'another field changed: saved (its default not judged again)'
  );
  t.ok(
    (
      await codeOf(() => old.setAndSync('defaultCostCenter', 'Toàn Công Ty'))
    ).startsWith('DEFAULT_COST_CENTER_GROUP'),
    'its default changed to another group: refused'
  );
  const again = await fyo.doc.getDoc('Item', 'DV Mặc Định', {
    skipDocumentCache: true,
  });
  t.equal(
    await codeOf(() => again.setAndSync('defaultCostCenter', 'CN Sài Gòn')),
    'saved',
    'changed to an enabled leaf: saved'
  );
});

test('deleting a centre or project in use: refused in words, naming each use; an unused one is deleted', async (t) => {
  const del = (schema: string, name: string) =>
    refusal(async () =>
      (await fyo.doc.getDoc(schema, name, { skipDocumentCache: true })).delete()
    );
  // CN Hà Nội: posted invoice lines and ledger rows, draft lines, 6421's
  // default. Toàn Công Ty: centres under it. CN Sài Gòn: an item's default.
  const hn = await del(ModelNameEnum.CostCenter, 'CN Hà Nội');
  const inUse = await (async () => {
    try {
      await (
        await fyo.doc.getDoc(ModelNameEnum.CostCenter, 'CN Hà Nội', {
          skipDocumentCache: true,
        })
      ).delete();
    } catch (e) {
      const x = e as Any;
      return [x.code, x.table ?? null, x.line ?? null, x.field ?? null];
    }
    return 'deleted';
  })();
  t.deepEqual(
    inUse,
    ['DIMENSION_IN_USE', null, null, null],
    'a delete refusal names no line or field'
  );
  t.ok(
    hn.startsWith('DIMENSION_IN_USE') &&
      /SalesInvoice \S+ \(posted\)/.test(hn) &&
      /JournalEntry \S+ \(draft\)/.test(hn) &&
      /\d+ ledger rows/.test(hn) &&
      hn.includes(`Account ${acc('6421')}'s default`) &&
      hn.includes('disable it (disabled) to retire it'),
    `CN Hà Nội: posted and draft documents, ledger rows, an account's default (${hn.slice(
      0,
      160
    )}…)`
  );
  const group = await del(ModelNameEnum.CostCenter, 'Toàn Công Ty');
  t.ok(
    group.startsWith('DIMENSION_IN_USE') &&
      group.includes('cost centre CN Hà Nội under it'),
    `Toàn Công Ty: the centres under it (${group.slice(0, 120)}…)`
  );
  const sg = await del(ModelNameEnum.CostCenter, 'CN Sài Gòn');
  t.ok(
    sg.includes(`Item ${STOCK}'s default`),
    `CN Sài Gòn: an item's default (${sg.slice(0, 120)}…)`
  );
  const project = await del(ModelNameEnum.Project, 'DA Một');
  t.ok(
    project.startsWith('DIMENSION_IN_USE') &&
      /\d+ ledger rows/.test(project) &&
      project.includes('SalesOrder'),
    `DA Một: documents (an order too) and ledger rows (${project.slice(
      0,
      120
    )}…)`
  );
  t.equal(
    await del(ModelNameEnum.Project, 'DA Đóng'),
    'saved',
    'an unused project is deleted'
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.CostCenter, {
      name: 'CN Thừa',
      parentCostCenter: 'Toàn Công Ty',
    })
    .sync();
  t.equal(
    await del(ModelNameEnum.CostCenter, 'CN Thừa'),
    'saved',
    'an unused centre is deleted'
  );
});

closeTestFyo(fyo, __filename);
