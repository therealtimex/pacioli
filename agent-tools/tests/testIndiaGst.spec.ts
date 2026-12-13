/**
 * India's GST reports (#24): the GST register, GSTR-1 and GSTR-3B, on a
 * synthetic India company (Karnataka, INR, April–March).
 *
 * A month (July 2026) of sales and purchases under GST: intra-state
 * (CGST + SGST) and inter-state (IGST) supplies to registered and
 * unregistered parties, a large inter-state retail sale (B2CL), exempt,
 * nil-rated and non-GST lines, an invoice whose per-category tax needs the
 * rounding left over, credit notes against a B2B, a B2CL and a B2CS sale, a
 * debit note, a sale cancelled and one outside the month.
 *
 * - The register equals the ledger: each tax head's total = the live
 *   ledger rows of the month's sales (or purchases) on that head, read here
 *   independently; and output − input per head = the trial balance's
 *   movement on the GST accounts.
 * - GSTR-1's tables by hand, and every table together = the register.
 * - GSTR-3B (the form IN-GSTR-3B) by hand: 3.1(a) = the register's
 *   taxable sales, 4(A)(5) = its purchases' tax.
 * - The tools refuse a company outside India; GSTINs are checked.
 * All names, GSTINs and figures are made up (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { gstinCheckCharacter } from 'models/regionalModels/in/gstin';
import { hsnCodeOf } from 'reports/in/gstRegister';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { storedError, withSaveRefused, withUpdateBlocked } from './dbFailures';
import { DATABASE_ERROR_MESSAGE } from 'utils/sqlError';
import { handleViewRequest, ViewRoute } from '../viewHttp';
import { Address as IndiaAddress } from 'models/regionalModels/in/Address';
import { Party as IndiaParty } from 'models/regionalModels/in/Party';

const APPROVER_TOKEN = 'test-approver-token-gst-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const JULY = { fromDate: '2026-07-01', toDate: '2026-07-31' };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `gst-${tool}-${++seq}`,
    agentId: 'gst-agent',
    reason: 'GST test',
    ...input,
  });
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (e) {
    return e as Any;
  }
  throw new Error(`${tool} did not fail`);
}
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
/** A synthetic GSTIN: state code + PAN + "1Z" + its check character. */
const gstin = (state: string, pan: string) => {
  const first = `${state}${pan}1Z`;
  return `${first}${gstinCheckCharacter(first)}`;
};
const COMPANY_GSTIN = gstin('29', 'AAACG0001A');
const n = (v: string | number) => Number(v);

const sale = async (
  party: string,
  date: string,
  items: [string, number, string, string | null][]
) =>
  (
    await write('create_draft_sales_invoice', {
      party,
      date,
      items: items.map(([item, quantity, rate, tax]) => ({
        item,
        quantity,
        rate,
        tax,
      })),
    })
  ).name as string;
const bill = async (
  party: string,
  date: string,
  items: [string, number, string, string | null][]
) =>
  (
    await write('create_draft_purchase_invoice', {
      party,
      date,
      items: items.map(([item, quantity, rate, tax]) => ({
        item,
        quantity,
        rate,
        tax,
      })),
    })
  ).name as string;
const note = async (
  invoiceType: string,
  invoice: string,
  date: string,
  lines: { item: string; quantity: number }[]
) =>
  (
    await write('create_draft_credit_note', {
      returnReason: 'Goods returned (test)',
      invoiceType,
      invoice,
      date,
      lines,
    })
  ).name as string;

const S: Record<string, string> = {};
const P: Record<string, string> = {};

test('setup: an India company in Karnataka, April–March', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'India',
    companyName: 'Gst Synthetic Pvt Ltd',
    fiscalYearStart: '2026-04-01',
  });
  await setupInstance(':memory:', options, fyo);

  // The company's GSTIN: checked, stored, cleared and set again.
  t.equal(
    (await fails('update_accounting_settings', { gstin: '29AAACG0001A1ZZ' }))
      .details?.issues?.[0]?.field ?? 'gstin',
    'gstin',
    'a wrong check character is refused'
  );
  const set = await write('update_accounting_settings', {
    gstin: COMPANY_GSTIN.toLowerCase(),
  });
  t.deepEqual(
    [set.before.gstin, set.after.gstin],
    [null, COMPANY_GSTIN],
    'the GSTIN is stored in capitals'
  );
  const cleared = await write('update_accounting_settings', { gstin: null });
  t.equal(cleared.after.gstin, null, 'null clears it');
  const stored = (await fyo.db.getAllRaw('SingleValue', {
    fields: ['value'],
    filters: { parent: 'AccountingSettings', fieldname: 'gstin' },
  })) as { value: string }[];
  t.deepEqual(stored, [], 'and no stored value is left');
  await write('update_accounting_settings', { gstin: COMPANY_GSTIN });
  await write('update_accounting_settings', { enablePartialPayment: true });

  for (const [name, role, gst] of [
    ['Gst Buyer Local', 'Customer', gstin('29', 'BBBCG0002B')],
    ['Gst Buyer Mumbai', 'Customer', gstin('27', 'CCCCG0003C')],
    ['Gst Supplier Local', 'Supplier', gstin('29', 'DDDCG0004D')],
    ['Gst Supplier Chennai', 'Supplier', gstin('33', 'EEECG0005E')],
  ] as const) {
    const p = await write('create_party', { name, role, gstin: gst });
    t.deepEqual(
      [p.gstType, p.gstin],
      ['Registered Regular', gst],
      `${name}: registered`
    );
  }
  await write('create_party', {
    name: 'Gst Retail Local',
    role: 'Customer',
    gstType: 'Consumer',
  });
  await write('create_party', { name: 'Gst Retail Chennai', role: 'Customer' });
  await write('create_party', { name: 'Gst Walk-in', role: 'Customer' });
  const address = (state: string, city: string) => ({
    addressLine1: '1 Synthetic Street',
    city,
    state,
    postalCode: '600001',
    country: 'India',
  });
  await write('set_party_contact', {
    party: 'Gst Retail Local',
    address: address('Karnataka', 'Bengaluru'),
  });
  await write('set_party_contact', {
    party: 'Gst Retail Chennai',
    address: address('Tamil Nadu', 'Chennai'),
  });

  // Refusals: a GSTIN on a Consumer, a bad state code, a Registered party
  // without its GSTIN.
  const refused = [
    await fails('create_party', {
      name: 'Gst Bad 1',
      role: 'Customer',
      gstin: gstin('29', 'FFFCG0006F'),
      gstType: 'Consumer',
    }),
    await fails('create_party', {
      name: 'Gst Bad 2',
      role: 'Customer',
      gstin: gstin('98', 'FFFCG0006F'),
    }),
    await fails('create_party', {
      name: 'Gst Bad 3',
      role: 'Customer',
      gstType: 'Registered Regular',
    }),
  ];
  t.deepEqual(
    refused.map((e) => e.code),
    ['VALIDATION_ERROR', 'VALIDATION_ERROR', 'VALIDATION_ERROR'],
    'refused'
  );
  t.ok(refused[1].message.includes('no state code'), 'the state code is named');

  const item = (
    name: string,
    rate: string,
    tax: string | null,
    hsnCode?: string
  ) =>
    write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      incomeAccount: 'Sales',
      expenseAccount: 'Cost of Goods Sold',
      rate,
      tax,
      ...(hsnCode ? { hsnCode } : {}),
    });
  await item('Gst Widget', '1000.00', 'GST-18', '8471');
  await item('Gst Paper', '500.00', 'GST-12', '4802');
  await item('Gst Milk', '100.00', 'Exempt-GST-0', '0401');
  await item('Gst Rice', '300.00', 'GST-0', '1006');
  await item('Gst Deposit', '50.00', null);
  t.pass('parties and items');
});

test('the month: sales, purchases, notes, a cancel', async (t) => {
  S.s1 = await sale('Gst Buyer Local', '2026-07-02', [
    ['Gst Widget', 2, '1000.00', 'GST-18'],
    ['Gst Paper', 3, '500.00', 'GST-12'],
  ]);
  S.s2 = await sale('Gst Buyer Mumbai', '2026-07-03', [
    ['Gst Widget', 5, '1000.00', 'IGST-18'],
  ]);
  S.s3 = await sale('Gst Retail Chennai', '2026-07-05', [
    ['Gst Widget', 150, '1000.00', 'IGST-18'],
  ]);
  S.s4 = await sale('Gst Retail Chennai', '2026-07-06', [
    ['Gst Widget', 10, '1000.00', 'IGST-18'],
  ]);
  S.s5 = await sale('Gst Retail Local', '2026-07-08', [
    ['Gst Widget', 1, '1000.00', 'GST-18'],
    ['Gst Milk', 2, '100.00', 'Exempt-GST-0'],
    ['Gst Rice', 1, '300.00', 'GST-0'],
    ['Gst Deposit', 1, '50.00', null],
  ]);
  // 18% of 99.95 and 12% of 233.45: CGST 8.9955 + 14.007 = 23.0025,
  // posted 23.00; rounded apart 9.00 + 14.01, so 0.01 comes back off the
  // larger.
  S.s6 = await sale('Gst Buyer Local', '2026-07-10', [
    ['Gst Widget', 1, '99.95', 'GST-18'],
    ['Gst Paper', 7, '33.35', 'GST-12'],
  ]);
  S.june = await sale('Gst Buyer Local', '2026-06-28', [
    ['Gst Widget', 1, '1000.00', 'GST-18'],
  ]);
  S.cancelled = await sale('Gst Buyer Mumbai', '2026-07-12', [
    ['Gst Widget', 1, '1000.00', 'IGST-18'],
  ]);
  S.s9 = await sale('Gst Walk-in', '2026-07-14', [
    ['Gst Widget', 2, '1000.00', 'IGST-18'],
  ]);
  P.p1 = await bill('Gst Supplier Local', '2026-07-04', [
    ['Gst Paper', 10, '400.00', 'GST-12'],
  ]);
  P.p2 = await bill('Gst Supplier Chennai', '2026-07-07', [
    ['Gst Widget', 4, '800.00', 'IGST-18'],
  ]);
  P.p3 = await bill('Gst Supplier Local', '2026-07-09', [
    ['Gst Milk', 5, '100.00', 'Exempt-GST-0'],
  ]);
  P.p4 = await bill('Gst Supplier Chennai', '2026-07-11', [
    ['Gst Deposit', 1, '250.00', null],
  ]);
  const sales = Object.values(S).map((name) => ({
    schemaName: 'SalesInvoice',
    name,
  }));
  const bills = Object.values(P).map((name) => ({
    schemaName: 'PurchaseInvoice',
    name,
  }));
  await post([...sales, ...bills]);

  S.c1 = await note('SalesInvoice', S.s1, '2026-07-20', [
    { item: 'Gst Widget', quantity: 1 },
  ]);
  S.c2 = await note('SalesInvoice', S.s3, '2026-07-21', [
    { item: 'Gst Widget', quantity: 10 },
  ]);
  S.c3 = await note('SalesInvoice', S.s5, '2026-07-22', [
    { item: 'Gst Widget', quantity: 1 },
  ]);
  P.d1 = await note('PurchaseInvoice', P.p1, '2026-07-25', [
    { item: 'Gst Paper', quantity: 2 },
  ]);
  await post([
    { schemaName: 'SalesInvoice', name: S.c1 },
    { schemaName: 'SalesInvoice', name: S.c2 },
    { schemaName: 'SalesInvoice', name: S.c3 },
    { schemaName: 'PurchaseInvoice', name: P.d1 },
  ]);

  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: S.cancelled,
    action: 'cancel',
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
  await write('cancel_document', {
    schemaName: 'SalesInvoice',
    name: S.cancelled,
  });
  t.pass('posted: 9 sales, 4 bills, 3 credit notes, 1 debit note; 1 cancelled');
});

/** The live ledger, read here: per account, credit − debit, by type. */
async function ledgerByAccount(referenceType: string) {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit', 'date'],
    filters: { referenceType, reverted: false },
  })) as { account: string; debit: string; credit: string; date: string }[];
  const out: Record<string, number> = {};
  for (const r of rows) {
    const day = String(r.date).slice(0, 10);
    if (day < JULY.fromDate || day > JULY.toDate) continue;
    out[r.account] =
      Math.round(
        ((out[r.account] ?? 0) + n(r.credit ?? 0) - n(r.debit ?? 0)) * 100
      ) / 100;
  }
  return out;
}

test('the register equals the ledger', async (t) => {
  const sales = await read('get_gst_register', { kind: 'sales', ...JULY });
  const purchases = await read('get_gst_register', {
    kind: 'purchase',
    ...JULY,
  });
  t.equal(
    sales.companyState,
    'Karnataka',
    "the company's state, from its GSTIN"
  );
  t.deepEqual(
    [sales.headAccounts.igst, sales.headAccounts.cgst, sales.headAccounts.sgst],
    [['IGST'], ['CGST'], ['SGST']],
    'the heads, from the India chart'
  );
  t.deepEqual(sales.otherTaxAccounts, ['Exempt'], 'Exempt is no head');

  const invoices = [...new Set(sales.rows.map((r: Any) => r.invoice))].sort();
  t.deepEqual(
    invoices,
    [S.s1, S.s2, S.s3, S.s4, S.s5, S.s6, S.s9, S.c1, S.c2, S.c3].sort(),
    'the month: June and the cancelled sale are out'
  );
  t.equal(sales.total.invoices, 10, 'ten sales documents');

  const out = await ledgerByAccount('SalesInvoice');
  const inp = await ledgerByAccount('PurchaseInvoice');
  t.deepEqual(
    [n(sales.total.igst), n(sales.total.cgst), n(sales.total.sgst)],
    [out.IGST, out.CGST, out.SGST],
    'output tax per head = the ledger (sales, credit − debit)'
  );
  t.deepEqual(
    [n(sales.total.igst), n(sales.total.cgst), n(sales.total.sgst)],
    [28260, 203, 203],
    'by hand'
  );
  t.deepEqual(
    [n(purchases.total.igst), n(purchases.total.cgst), n(purchases.total.sgst)],
    [-inp.IGST, -inp.CGST, -inp.SGST],
    'input tax per head = the ledger (purchases, debit − credit)'
  );
  t.deepEqual(
    [n(purchases.total.igst), n(purchases.total.cgst), n(purchases.total.sgst)],
    [576, 192, 192],
    'by hand'
  );
  const debtors = -(out.Debtors ?? 0);
  const salesTax =
    n(sales.total.igst) + n(sales.total.cgst) + n(sales.total.sgst);
  t.equal(
    Math.round((n(sales.total.taxableValue) + salesTax) * 100) / 100,
    debtors,
    'taxable value + tax = the receivables raised'
  );
  t.equal(n(sales.total.taxableValue), 160383.4, 'taxable value by hand');

  // The trial balance: output − input = the GST accounts' credit movement.
  const tb = await read('get_trial_balance', { ...JULY });
  const moved = (a: string) => {
    const row = tb.accounts.find((r: Any) => r.account === a);
    return Math.round((n(row?.credit ?? 0) - n(row?.debit ?? 0)) * 100) / 100;
  };
  t.deepEqual(
    ['igst', 'cgst', 'sgst'].map(
      (h) => Math.round((n(sales.total[h]) - n(purchases.total[h])) * 100) / 100
    ),
    [moved('IGST'), moved('CGST'), moved('SGST')],
    'output − input = the trial balance (no tax was paid in the month)'
  );

  const s6 = sales.rows.filter((r: Any) => r.invoice === S.s6);
  t.deepEqual(
    s6.map((r: Any) => [r.rate, r.taxableValue, r.cgst, r.sgst]),
    [
      [18, '99.95', '9.00', '9.00'],
      [12, '233.45', '14.00', '14.00'],
    ],
    'S6: the cent left by rounding comes off the larger'
  );
  const s5 = sales.rows.filter((r: Any) => r.invoice === S.s5);
  t.deepEqual(
    s5.map((r: Any) => [r.supply, r.rate, r.taxableValue, r.interState]),
    [
      ['taxable', 18, '1000.00', false],
      ['exempt', 0, '200.00', false],
      ['nil', 0, '300.00', false],
      ['nonGst', 0, '50.00', false],
    ],
    'S5: one row per category; supplies without tax are intra-state by the states'
  );
  const milk = s5.find((r: Any) => r.supply === 'exempt');
  t.deepEqual(
    milk.hsn.map((h: Any) => h.hsnCode),
    ['0401'],
    "the HSN code's leading zero is back"
  );
  const c1 = sales.rows.find((r: Any) => r.invoice === S.c1);
  t.deepEqual(
    [c1.isReturn, c1.returnAgainst, c1.taxableValue, c1.cgst, c1.invoiceValue],
    [true, S.s1, '-1000.00', '-90.00', '-1180.00'],
    'a credit note counts negative'
  );
  t.deepEqual(
    sales.issues.map((i: Any) => [i.invoice, i.code]),
    [[S.s9, 'PLACE_OF_SUPPLY_UNKNOWN']],
    'one issue: the walk-in customer has no state'
  );
  const p3 = purchases.rows.find((r: Any) => r.invoice === P.p3);
  t.deepEqual(
    [p3.supply, p3.taxableValue, p3.interState, p3.placeOfSupply],
    ['exempt', '500.00', false, null],
    'a purchase has no place of supply; exempt, intra-state'
  );

  const csv = await read('get_gst_register', {
    kind: 'sales',
    ...JULY,
    format: 'csv',
  });
  const lines = csv.csv.trim().split('\n');
  t.equal(
    lines[0],
    'Invoice,Date,Party,GSTIN,Party state,Place of supply,Inter-state,Return,Against,Invoice value,Supply,Rate,Taxable value,Integrated tax,Central tax,State/UT tax,Cess,Other tax,After-tax adjustment,Export type,Port code,Shipping bill number,Shipping bill date',
    'CSV header pinned (#52: the export columns last)'
  );
  t.equal(lines.length - 1, sales.rows.length, 'a CSV line per row');
});

test('GSTR-1 by hand, and its tables add up to the register', async (t) => {
  const g = await read('get_gstr1', { ...JULY });
  const tax = (r: Any) => [r.taxableValue, r.igst, r.cgst, r.sgst];
  t.deepEqual(
    g.b2b.map((r: Any) => [r.invoice, r.rate, ...tax(r)]),
    [
      [S.s1, 18, '2000.00', '0.00', '180.00', '180.00'],
      [S.s1, 12, '1500.00', '0.00', '90.00', '90.00'],
      [S.s2, 18, '5000.00', '900.00', '0.00', '0.00'],
      [S.s6, 18, '99.95', '0.00', '9.00', '9.00'],
      [S.s6, 12, '233.45', '0.00', '14.00', '14.00'],
    ],
    '4A B2B'
  );
  t.deepEqual(
    g.b2b
      .slice(0, 1)
      .map((r: Any) => [r.gstin, r.placeOfSupply, r.invoiceValue]),
    [[gstin('29', 'BBBCG0002B'), 'Karnataka', '4040.00']],
    'B2B: the GSTIN, the place of supply, the whole invoice value'
  );
  t.deepEqual(
    g.b2cl.map((r: Any) => [
      r.invoice,
      r.placeOfSupply,
      r.invoiceValue,
      ...tax(r),
    ]),
    [
      [
        S.s3,
        'Tamil Nadu',
        '177000.00',
        '150000.00',
        '27000.00',
        '0.00',
        '0.00',
      ],
    ],
    '5 B2CL: unregistered, inter-state, over ₹1,00,000'
  );
  t.deepEqual(
    g.b2cs.map((r: Any) => [r.placeOfSupply, r.interState, r.rate, ...tax(r)]),
    [
      [null, true, 18, '2000.00', '360.00', '0.00', '0.00'],
      ['Karnataka', false, 18, '0.00', '0.00', '0.00', '0.00'],
      ['Tamil Nadu', true, 18, '10000.00', '1800.00', '0.00', '0.00'],
    ],
    '7 B2CS: by place, rate and type; S5 and its credit note net to nil'
  );
  t.deepEqual(
    g.cdnr.map((r: Any) => [r.invoice, r.noteType, r.against, ...tax(r)]),
    [[S.c1, 'C', S.s1, '-1000.00', '0.00', '-90.00', '-90.00']],
    '9B CDNR'
  );
  t.deepEqual(
    g.cdnur.map((r: Any) => [r.invoice, r.against, ...tax(r)]),
    [[S.c2, S.s3, '-10000.00', '-1800.00', '0.00', '0.00']],
    '9B CDNUR: against the B2CL invoice'
  );
  t.deepEqual(
    g.nil.map((r: Any) => [
      r.interState,
      r.registered,
      r.nil,
      r.exempt,
      r.nonGst,
    ]),
    [[false, false, '300.00', '200.00', '50.00']],
    '8: nil, exempt and non-GST'
  );
  t.deepEqual(
    g.hsn.map((r: Any) => [r.hsnCode, r.rate, r.quantity, ...tax(r)]),
    [
      ['0401', 0, 2, '200.00', '0.00', '0.00', '0.00'],
      ['1006', 0, 1, '300.00', '0.00', '0.00', '0.00'],
      ['4802', 12, 10, '1733.45', '0.00', '104.00', '104.00'],
      ['8471', 18, 159, '158099.95', '28260.00', '99.00', '99.00'],
    ],
    '12 HSN'
  );

  // Every table together = the register.
  const reg = await read('get_gst_register', { kind: 'sales', ...JULY });
  const sections = ['b2b', 'b2cl', 'b2cs', 'cdnr', 'cdnur'];
  for (const k of ['taxableValue', 'igst', 'cgst', 'sgst']) {
    const fromTables =
      sections.reduce((a, s) => a + n(g.totals[s][k]), 0) +
      (k === 'taxableValue'
        ? n(g.totals.nil.nil) + n(g.totals.nil.exempt) + n(g.totals.nil.nonGst)
        : 0);
    t.equal(
      Math.round(fromTables * 100) / 100,
      n(reg.total[k]),
      `tables 4–9: ${k} = the register`
    );
    t.equal(
      Math.round(
        (n(g.totals.hsn[k]) +
          (k === 'taxableValue' ? n(g.totals.nil.nonGst) : 0)) *
          100
      ) / 100,
      n(reg.total[k]),
      `table 12 (+ non-GST): ${k} = the register`
    );
  }
  t.deepEqual(
    g.notFilled.map((x: Any) => x.table),
    // #52: 6A is filled (exports); 9C (a note's amendment) named too.
    ['6B/6C', '11', '9A/9C/10', '13', '14/15'],
    'the tables left empty are named'
  );
  t.deepEqual(
    g.issues.map((i: Any) => i.code),
    ['PLACE_OF_SUPPLY_UNKNOWN'],
    'every item has its HSN code; the walk-in has no place'
  );

  const csv = await read('get_gstr1', { ...JULY, format: 'csv', table: 'b2b' });
  const lines = csv.csv.trim().split('\n');
  t.equal(
    lines[0],
    'GSTIN/UIN of Recipient,Receiver Name,Invoice Number,Invoice date,Invoice Value,Place Of Supply,Reverse Charge,Rate,Taxable Value,Integrated Tax Amount,Central Tax Amount,State/UT Tax Amount,Cess Amount',
    'B2B CSV header pinned'
  );
  t.equal(lines.length, 6, 'five B2B rows');
  t.equal(
    (await fails('get_gstr1', { ...JULY, format: 'csv' })).code,
    'VALIDATION_ERROR',
    'CSV needs the table'
  );
});

test('GSTR-3B (IN-GSTR-3B) by hand', async (t) => {
  const out = await read('get_statutory_form', {
    form: 'IN-GSTR-3B',
    ...JULY,
  });
  const v = (code: string) =>
    out.lines.find((l: Any) => l.code === code).amounts.current;
  t.deepEqual(
    ['3.1.a.tv', '3.1.a.igst', '3.1.a.cgst', '3.1.a.sgst', '3.1.a.cess'].map(v),
    ['159833.40', '28260.00', '203.00', '203.00', '0.00'],
    '3.1(a) outward taxable supplies'
  );
  t.deepEqual(
    [v('3.1.c.tv'), v('3.1.e.tv')],
    ['500.00', '50.00'],
    '3.1(c) nil and exempt, 3.1(e) non-GST'
  );
  t.deepEqual(
    [
      '4.A.5.igst',
      '4.A.5.cgst',
      '4.A.5.sgst',
      '4.C.igst',
      '4.C.cgst',
      '4.C.sgst',
    ].map(v),
    ['576.00', '192.00', '192.00', '576.00', '192.00', '192.00'],
    '4(A)(5) all other ITC = 4(C) net'
  );
  t.deepEqual(
    ['5.a.inter', '5.a.intra', '5.b.inter', '5.b.intra'].map(v),
    ['0.00', '500.00', '250.00', '0.00'],
    '5: exempt inward intra-state, non-GST inward inter-state'
  );
  const reg = await read('get_gst_register', { kind: 'purchase', ...JULY });
  t.deepEqual(
    [v('4.A.5.igst'), v('4.A.5.cgst'), v('4.A.5.sgst')],
    [reg.total.igst, reg.total.cgst, reg.total.sgst],
    '4(A)(5) = the purchase register'
  );
  const none = out.lines
    .filter((l: Any) => l.source?.kind === 'none' || l.kind === 'none')
    .map((l: Any) => l.code);
  t.ok(
    none.includes('6.1') && none.includes('4.B'),
    '6.1 and 4(B) are left empty, with why'
  );
  t.equal(out.form.status, 'preview', 'preview');

  const list = await read('list_statutory_forms', {});
  t.deepEqual(
    list.forms
      .filter((f: Any) => f.country === 'India')
      .map((f: Any) => [f.id, f.applies]),
    [
      ['IN-SCH3-BS', true],
      ['IN-SCH3-PL', true],
      ['IN-GSTR-3B', true],
    ],
    'the three India forms apply'
  );
  const def = list.forms.find((f: Any) => f.id === 'IN-GSTR-3B');
  t.deepEqual(
    [def.coverage?.unmapped ?? [], def.issues ?? []],
    [[], []],
    'a valid definition, nothing to cover'
  );
});

test('set_party_gst: a GSTIN does not change under posted invoices', async (t) => {
  const posted = async (party: string) => {
    let total = 0;
    for (const schemaName of ['SalesInvoice', 'PurchaseInvoice']) {
      total += (
        await fyo.db.getAllRaw(schemaName, {
          fields: ['name'],
          filters: { party, submitted: true, cancelled: false },
        })
      ).length;
    }
    return total;
  };
  const b2bBefore = (await read('get_gstr1', JULY)).b2b;

  const buyer = await posted('Gst Buyer Local');
  t.ok(buyer > 0, 'Gst Buyer Local has posted invoices');
  for (const gstinValue of [gstin('29', 'AAACG0009Z'), null]) {
    const e = await fails('set_party_gst', {
      party: 'Gst Buyer Local',
      gstin: gstinValue,
    });
    t.deepEqual(
      [
        e.code,
        e.details?.field ?? e.field,
        e.message.includes(`has ${buyer} posted`),
      ],
      ['BUSINESS_RULE_VIOLATION', 'gstin', true],
      `a ${
        gstinValue ? 'new' : 'removed'
      } GSTIN under ${buyer} posted invoices: refused, with the count`
    );
  }
  t.equal(
    (await fyo.db.get('Party', 'Gst Buyer Local')).gstin,
    gstin('29', 'BBBCG0002B'),
    'its GSTIN unchanged'
  );

  // Lead r14: the core refuses it on every path (the UI saves the model).
  const syncFails = async (change: (d: Any) => Promise<void>) => {
    const doc = await fyo.doc.getDoc('Party', 'Gst Buyer Local', {
      skipDocumentCache: true,
    });
    await change(doc);
    try {
      await doc.sync();
    } catch (err) {
      return err as Any;
    }
    throw new Error('Party.sync did not fail');
  };
  const viaModel = await syncFails((d) =>
    d.set('gstin', gstin('29', 'AAACG0009Z'))
  );
  t.deepEqual(
    [
      viaModel.code,
      viaModel.invoices?.sales + viaModel.invoices?.purchase,
      viaModel.message.includes(`has ${buyer} posted`),
      /create a new party/.test(viaModel.message),
    ],
    ['GSTIN_LOCKED', buyer, true, true],
    'on the model: a new GSTIN refused, GSTIN_LOCKED with the count'
  );
  const viaType = await syncFails((d) => d.set('gstType', 'Unregistered'));
  t.deepEqual(
    [viaType.code, /to none/.test(viaType.message)],
    ['GSTIN_LOCKED', true],
    'on the model: Unregistered (beforeSync clears the GSTIN) refused too'
  );
  t.deepEqual(
    [
      (await fyo.db.get('Party', 'Gst Buyer Local')).gstin,
      (await fyo.db.get('Party', 'Gst Buyer Local')).gstType,
    ],
    [gstin('29', 'BBBCG0002B'), 'Registered Regular'],
    'the party unchanged'
  );
  const other = await fyo.doc.getDoc('Party', 'Gst Buyer Local', {
    skipDocumentCache: true,
  });
  await other.set('email', 'gst-buyer-local@example.com');
  await other.sync();
  t.pass('another field of the party, the same GSTIN: saved');

  // Unregistered <-> Consumer: no GSTIN either way, nothing moves.
  t.ok(
    (await posted('Gst Retail Local')) > 0,
    'Gst Retail Local has posted sales'
  );
  const toUnreg = await write('set_party_gst', {
    party: 'Gst Retail Local',
    gstType: 'Unregistered',
  });
  t.deepEqual(
    [toUnreg.changed, toUnreg.before, toUnreg.after],
    [
      true,
      { gstin: null, gstType: 'Consumer' },
      { gstin: null, gstType: 'Unregistered' },
    ],
    'Consumer to Unregistered: allowed'
  );
  const audit = await fyo.db.get('AuditRecord', toUnreg.auditRecord);
  t.deepEqual(
    [
      audit.kind,
      audit.source,
      audit.targetType,
      audit.targetName,
      JSON.parse(audit.before as string),
      JSON.parse(audit.after as string),
    ],
    [
      'PartyGstChanged',
      'set_party_gst',
      'Party',
      'Gst Retail Local',
      { gstin: null, gstType: 'Consumer' },
      { gstin: null, gstType: 'Unregistered' },
    ],
    'audited, before and after'
  );
  await write('set_party_gst', {
    party: 'Gst Retail Local',
    gstType: 'Consumer',
  });
  t.deepEqual(
    (await read('get_gstr1', JULY)).b2b,
    b2bBefore,
    'GSTR-1 unchanged'
  );

  // A party with nothing posted: the GSTIN can be set and removed.
  await write('create_party', { name: 'Gst New Supplier', role: 'Supplier' });
  const NEW_GSTIN = gstin('33', 'AAACG0007B');
  const key = {
    idempotencyKey: 'gst-set-new-supplier',
    agentId: 'gst-agent',
    reason: 'GST test',
  };
  const set = await read('set_party_gst', {
    ...key,
    party: 'Gst New Supplier',
    gstin: NEW_GSTIN.toLowerCase(),
  });
  t.deepEqual(
    [set.changed, set.before, set.after, set.party.gstin, set.party.gstType],
    [
      true,
      { gstin: null, gstType: 'Unregistered' },
      { gstin: NEW_GSTIN, gstType: 'Registered Regular' },
      NEW_GSTIN,
      'Registered Regular',
    ],
    'no posted invoices: the GSTIN set, in capitals, Registered Regular'
  );
  const again = await read('set_party_gst', {
    ...key,
    party: 'Gst New Supplier',
    gstin: NEW_GSTIN.toLowerCase(),
  });
  t.deepEqual(
    [again.auditRecord, again.after],
    [set.auditRecord, set.after],
    'the same call again: its result, one audit record'
  );
  t.equal(
    (
      await fyo.db.getAllRaw('AuditRecord', {
        fields: ['name'],
        filters: { kind: 'PartyGstChanged', targetName: 'Gst New Supplier' },
      })
    ).length,
    1,
    'one PartyGstChanged record for it'
  );
  const same = await write('set_party_gst', {
    party: 'Gst New Supplier',
    gstin: NEW_GSTIN,
  });
  t.deepEqual(
    [same.changed, same.auditRecord],
    [false, null],
    'the same GSTIN: no change, no record'
  );
  const bad = (input: Record<string, unknown>) =>
    fails('set_party_gst', { party: 'Gst New Supplier', ...input });
  const wrongCheck = `${NEW_GSTIN.slice(0, 14)}${
    NEW_GSTIN.endsWith('A') ? 'B' : 'A'
  }`;
  t.deepEqual(
    [
      (await bad({ gstin: wrongCheck })).code,
      (await bad({ gstin: NEW_GSTIN, gstType: 'Consumer' })).code,
      (await bad({ gstType: 'Consumer' })).code,
      (await bad({})).code,
      (
        await fails('set_party_gst', {
          party: 'Gst Nobody',
          gstType: 'Consumer',
        })
      ).code,
    ],
    [
      'VALIDATION_ERROR',
      'VALIDATION_ERROR',
      'VALIDATION_ERROR',
      'VALIDATION_ERROR',
      'NOT_FOUND',
    ],
    'a wrong check character, a Consumer with a GSTIN, Consumer while it has one, nothing given, no such party: refused'
  );
  const cleared = await write('set_party_gst', {
    party: 'Gst New Supplier',
    gstin: null,
  });
  t.deepEqual(
    cleared.after,
    { gstin: null, gstType: 'Unregistered' },
    'gstin null: Unregistered again'
  );
  t.equal(
    (await bad({ gstType: 'Registered Regular' })).code,
    'VALIDATION_ERROR',
    'Registered Regular without a GSTIN: refused'
  );
});

test('verifier-2 r71 note 2: the core refusing the save is still a field error on gstin', async (t) => {
  let e: Any = null;
  await withSaveRefused(
    fyo,
    'Party',
    'a core refusal on save (test)',
    async () => {
      e = await fails('set_party_gst', {
        party: 'Gst New Supplier',
        gstin: gstin('33', 'AAACG0010D'),
      });
    }
  );
  t.deepEqual(
    [e?.code, e?.details?.field, /a core refusal on save/.test(e?.message)],
    ['VALIDATION_ERROR', 'gstin', true],
    `a field error on gstin, in the core's words (${e?.message})`
  );
  t.equal(
    (await fyo.getValue('Party', 'Gst New Supplier', 'gstin')) ?? null,
    null,
    'nothing saved'
  );
});

test('lead r72: a save the database refuses is EXECUTION_ERROR, and its text (the GSTIN in the statement) is not returned or stored', async (t) => {
  const SECRET_GSTIN = gstin('33', 'AAACG0009C');
  const key = 'gst-set-db-refused';
  let e: Any = null;
  await withUpdateBlocked(fyo, 'Party', 'Gst New Supplier', async () => {
    try {
      await read('set_party_gst', {
        idempotencyKey: key,
        agentId: 'gst-agent',
        reason: 'GST test',
        party: 'Gst New Supplier',
        gstin: SECRET_GSTIN,
      });
    } catch (err) {
      e = err;
    }
  });
  t.deepEqual(
    [e?.code, e?.message],
    ['EXECUTION_ERROR', DATABASE_ERROR_MESSAGE],
    'the fixed message, not a field error'
  );
  t.notOk(
    JSON.stringify([e?.message, e?.details]).includes(SECRET_GSTIN),
    'the answer does not carry the GSTIN'
  );
  const stored = await storedError(fyo, key);
  t.ok(
    stored.includes('EXECUTION_ERROR') && !stored.includes(SECRET_GSTIN),
    'nor does the stored error'
  );
  t.equal(
    (await fyo.getValue('Party', 'Gst New Supplier', 'gstin')) ?? null,
    null,
    'nothing saved'
  );
});

test('place of supply: read from the invoice, guarded in the core', async (t) => {
  const contact = (party: string, state: string, city = 'Synthetic City') =>
    write('set_party_contact', {
      party,
      address: {
        addressLine1: '1 Synthetic Road',
        city,
        state,
        country: 'India',
      },
    });
  const failsContact = async (party: string, state: string, city?: string) => {
    try {
      await contact(party, state, city);
    } catch (e) {
      return e as Any;
    }
    throw new Error('set_party_contact did not fail');
  };
  const rowOf = async (invoice: string) =>
    (await read('get_gst_register', { kind: 'sales', ...JULY })).rows.find(
      (r: Any) => r.invoice === invoice
    );

  // A sale posted with its address kept on it (#50).
  await write('create_party', {
    name: 'Gst Moving Customer',
    role: 'Customer',
  });
  await contact('Gst Moving Customer', 'Karnataka');
  const kept = await sale('Gst Moving Customer', '2026-07-20', [
    ['Gst Widget', 1, '100.00', 'GST-18'],
  ]);
  await post([{ schemaName: 'SalesInvoice', name: kept }]);
  const keptBefore = await rowOf(kept);
  t.deepEqual(
    [keptBefore.partyState, keptBefore.placeOfSupply, keptBefore.interState],
    ['Karnataka', 'Karnataka', false],
    'posted in Karnataka'
  );
  const moved = await contact('Gst Moving Customer', 'Tamil Nadu');
  t.deepEqual(
    moved.changed,
    ['address'],
    'its invoices keep their address: the move is allowed'
  );
  t.deepEqual(
    await rowOf(kept),
    keptBefore,
    'and the register still reads Karnataka for that sale, from the invoice'
  );

  // A sale as one posted before #50: no snapshot, so the register reads
  // the live address, and the core refuses to move it.
  await write('create_party', { name: 'Gst Old Customer', role: 'Customer' });
  await contact('Gst Old Customer', 'Karnataka');
  const old = await sale('Gst Old Customer', '2026-07-21', [
    ['Gst Widget', 1, '100.00', 'GST-18'],
  ]);
  await post([{ schemaName: 'SalesInvoice', name: old }]);
  await fyo.db.update('SalesInvoice', {
    name: old,
    partyAddressSnapshot: null,
  });
  t.equal(
    (await fyo.db.get('SalesInvoice', old)).partyAddressSnapshot ?? null,
    null,
    'its snapshot cleared, as before #50'
  );
  const oldBefore = await rowOf(old);
  const addressName = (await fyo.db.get('Party', 'Gst Old Customer'))
    .address as string;

  const e = await failsContact('Gst Old Customer', 'Tamil Nadu');
  t.deepEqual(
    [
      e.code,
      e.details?.coreCode,
      /Gst Old Customer from Karnataka to Tamil Nadu/.test(e.message),
      /1 posted invoice or note \(1 sales, 0 purchase\)/.test(e.message),
      /create a new party/.test(e.message),
    ],
    ['BUSINESS_RULE_VIOLATION', 'PLACE_OF_SUPPLY_LOCKED', true, true, true],
    'set_party_contact: refused by the core, with the count and what to do'
  );
  t.equal(
    (await fyo.db.get('Address', addressName)).state,
    'Karnataka',
    'the address unchanged (rolled back)'
  );
  t.deepEqual(await rowOf(old), oldBefore, 'the register unchanged');
  t.deepEqual(
    (await contact('Gst Old Customer', 'Karnataka', 'Another City')).changed,
    ['address'],
    'another field of the address, the same state: allowed'
  );

  // On the models directly (the UI, a CSV import).
  const address = await fyo.doc.getDoc('Address', addressName);
  await address.set('state', 'Kerala');
  let code = '';
  try {
    await address.sync();
  } catch (err) {
    code = (err as Any).code;
  }
  t.equal(code, 'PLACE_OF_SUPPLY_LOCKED', 'Address: a new state refused');
  const party = await fyo.doc.getDoc('Party', 'Gst Old Customer');
  await party.set('address', null);
  code = '';
  try {
    await party.sync();
  } catch (err) {
    code = (err as Any).code;
  }
  t.equal(
    code,
    'PLACE_OF_SUPPLY_LOCKED',
    'Party: dropping the address (Karnataka to none) refused'
  );
  t.equal(
    (await fyo.db.get('Party', 'Gst Old Customer')).address,
    addressName,
    'the party keeps its address'
  );

  // A party with nothing posted is free; a cancelled invoice frees it too.
  await write('create_party', { name: 'Gst Fresh Customer', role: 'Customer' });
  await contact('Gst Fresh Customer', 'Karnataka');
  t.deepEqual(
    (await contact('Gst Fresh Customer', 'Kerala')).changed,
    ['address'],
    'nothing posted: allowed'
  );
});

test('GSTR-3B warns of journal entries on the GST accounts', async (t) => {
  const form3b = () =>
    read('get_statutory_form', { form: 'IN-GSTR-3B', ...JULY });
  const before = await form3b();
  const jeWarnings = (out: Any) =>
    out.warnings.filter((w: Any) => w.code === 'GST_JOURNAL_ENTRIES');
  t.deepEqual(jeWarnings(before), [], 'none before');
  t.ok(
    before.warnings.some(
      (w: Any) =>
        w.code === 'PLACE_OF_SUPPLY_UNKNOWN' &&
        w.column === 'current' &&
        w.statement === 'gstr3b'
    ),
    "the register's issues are shown too"
  );

  const [bank, cash] = await Promise.all(
    ['Bank', 'Cash'].map(
      async (accountType) =>
        (
          (await fyo.db.getAllRaw('Account', {
            fields: ['name'],
            filters: { accountType, isGroup: false },
          })) as { name: string }[]
        )[0].name
    )
  );
  const je = async (date: string, ref: string, lines: Any[]) => ({
    schemaName: 'JournalEntry',
    name: (
      await write('create_draft_journal_entry', {
        date,
        referenceNumber: ref,
        userRemark: `synthetic ${ref}`,
        lines,
      })
    ).name as string,
  });
  const tax = await je('2026-07-31', 'GST-PAY-1', [
    { account: 'CGST', debit: '150' },
    { account: 'SGST', debit: '150' },
    { account: bank, credit: '300' },
  ]);
  await post([
    tax,
    await je('2026-07-15', 'CASH-1', [
      { account: cash, debit: '500' },
      { account: bank, credit: '500' },
    ]),
    await je('2026-08-05', 'GST-PAY-2', [
      { account: 'IGST', debit: '70' },
      { account: bank, credit: '70' },
    ]),
  ]);

  const after = await form3b();
  t.deepEqual(
    jeWarnings(after).map((w: Any) => [
      w.column,
      w.count,
      w.journalEntries,
      w.debit,
      w.credit,
    ]),
    [['current', 1, [tax.name], '300.00', '0.00']],
    "July's tax entry only (not August's, not one off the GST accounts): count and totals"
  );
  t.ok(
    /1 journal entry in the period posts to the GST accounts \(debit 300\.00, credit 0\.00\)/.test(
      jeWarnings(after)[0].message
    ),
    'the message says how many and how much'
  );
  t.deepEqual(
    after.lines.map((l: Any) => l.amounts.current),
    before.lines.map((l: Any) => l.amounts.current),
    'the return itself unchanged'
  );
  const sch3 = await read('get_statutory_form', {
    form: 'IN-SCH3-BS',
    asOf: '2026-07-31',
  });
  t.deepEqual(sch3.warnings, [], 'a form without such statements: none');
});

test('verifier-2 r18: the taxable value is what the tax was charged on', async (t) => {
  const OCT = { fromDate: '2026-10-01', toDate: '2026-10-31' };
  const expense = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      orderBy: 'name',
    })) as { name: string }[]
  ).find((a) => a.name === 'Sales Expenses')?.name;
  t.ok(expense, 'the India chart has Sales Expenses');

  // Loyalty points redeemed: #122, they come off the value taxed (the
  // 100 carries 15.25 of IGST), and the customer still owes 1,080.
  await write('create_loyalty_program', {
    name: 'Gst Points',
    fromDate: '2026-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 1,
    expiryDays: 365,
    expenseAccount: expense,
  });
  await write('set_customer_loyalty_program', {
    party: 'Gst Buyer Mumbai',
    program: 'Gst Points',
  });
  const earn = await sale('Gst Buyer Mumbai', '2026-09-10', [
    ['Gst Widget', 1, '1000.00', 'IGST-18'],
  ]);
  await post([{ schemaName: 'SalesInvoice', name: earn }]);
  const redeem = (
    await write('create_draft_sales_invoice', {
      party: 'Gst Buyer Mumbai',
      date: '2026-10-05',
      items: [
        { item: 'Gst Widget', quantity: 1, rate: '1000.00', tax: 'IGST-18' },
      ],
      redeemLoyaltyPoints: 100,
    })
  ).name as string;
  await post([{ schemaName: 'SalesInvoice', name: redeem }]);

  // An invoice-level discount (not after tax): #122, spread over the lines
  // by amount (100 and 50), each taxed on what is left.
  await write('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: expense,
  });
  const disc = await sale('Gst Buyer Local', '2026-10-06', [
    ['Gst Widget', 1, '1000.00', 'GST-18'],
    ['Gst Paper', 1, '500.00', 'GST-12'],
  ]);
  const doc = await fyo.doc.getDoc('SalesInvoice', disc);
  await doc.set('setDiscountAmount', true);
  await doc.set('discountAfterTax', false);
  await doc.set('discountAmount', fyo.pesa('150.00'));
  await doc.sync();
  await post([{ schemaName: 'SalesInvoice', name: disc }]);

  const reg = await read('get_gst_register', { kind: 'sales', ...OCT });
  const pick = (invoice: string) =>
    reg.rows
      .filter((r: Any) => r.invoice === invoice)
      .map((r: Any) => [
        r.rate,
        r.taxableValue,
        r.igst,
        r.cgst,
        r.sgst,
        r.afterTaxAdjustment,
        r.invoiceValue,
      ]);
  t.deepEqual(
    pick(redeem),
    [[18, '915.25', '164.75', '0.00', '0.00', '0.00', '1080.00']],
    'points redeemed (#122): value 1,000 − 84.75, IGST 164.75; 1,080 owed'
  );
  t.deepEqual(
    pick(disc),
    [
      [18, '900.00', '0.00', '81.00', '81.00', '0.00', '1566.00'],
      [12, '450.00', '0.00', '27.00', '27.00', '0.00', '1566.00'],
    ],
    'an invoice-level discount (#122): each rate at its value less its share'
  );
  t.deepEqual(
    reg.issues
      .filter((i: Any) => i.code === 'AFTER_TAX_REDUCTION')
      .map((i: Any) => i.invoice)
      .sort(),
    [],
    'neither named in issues: nothing is settled after tax'
  );
  // verifier-2 r19 note 2: the register's total carries the adjustments.
  const rowsAdjustment = reg.rows.reduce(
    (a: number, r: Any) => a + n(r.afterTaxAdjustment),
    0
  );
  t.deepEqual(
    [reg.total.afterTaxAdjustment, Math.round(rowsAdjustment * 100) / 100],
    ['0.00', 0],
    "the total's after-tax adjustment: 0.00, the rows' sum"
  );

  // Every taxable row, July to October: its tax is its rate × its value.
  const all = await read('get_gst_register', {
    kind: 'sales',
    fromDate: '2026-07-01',
    toDate: '2026-10-31',
  });
  const off = all.rows
    .filter((r: Any) => r.supply === 'taxable')
    .filter(
      (r: Any) =>
        Math.abs(
          n(r.igst) + n(r.cgst) + n(r.sgst) - (n(r.taxableValue) * r.rate) / 100
        ) > 0.015
    )
    .map((r: Any) => r.invoice);
  t.deepEqual(off, [], 'tax = rate × value on every taxable row (to a cent)');
  const byInvoice = new Map<string, number>();
  for (const r of all.rows) {
    byInvoice.set(
      r.invoice,
      (byInvoice.get(r.invoice) ?? 0) +
        n(r.taxableValue) +
        n(r.igst) +
        n(r.cgst) +
        n(r.sgst) +
        n(r.cess) +
        n(r.otherTax) +
        n(r.afterTaxAdjustment)
    );
  }
  const unequal = all.rows
    .filter(
      (r: Any) =>
        Math.abs((byInvoice.get(r.invoice) ?? 0) - n(r.invoiceValue)) > 0.001
    )
    .map((r: Any) => r.invoice);
  t.deepEqual(
    unequal,
    [],
    'per invoice: values + tax + afterTaxAdjustment = the invoice value'
  );

  const g1 = await read('get_gstr1', OCT);
  t.deepEqual(
    g1.b2b
      .map((r: Any) => [r.invoice, r.rate, r.taxableValue])
      .sort((a: Any, b: Any) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1)),
    [
      [redeem, 18, '915.25'],
      [disc, 12, '450.00'],
      [disc, 18, '900.00'],
    ].sort((a: Any, b: Any) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1)),
    'GSTR-1 B2B: the values taxed'
  );
  const g3 = await read('get_statutory_form', { form: 'IN-GSTR-3B', ...OCT });
  t.equal(
    g3.lines.find((l: Any) => l.code === '3.1.a.tv').amounts.current,
    '2265.25',
    'GSTR-3B 3.1(a): 2,265.25, the values taxed'
  );
  await write('update_accounting_settings', { enableDiscounting: false });
});

/**
 * As a company file posted before #122: the points and an invoice-level
 * discount left the tax base alone (Invoice.taxBaseWay 'old') while `fn`
 * posts.
 */
async function postedBefore122<T>(fn: () => Promise<T>): Promise<T> {
  const proto = Invoice.prototype as { taxBaseWay: Invoice['taxBaseWay'] };
  const was = proto.taxBaseWay;
  proto.taxBaseWay = async function (this: Invoice) {
    return this.keepsStoredAmounts ? await was.call(this) : 'old';
  };
  try {
    return await fn();
  } finally {
    proto.taxBaseWay = was;
  }
}

test('b122: invoices posted before #122 keep their after-tax adjustment, named in issues', async (t) => {
  const DEC = { fromDate: '2026-12-01', toDate: '2026-12-31' };
  await write('update_accounting_settings', { enableDiscounting: true });
  const { redeem, disc } = await postedBefore122(async () => {
    const redeem = (
      await write('create_draft_sales_invoice', {
        party: 'Gst Buyer Mumbai',
        date: '2026-12-03',
        items: [
          { item: 'Gst Widget', quantity: 1, rate: '1000.00', tax: 'IGST-18' },
        ],
        redeemLoyaltyPoints: 100,
      })
    ).name as string;
    await post([{ schemaName: 'SalesInvoice', name: redeem }]);
    const disc = await sale('Gst Buyer Local', '2026-12-04', [
      ['Gst Widget', 1, '1000.00', 'GST-18'],
      ['Gst Paper', 1, '500.00', 'GST-12'],
    ]);
    const doc = await fyo.doc.getDoc('SalesInvoice', disc);
    await doc.set('setDiscountAmount', true);
    await doc.set('discountAfterTax', false);
    await doc.set('discountAmount', fyo.pesa('150.00'));
    await doc.sync();
    await post([{ schemaName: 'SalesInvoice', name: disc }]);
    return { redeem, disc };
  });

  const reg = await read('get_gst_register', { kind: 'sales', ...DEC });
  const pick = (invoice: string) =>
    reg.rows
      .filter((r: Any) => r.invoice === invoice)
      .map((r: Any) => [r.rate, r.taxableValue, r.afterTaxAdjustment]);
  t.deepEqual(
    pick(redeem),
    [[18, '1000.00', '-100.00']],
    'points, posted the old way: value 1,000 (as taxed), -100 apart'
  );
  t.deepEqual(
    pick(disc),
    [
      [18, '1000.00', '-150.00'],
      [12, '500.00', '0.00'],
    ],
    'an invoice-level discount, posted the old way: -150 apart'
  );
  t.deepEqual(
    reg.issues
      .filter((i: Any) => i.code === 'AFTER_TAX_REDUCTION')
      .map((i: Any) => i.invoice)
      .sort(),
    [redeem, disc].sort(),
    'both named in issues'
  );
  t.equal(
    reg.total.afterTaxAdjustment,
    '-250.00',
    "the total's after-tax adjustment: -250.00"
  );
  await write('update_accounting_settings', { enableDiscounting: false });
});

test('lead r26: the register raises HSN_MISSING per sales line; GSTR-1 and GSTR-3B show it once', async (t) => {
  const NOV = { fromDate: '2026-11-01', toDate: '2026-11-30' };
  for (const name of ['Gst Cable', 'Gst Cord']) {
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      incomeAccount: 'Sales',
      expenseAccount: 'Cost of Goods Sold',
      rate: '200.00',
      tax: 'GST-18',
    });
  }
  // Lines 2 and 4 have no HSN code; line 3 is non-GST (no template), which
  // needs none; line 1 has one.
  const s1 = await sale('Gst Buyer Local', '2026-11-03', [
    ['Gst Widget', 1, '1000.00', 'GST-18'],
    ['Gst Cable', 2, '200.00', 'GST-18'],
    ['Gst Deposit', 1, '50.00', null],
    ['Gst Cord', 1, '200.00', 'GST-18'],
  ]);
  const s2 = await sale('Gst Buyer Mumbai', '2026-11-04', [
    ['Gst Cable', 3, '200.00', 'IGST-18'],
  ]);
  const b1 = await bill('Gst Supplier Chennai', '2026-11-05', [
    ['Gst Cable', 4, '150.00', 'IGST-18'],
  ]);
  await post([
    { schemaName: 'SalesInvoice', name: s1 },
    { schemaName: 'SalesInvoice', name: s2 },
    { schemaName: 'PurchaseInvoice', name: b1 },
  ]);
  const c1 = await note('SalesInvoice', s2, '2026-11-20', [
    { item: 'Gst Cable', quantity: 1 },
  ]);
  await post([{ schemaName: 'SalesInvoice', name: c1 }]);

  const hsnIssues = (issues: Any[]) =>
    issues
      .filter((i: Any) => i.code === 'HSN_MISSING')
      .map((i: Any) => [i.invoice, i.message, i.line, i.item]);
  const expected = (
    [
      [s1, 2, 'Gst Cable'],
      [s1, 4, 'Gst Cord'],
      [s2, 1, 'Gst Cable'],
      [c1, 1, 'Gst Cable'],
    ] as const
  ).map(([inv, line, item]) => [
    inv,
    `${inv}: line ${line} (${item}) has no HSN/SAC code; GSTR-1 table 12 lists it without one.`,
    line,
    item,
  ]);

  const reg = await read('get_gst_register', { kind: 'sales', ...NOV });
  t.deepEqual(
    hsnIssues(reg.issues),
    expected,
    'the register: one issue per taxed sales line without a code, naming the invoice, line and item (in the message and as line/item, lead r27); none for the non-GST line or the coded one'
  );
  t.ok(
    reg.issues.every(
      (i: Any) =>
        Object.keys(i).sort().join() ===
        (i.code === 'HSN_MISSING'
          ? 'code,invoice,item,line,message'
          : 'code,invoice,message')
    ),
    "the register's issues keep one shape; HSN_MISSING adds line and item"
  );
  const purchases = await read('get_gst_register', {
    kind: 'purchase',
    ...NOV,
  });
  t.deepEqual(
    hsnIssues(purchases.issues),
    [],
    'purchases: none (no return lists their HSN codes)'
  );

  const g = await read('get_gstr1', NOV);
  t.deepEqual(
    hsnIssues(g.issues),
    expected,
    "GSTR-1: the register's HSN issues, once each (not added again)"
  );
  t.deepEqual(g.issues, reg.issues, "GSTR-1's issues are the register's");
  const noCode = g.hsn.filter((r: Any) => !r.hsnCode);
  t.deepEqual(
    noCode.map((r: Any) => [r.rate, r.quantity, r.taxableValue]),
    [[18, 5, '1000.00']],
    'table 12: the uncoded lines once, 2 + 1 + 3 − 1 = 5 units, 1,000.00'
  );
  for (const k of ['taxableValue', 'igst', 'cgst', 'sgst']) {
    t.equal(
      Math.round(
        (n(g.totals.hsn[k]) +
          (k === 'taxableValue' ? n(g.totals.nil.nonGst) : 0)) *
          100
      ) / 100,
      n(reg.total[k]),
      `table 12 (+ non-GST): ${k} = the register, nothing counted twice`
    );
  }

  const form = await read('get_statutory_form', {
    form: 'IN-GSTR-3B',
    ...NOV,
  });
  t.deepEqual(
    form.warnings
      .filter((w: Any) => w.code === 'HSN_MISSING')
      .map((w: Any) => [w.invoice, w.message, w.line, w.item]),
    expected,
    "GSTR-3B: the register's HSN issues among its warnings, with line and item"
  );
});

test('the views: the tools, behind the approver token', async (t) => {
  const view = (
    route: ViewRoute,
    query: Record<string, string>,
    token: string | null = APPROVER_TOKEN
  ) =>
    handleViewRequest(
      {
        method: 'GET',
        route,
        query,
        headers: token ? { authorization: `Bearer ${token}` } : {},
      },
      { getFyo: () => fyo }
    );
  const q = { from: JULY.fromDate, to: JULY.toDate };
  const reg = await view('gst-register', { kind: 'sales', ...q });
  t.equal(reg.status, 200, 'gst-register 200');
  t.deepEqual(
    (reg.payload as Any).gstRegister,
    await read('get_gst_register', { kind: 'sales', ...JULY }),
    'gst-register = get_gst_register'
  );
  const g1 = await view('gstr-1', q);
  t.deepEqual(
    (g1.payload as Any).gstr1,
    await read('get_gstr1', JULY),
    'gstr-1 = get_gstr1'
  );
  const csv = await view('gstr-1', { ...q, format: 'csv', table: 'hsn' });
  t.equal(
    (csv.payload as Any).gstr1.csv.split('\n')[0],
    'HSN,UQC,Total Quantity,Rate,Total Value,Taxable Value,Integrated Tax Amount,Central Tax Amount,State/UT Tax Amount,Cess Amount',
    'the HSN table as CSV'
  );
  t.deepEqual(
    [
      (await view('gstr-1', q, null)).status,
      (await view('gstr-1', q, 'wrong-token')).status,
      (await view('gst-register', { kind: 'both', ...q })).status,
      (await view('gstr-1', { from: q.to, to: q.from })).status,
    ],
    [401, 401, 400, 400],
    'no token, a wrong token, a bad kind, a reversed period: refused'
  );
});

test('HSN codes, and a company outside India', async (t) => {
  t.deepEqual(
    [401, '1006', 998314, 0, null, '84713010'].map(hsnCodeOf),
    ['0401', '1006', '998314', null, null, '84713010'],
    'an odd count of digits lost its leading zero'
  );
  // #54: closed now, not in a deferred cleanup test, so the books-sound
  // check sees the company.
  await fyo.close();
  const us = getTestFyo({ postingGate: approvalsPostingGate });
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(us, {
      country: 'United States',
      companyName: 'Gst Elsewhere Inc',
    }),
    us
  );
  for (const [tool, input] of [
    ['get_gst_register', { kind: 'sales', ...JULY }],
    ['get_gstr1', JULY],
  ] as const) {
    let code = '';
    try {
      await invokeAgentTool(us, tool, input);
    } catch (e) {
      code = (e as Any).code;
    }
    t.equal(code, 'BUSINESS_RULE_VIOLATION', `${tool}: India only`);
  }
  let gst = '';
  try {
    await invokeAgentTool(us, 'create_party', {
      idempotencyKey: 'gst-us-party',
      agentId: 'gst-agent',
      reason: 'GST test',
      name: 'Gst Elsewhere Customer',
      role: 'Customer',
      gstin: COMPANY_GSTIN,
    });
  } catch (e) {
    gst = (e as Any).code;
  }
  t.equal(gst, 'VALIDATION_ERROR', 'no GSTIN outside India');
  t.deepEqual(
    [
      us.models.Address === IndiaAddress,
      us.models.Address?.prototype instanceof IndiaAddress,
      us.models.Party?.prototype instanceof IndiaParty,
    ],
    [false, false, false],
    'outside India the guarded Address and Party models are not loaded'
  );
  await us.close();
});
