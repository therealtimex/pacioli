/**
 * Task gst1 (Refs #175): an India invoice whose lines at different GST rates
 * share the chart's CGST/SGST/IGST accounts (GST-n posts CGST + SGST at n/2,
 * IGST-n IGST at n, so any mix of rates shares one row per account).
 *
 * - GSTR-1 (B2B, CDNR) and the purchase register give one row per invoice
 *   per rate, taxable value and tax from the lines, and each head's total
 *   equals the ledger's movement, read here on its own.
 * - The agent's read: a row's `rate` is the one rate of its lines, null when
 *   they differ, and `rates` gives each rate with its base and tax, adding
 *   up to the row (what posted); rounding left over goes to the largest.
 * - The print: one tax row per account and rate; a nil-rated part has none.
 * - The stored row is left as it is (lead, gst1 Q1): its `rate` stays one
 *   line's, so the posting content approvals sign is unchanged, and an
 *   approved mixed-rate draft keeps its approval through reads and posts.
 * All names, GSTINs and figures are made up (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { gstinCheckCharacter } from 'models/regionalModels/in/gstin';
import { postingContent } from 'models/posting/postingContent';
import { getGstr1 } from 'reports/in/gstReturns';
import { getGstRegister } from 'reports/in/gstRegister';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { serializeInvoice } from '../helpers';
import { printModel } from '../print/printModel';

const APPROVER_TOKEN = 'test-approver-token-gst1-175-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const JULY = ['2026-07-01', '2026-07-31'] as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `gst1-${tool}-${++seq}`,
    agentId: 'gst1-agent',
    reason: 'gst1 test',
    ...input,
  });
async function post(docs: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents: docs });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== docs.length)
    throw new Error(JSON.stringify(out.stoppedAt));
}
const gstin = (state: string, pan: string) => {
  const first = `${state}${pan}1Z`;
  return `${first}${gstinCheckCharacter(first)}`;
};
type L = [string, number, string, string];
const draft = async (tool: string, party: string, items: L[]) =>
  (
    await write(tool, {
      party,
      date: '2026-07-10',
      items: items.map(([item, quantity, rate, tax]) => ({
        item,
        quantity,
        rate,
        tax,
      })),
    })
  ).name as string;
const sale = (party: string, items: L[]) =>
  draft('create_draft_sales_invoice', party, items);
const bill = (party: string, items: L[]) =>
  draft('create_draft_purchase_invoice', party, items);
const note = async (invoiceType: string, invoice: string, lines: Any[]) =>
  (
    await write('create_draft_credit_note', {
      returnReason: 'Goods returned (test)',
      invoiceType,
      invoice,
      date: '2026-07-20',
      lines,
    })
  ).name as string;

const invoiceDoc = (schemaName: string, name: string) =>
  fyo.doc.getDoc(schemaName, name);
const readTaxes = async (schemaName: string, name: string) =>
  ((await serializeInvoice(fyo, await invoiceDoc(schemaName, name))) as Any)
    .taxes as Any[];
const ledgerHeads = async (name: string, side: 'sales' | 'purchase') => {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Any[];
  const out: Record<string, string> = {};
  for (const r of rows) {
    if (!['CGST', 'SGST', 'IGST'].includes(r.account)) continue;
    const m =
      side === 'sales'
        ? Number(r.credit) - Number(r.debit)
        : Number(r.debit) - Number(r.credit);
    out[r.account] = ((Number(out[r.account] ?? 0) + m) as number).toFixed(2);
  }
  return out;
};
const parts = (rows: Any[]) =>
  rows.map((x) => [
    x.account,
    x.rate,
    x.amount,
    (x.rates as Any[]).map((p) => [p.rate, p.base, p.amount]),
  ]);

const S: Record<string, string> = {};
const P: Record<string, string> = {};

test('setup: a Karnataka company, parties and items', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'India',
    companyName: 'Mixed Rate Synthetic Pvt Ltd',
    fiscalYearStart: '2026-04-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('update_accounting_settings', {
    gstin: gstin('29', 'AAACM0001A'),
  });
  for (const [name, role, g] of [
    ['Mix Buyer Local', 'Customer', gstin('29', 'BBBCM0002B')],
    ['Mix Buyer Mumbai', 'Customer', gstin('27', 'CCCCM0003C')],
    ['Mix Supplier Local', 'Supplier', gstin('29', 'DDDCM0004D')],
    ['Mix Supplier Chennai', 'Supplier', gstin('33', 'EEECM0005E')],
  ] as const)
    await write('create_party', { name, role, gstin: g });
  for (const [name, tax] of [
    ['Mix Nil', 'GST-0'],
    ['Mix Five', 'GST-5'],
    ['Mix Twelve', 'GST-12'],
    ['Mix Eighteen', 'GST-18'],
  ])
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      incomeAccount: 'Sales',
      expenseAccount: 'Cost of Goods Sold',
      rate: '1000.00',
      tax,
      hsnCode: '8471',
    });

  // The chart's own templates share one account across every rate.
  const details = (await fyo.db.getAllRaw('TaxDetail', {
    fields: ['parent', 'account'],
  })) as Any[];
  const accountsOf = (prefix: RegExp) => [
    ...new Set(
      details.filter((d) => prefix.test(d.parent)).map((d) => d.account)
    ),
  ];
  t.deepEqual(
    [accountsOf(/^GST-/).sort(), accountsOf(/^IGST-/)],
    [['CGST', 'SGST'], ['IGST']],
    'GST-n all post to CGST + SGST, IGST-n to IGST'
  );
});

test('an approved mixed-rate draft keeps its approval; the stored row is untouched', async (t) => {
  S.a = await sale('Mix Buyer Local', [
    ['Mix Nil', 1, '100.00', 'GST-0'],
    ['Mix Five', 1, '1000.00', 'GST-5'],
    ['Mix Twelve', 1, '1000.00', 'GST-12'],
    ['Mix Eighteen', 1, '1000.00', 'GST-18'],
  ]);
  const before = postingContent(await invoiceDoc('SalesInvoice', S.a)) as Any;
  t.deepEqual(
    before.taxes,
    [
      { account: 'CGST', rate: '0', amount: '175.00' },
      { account: 'SGST', rate: '0', amount: '175.00' },
    ],
    "posting content keeps the stored row: one per account, the first line's rate"
  );
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: S.a,
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  // Reading and printing the approved draft changes nothing it posts.
  await readTaxes('SalesInvoice', S.a);
  await printModel(fyo, 'SalesInvoice', S.a);
  t.deepEqual(
    postingContent(await invoiceDoc('SalesInvoice', S.a)),
    before,
    'the approved content is unchanged after the read and the print'
  );
  await write('submit_document', { schemaName: 'SalesInvoice', name: S.a });
  t.equal(
    (await invoiceDoc('SalesInvoice', S.a)).submitted,
    true,
    'it posts on its approval'
  );
  const stored = (await fyo.db.getAllRaw('TaxSummary', {
    fields: ['account', 'rate', 'amount'],
    filters: { parent: S.a },
    orderBy: 'idx',
    order: 'asc',
  })) as Any[];
  t.deepEqual(
    stored.map((r) => [r.account, Number(r.rate), Number(r.amount)]),
    [
      ['CGST', 0, 175],
      ['SGST', 0, 175],
    ],
    'the posted rows are stored as before'
  );
});

test('the month: sales, purchases and their notes, posted', async (t) => {
  S.b = await sale('Mix Buyer Local', [
    ['Mix Eighteen', 1, '1000.00', 'GST-18'],
    ['Mix Five', 2, '1000.00', 'GST-5'],
  ]);
  S.c = await sale('Mix Buyer Mumbai', [
    ['Mix Five', 1, '1000.00', 'IGST-5'],
    ['Mix Twelve', 1, '1000.00', 'IGST-12'],
    ['Mix Eighteen', 1, '1000.00', 'IGST-18'],
    ['Mix Nil', 1, '100.00', 'IGST-0'],
  ]);
  // 18% of 99.95 and 12% of 233.45: CGST 8.9955 + 14.007 = 23.0025, posted
  // 23.00; rounded apart 9.00 + 14.01, so 0.01 comes off the larger.
  S.d = await sale('Mix Buyer Local', [
    ['Mix Eighteen', 1, '99.95', 'GST-18'],
    ['Mix Twelve', 7, '33.35', 'GST-12'],
  ]);
  // 2.5% of 1.00 = 0.025 and 9% of 99.95 = 8.9955: posted 9.02; rounded
  // apart 0.03 + 9.00, so 0.01 comes off the larger, the higher rate's.
  S.e = await sale('Mix Buyer Local', [
    ['Mix Five', 1, '1.00', 'GST-5'],
    ['Mix Eighteen', 1, '99.95', 'GST-18'],
  ]);
  S.one = await sale('Mix Buyer Local', [
    ['Mix Eighteen', 2, '1000.00', 'GST-18'],
  ]);
  P.a = await bill('Mix Supplier Local', [
    ['Mix Twelve', 1, '1000.00', 'GST-12'],
    ['Mix Eighteen', 1, '1000.00', 'GST-18'],
    ['Mix Five', 1, '1000.00', 'GST-5'],
  ]);
  P.b = await bill('Mix Supplier Chennai', [
    ['Mix Nil', 1, '100.00', 'IGST-0'],
    ['Mix Eighteen', 1, '1000.00', 'IGST-18'],
  ]);
  await post([
    ...[S.b, S.c, S.d, S.e, S.one].map((name) => ({
      schemaName: 'SalesInvoice',
      name,
    })),
    ...[P.a, P.b].map((name) => ({ schemaName: 'PurchaseInvoice', name })),
  ]);
  S.cn = await note('SalesInvoice', S.a, [
    { item: 'Mix Nil', quantity: 1 },
    { item: 'Mix Five', quantity: 1 },
    { item: 'Mix Eighteen', quantity: 1 },
  ]);
  // S.e returned whole: -0.025 and -8.9955, posted -9.02; rounded apart
  // -0.03 + -9.00, so +0.01 goes to the largest by size, the 9% part.
  S.en = await note('SalesInvoice', S.e, [
    { item: 'Mix Five', quantity: 1 },
    { item: 'Mix Eighteen', quantity: 1 },
  ]);
  P.dn = await note('PurchaseInvoice', P.a, [
    { item: 'Mix Eighteen', quantity: 1 },
    { item: 'Mix Five', quantity: 1 },
  ]);
  await post([
    { schemaName: 'SalesInvoice', name: S.cn },
    { schemaName: 'SalesInvoice', name: S.en },
    { schemaName: 'PurchaseInvoice', name: P.dn },
  ]);
  t.pass('posted');
});

test('GSTR-1 and the register: one row per invoice per rate, tied to the ledger', async (t) => {
  const g = await getGstr1(fyo, ...JULY);
  const rowsOf = (rows: Any[], name: string) =>
    rows
      .filter((r) => r.invoice === name)
      .map((r) => [r.rate, r.taxableValue, r.igst, r.cgst, r.sgst]);
  t.deepEqual(
    rowsOf(g.b2b, S.a),
    [
      [5, '1000.00', '0.00', '25.00', '25.00'],
      [12, '1000.00', '0.00', '60.00', '60.00'],
      [18, '1000.00', '0.00', '90.00', '90.00'],
    ],
    'intra-state, 0% line first: 5/12/18 apart (the 0% line is table 8)'
  );
  t.deepEqual(
    rowsOf(g.b2b, S.b),
    [
      [18, '1000.00', '0.00', '90.00', '90.00'],
      [5, '2000.00', '0.00', '50.00', '50.00'],
    ],
    'intra-state, 18% line first'
  );
  t.deepEqual(
    rowsOf(g.b2b, S.c),
    [
      [5, '1000.00', '50.00', '0.00', '0.00'],
      [12, '1000.00', '120.00', '0.00', '0.00'],
      [18, '1000.00', '180.00', '0.00', '0.00'],
    ],
    'inter-state: IGST per rate'
  );
  t.deepEqual(
    rowsOf(g.cdnr, S.cn),
    [
      [5, '-1000.00', '0.00', '-25.00', '-25.00'],
      [18, '-1000.00', '0.00', '-90.00', '-90.00'],
    ],
    'the credit note per rate'
  );
  const reg = await getGstRegister(fyo, {
    kind: 'purchase',
    fromDate: JULY[0],
    toDate: JULY[1],
  });
  t.deepEqual(
    reg.rows
      .filter((r) => r.invoice === P.a && r.supply === 'taxable')
      .map((r) => [r.rate, r.taxableValue, r.cgst])
      .sort((a, b) => Number(a[0]) - Number(b[0])),
    [
      [5, '1000.00', '25.00'],
      [12, '1000.00', '60.00'],
      [18, '1000.00', '90.00'],
    ],
    'the purchase per rate'
  );

  // Each head's total = the ledger's movement over the month's invoices.
  for (const [side, names, total] of [
    ['sales', Object.values(S), g.total],
    ['purchase', Object.values(P), reg.total],
  ] as const) {
    const sum: Record<string, number> = {};
    for (const name of names)
      for (const [h, v] of Object.entries(
        await ledgerHeads(name, side as 'sales' | 'purchase')
      ))
        sum[h] = (sum[h] ?? 0) + Number(v);
    t.deepEqual(
      [total.igst, total.cgst, total.sgst],
      ['IGST', 'CGST', 'SGST'].map((h) => (sum[h] ?? 0).toFixed(2)),
      `${side}: IGST, CGST and SGST = the ledger`
    );
  }
});

test("the agent's read: each rate from the lines, adding up to the row", async (t) => {
  t.deepEqual(
    parts(await readTaxes('SalesInvoice', S.a)),
    [
      [
        'CGST',
        null,
        '175.00',
        [
          [0, '100.00', '0.00'],
          [2.5, '1000.00', '25.00'],
          [6, '1000.00', '60.00'],
          [9, '1000.00', '90.00'],
        ],
      ],
      [
        'SGST',
        null,
        '175.00',
        [
          [0, '100.00', '0.00'],
          [2.5, '1000.00', '25.00'],
          [6, '1000.00', '60.00'],
          [9, '1000.00', '90.00'],
        ],
      ],
    ],
    'rates differ: rate null, every rate with its base and tax'
  );
  t.deepEqual(
    parts(await readTaxes('SalesInvoice', S.c)),
    [
      [
        'IGST',
        null,
        '350.00',
        [
          [0, '100.00', '0.00'],
          [5, '1000.00', '50.00'],
          [12, '1000.00', '120.00'],
          [18, '1000.00', '180.00'],
        ],
      ],
    ],
    'inter-state'
  );
  t.deepEqual(
    parts(await readTaxes('SalesInvoice', S.d)).map((r) => r[3]),
    [
      [
        [6, '233.45', '14.00'],
        [9, '99.95', '9.00'],
      ],
      [
        [6, '233.45', '14.00'],
        [9, '99.95', '9.00'],
      ],
    ],
    'rounded apart 14.01 + 9.00; the 0.01 over the posted 23.00 comes off the larger'
  );
  t.deepEqual(
    parts(await readTaxes('SalesInvoice', S.e)).map((r) => [r[2], r[3]]),
    [
      [
        '9.02',
        [
          [2.5, '1.00', '0.03'],
          [9, '99.95', '8.99'],
        ],
      ],
      [
        '9.02',
        [
          [2.5, '1.00', '0.03'],
          [9, '99.95', '8.99'],
        ],
      ],
    ],
    'the 0.01 comes off the largest part, here the last'
  );
  t.deepEqual(
    parts(await readTaxes('SalesInvoice', S.one)),
    [
      ['CGST', 9, '180.00', [[9, '2000.00', '180.00']]],
      ['SGST', 9, '180.00', [[9, '2000.00', '180.00']]],
    ],
    'one rate: that rate, one part'
  );
  t.deepEqual(
    parts(await readTaxes('SalesInvoice', S.cn)),
    ['CGST', 'SGST'].map((account) => [
      account,
      null,
      '-115.00',
      [
        [0, '-100.00', '0.00'],
        [2.5, '-1000.00', '-25.00'],
        [9, '-1000.00', '-90.00'],
      ],
    ]),
    'the credit note: negative parts'
  );
  t.deepEqual(
    parts(await readTaxes('PurchaseInvoice', P.dn)).map((r) => [
      r[0],
      r[1],
      r[3],
    ]),
    [
      [
        'CGST',
        null,
        [
          [2.5, '-1000.00', '-25.00'],
          [9, '-1000.00', '-90.00'],
        ],
      ],
      [
        'SGST',
        null,
        [
          [2.5, '-1000.00', '-25.00'],
          [9, '-1000.00', '-90.00'],
        ],
      ],
    ],
    'the debit note'
  );
  t.deepEqual(
    parts(await readTaxes('SalesInvoice', S.en)).map((r) => [r[2], r[3]]),
    ['CGST', 'SGST'].map(() => [
      '-9.02',
      [
        [2.5, '-1.00', '-0.03'],
        [9, '-99.95', '-8.99'],
      ],
    ]),
    "a note's residue goes to the largest part by size, not by value"
  );

  // Every posted invoice: parts add up to the row, rows to the ledger.
  for (const [schemaName, side, names] of [
    ['SalesInvoice', 'sales', Object.values(S)],
    ['PurchaseInvoice', 'purchase', Object.values(P)],
  ] as const) {
    for (const name of names) {
      const taxes = await readTaxes(schemaName, name);
      const heads = await ledgerHeads(name, side);
      for (const x of taxes) {
        const sum = (x.rates as Any[]).reduce(
          (a, p) => a + Number(p.amount),
          0
        );
        t.equal(sum.toFixed(2), x.amount, `${name} ${x.account}: parts = row`);
        t.equal(
          Math.abs(Number(x.amount)).toFixed(2),
          Math.abs(Number(heads[x.account])).toFixed(2),
          `${name} ${x.account}: row = the ledger`
        );
      }
    }
  }
});

test('the print: one tax row per account and rate', async (t) => {
  const m = (await printModel(fyo, 'SalesInvoice', S.a)) as Any;
  t.deepEqual(
    m.taxes.map((x: Any) => [x.account, x.rate, x.amount]),
    [
      ['CGST', 2.5, '25.00'],
      ['CGST', 6, '60.00'],
      ['CGST', 9, '90.00'],
      ['SGST', 2.5, '25.00'],
      ['SGST', 6, '60.00'],
      ['SGST', 9, '90.00'],
    ],
    "each rate with its tax; the nil-rated line's 0% part prints no row"
  );
  const one = (await printModel(fyo, 'SalesInvoice', S.one)) as Any;
  t.deepEqual(
    one.taxes.map((x: Any) => [x.account, x.rate, x.amount]),
    [
      ['CGST', 9, '180.00'],
      ['SGST', 9, '180.00'],
    ],
    'one rate: as before'
  );
  const p = (await printModel(fyo, 'PurchaseInvoice', P.b)) as Any;
  t.deepEqual(
    p.taxes.map((x: Any) => [x.account, x.rate, x.amount]),
    [['IGST', 18, '180.00']],
    'the stored row said IGST 0%; the print says 18%'
  );
});

test('teardown', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
