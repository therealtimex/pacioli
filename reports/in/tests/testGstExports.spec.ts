/**
 * #52 (lead core-task r43/r44), steps 3 and 4: exports in the GST register,
 * GSTR-1 (6A `exp`, 9B `cdnur` EXPWP / EXPWOP) and GSTR-3B 3.1(b).
 *
 * One synthetic Indian company (Karnataka) in June 2026:
 * - A: WOPAY, IGST-0, goods, 2 × 1,000; its shipping bill recorded after
 *   it posted;
 * - B: WPAY, IGST-18, goods, 1,000 (IGST 180); no bill: SHIPPING_BILL_MISSING;
 * - C: WPAY, IGST-18, a service (SAC 99…), 500 (IGST 90): no bill needed;
 * - U: WOPAY in USD at 83.25 (2 × 10 USD = 1,665.00), its bill at a customs
 *   rate of 82.90: 6A is at the invoice's rate (plan Q2);
 * - D, E: a credit note of one unit on A and on B;
 * - F: not an export, IGST-0 to an unregistered party in Maharashtra: still
 *   nil (table 8);
 * - G: a party abroad without gstExport, IGST-18: B2CS as before, with
 *   PLACE_OF_SUPPLY_UNKNOWN and the hint to set gstExport.
 *
 * Exports are in 6A and 12 only; every table together is the register's
 * total; the register's IGST is the ledger's.
 *
 * Synthetic company, parties, GSTIN, ARN, port codes and figures (rule 9).
 */
import { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ShippingBill } from 'models/regionalModels/in/ShippingBill';
import { ModelNameEnum } from 'models/types';
import { IN_GSTR_3B } from 'regional/forms/inGstr3b';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { EXPORT_PLACE_OF_SUPPLY, getGstRegister } from '../gstRegister';
import { getGstr1, getGstr3bFigures } from '../gstReturns';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const FROM = '2026-06-01';
const TO = '2026-06-30';
const FOREIGN = 'Harbour Imports LLC';
const FOREIGN_USD = 'Maple Freight Inc';
const ABROAD_NO_EXPORT = 'Fjord Design AS';
const OTHER_STATE = 'Konkan Retail';
const names: Record<string, string> = {};
const HSN: Record<string, string> = {
  'Export Widget': '84719000',
  Consulting: '998313',
};

async function party(
  name: string,
  address: Record<string, string>,
  extra: Record<string, unknown> = {}
) {
  const a = fyo.doc.getNewDoc(ModelNameEnum.Address, {
    addressLine1: '1 Example Street',
    ...address,
  });
  await a.sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name,
      role: 'Customer',
      address: a.name,
      ...extra,
    })
    .sync();
}

async function invoice(
  key: string,
  p: string,
  gstExport: string | null,
  lines: { item: string; qty: number; rate: number; tax: string }[],
  extra: Record<string, unknown> = {}
): Promise<Invoice> {
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: p,
    account: 'Debtors',
    date: parseCalendarDate('2026-06-10'),
    ...(gstExport ? { gstExport } : {}),
    ...extra,
  }) as Invoice;
  for (const l of lines) {
    await inv.append('items', {
      item: l.item,
      rate: fyo.pesa(l.rate),
      quantity: l.qty,
    });
    const row = (inv.items as Doc[]).at(-1) as Doc;
    await row.set('tax', l.tax);
    // The line's HSN/SAC (the Item model clears an item's own code when it
    // has no item group).
    await row.set('hsnCode', HSN[l.item]);
  }
  await inv.runFormulas();
  await inv.sync();
  await inv.submit();
  names[key] = inv.name!;
  return inv;
}

async function creditNote(key: string, of: Invoice, qty: number) {
  const ret = (withReturnReason(await of.getReturnDoc())) as Invoice;
  await ret.set('date', parseCalendarDate('2026-06-20'));
  for (const row of ret.items as Doc[]) await row.set('quantity', -qty);
  await ret.runFormulas();
  await ret.sync();
  await ret.submit();
  names[key] = ret.name!;
}

async function bill(of: string, values: Record<string, unknown>) {
  const b = fyo.doc.getNewDoc('ShippingBill', {
    salesInvoice: of,
    ...values,
  }) as ShippingBill;
  await b.sync();
}

test('setup: the company in Karnataka, the LUT, items, parties, the invoices', async () => {
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.set('gstin', '29AAAAA0000A1Z5');
  await s.set('exportLuts', [
    { arn: 'AD290000000001X', fromDate: '2026-04-01', toDate: '2027-03-31' },
  ]);
  await s.sync();
  for (const [name, hsnCode] of [
    ['Export Widget', '84719000'],
    ['Consulting', '998313'],
  ]) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        rate: fyo.pesa(1000),
        for: 'Sales',
        hsnCode,
      })
      .sync();
  }
  await party(FOREIGN, { city: 'Springfield', country: 'United States' });
  await party(
    FOREIGN_USD,
    { city: 'Toronto', country: 'Canada' },
    { currency: 'USD' }
  );
  await party(ABROAD_NO_EXPORT, { city: 'Bergen', country: 'Norway' });
  await party(OTHER_STATE, {
    city: 'Pune',
    state: 'Maharashtra',
    country: 'India',
  });

  const a = await invoice('A', FOREIGN, 'WOPAY', [
    { item: 'Export Widget', qty: 2, rate: 1000, tax: 'IGST-0' },
  ]);
  const b = await invoice('B', FOREIGN, 'WPAY', [
    { item: 'Export Widget', qty: 1, rate: 1000, tax: 'IGST-18' },
  ]);
  await invoice('C', FOREIGN, 'WPAY', [
    { item: 'Consulting', qty: 1, rate: 500, tax: 'IGST-18' },
  ]);
  await invoice(
    'U',
    FOREIGN_USD,
    'WOPAY',
    [{ item: 'Export Widget', qty: 2, rate: 10, tax: 'IGST-0' }],
    { exchangeRate: 83.25 }
  );
  await creditNote('D', a, 1);
  await creditNote('E', b, 1);
  await invoice('F', OTHER_STATE, null, [
    { item: 'Export Widget', qty: 1, rate: 1000, tax: 'IGST-0' },
  ]);
  await invoice('G', ABROAD_NO_EXPORT, null, [
    { item: 'Export Widget', qty: 1, rate: 1000, tax: 'IGST-18' },
  ]);

  // Bills recorded after the invoices posted.
  await bill(names.A, {
    portCode: 'INXYZ1',
    billNumber: 'SB-0001',
    billDate: parseCalendarDate('2026-06-12'),
  });
  await bill(names.U, {
    portCode: 'INABC4',
    billNumber: 'SB-0002',
    billDate: parseCalendarDate('2026-06-13'),
    customsRate: 82.9,
  });

  // X: an export billed, then cancelled. It keeps its bill (lead r45 2);
  // no register row, table or total may show either.
  const x = await invoice('X', FOREIGN, 'WPAY', [
    { item: 'Export Widget', qty: 3, rate: 1000, tax: 'IGST-18' },
  ]);
  await bill(names.X, {
    portCode: 'INXYZ1',
    billNumber: 'SB-0009',
    billDate: parseCalendarDate('2026-06-14'),
  });
  await x.cancel();
});

test('the register: exports are zeroRated, place of supply 96, inter-state, with their type and bill', async (t) => {
  const reg = await getGstRegister(fyo, {
    kind: 'sales',
    fromDate: FROM,
    toDate: TO,
  });
  const row = (k: string) => reg.rows.find((r) => r.invoice === names[k])!;
  for (const k of ['A', 'B', 'C', 'U', 'D', 'E']) {
    t.deepEqual(
      [row(k).supply, row(k).placeOfSupply, row(k).interState],
      ['zeroRated', EXPORT_PLACE_OF_SUPPLY, true],
      `${k}: zeroRated, 96-Other Countries, inter-state`
    );
  }
  t.deepEqual(
    [
      row('A').exportType,
      row('A').shippingBill?.portCode,
      row('A').shippingBill?.billNumber,
      row('A').shippingBill?.billDate,
    ],
    ['WOPAY', 'INXYZ1', 'SB-0001', '2026-06-12'],
    'A: WOPAY, its bill'
  );
  t.deepEqual(
    [row('B').exportType, row('B').shippingBill],
    ['WPAY', null],
    'B: WPAY, no bill'
  );
  t.deepEqual(
    [row('D').exportType, row('D').shippingBill],
    ['WOPAY', null],
    "D (A's note): WOPAY, no bill on a note"
  );
  t.equal(
    row('U').taxableValue,
    '1665.00',
    "U: 2 × 10 USD at the invoice's 83.25 = 1,665.00 (not the bill's 82.90)"
  );
  t.deepEqual(
    [row('F').supply, row('F').exportType, row('F').shippingBill],
    ['nil', null, null],
    'F: a non-export IGST-0 line is still nil'
  );
  t.equal(row('G').supply, 'taxable', 'G: no gstExport, taxable as before');

  const codes = (k: string) =>
    reg.issues.filter((i) => i.invoice === names[k]).map((i) => i.code);
  t.deepEqual(
    codes('B'),
    ['SHIPPING_BILL_MISSING'],
    'B: goods, no bill: SHIPPING_BILL_MISSING'
  );
  t.deepEqual(
    ['A', 'C', 'U', 'D', 'E'].flatMap(codes),
    [],
    'A, U (bills recorded), C (a service), D, E (notes): no issue; no PLACE_OF_SUPPLY_UNKNOWN for an export'
  );
  const g = reg.issues.find((i) => i.invoice === names.G)!;
  t.equal(g.code, 'PLACE_OF_SUPPLY_UNKNOWN', 'G: PLACE_OF_SUPPLY_UNKNOWN');
  t.ok(
    g.message.includes('Norway') &&
      g.message.includes('set gstExport (WPAY or WOPAY)'),
    `with the hint: ${g.message}`
  );

  // The register's IGST is the ledger's.
  const igst = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit', 'credit'],
      filters: { account: 'IGST', reverted: false },
    })) as Any[]
  ).reduce((a, r) => a + Number(r.credit) - Number(r.debit), 0);
  t.equal(
    Number(reg.total.igst),
    Math.round(igst * 100) / 100,
    `the register's IGST = the IGST account's movement (${igst})`
  );
});

test('GSTR-1: 6A exp per invoice and rate, notes in cdnur EXPWP / EXPWOP; never B2B, B2CL, B2CS or 8; in 12', async (t) => {
  const g = await getGstr1(fyo, FROM, TO);
  t.deepEqual(
    g.exp.map((r) => [
      r.invoice,
      r.exportType,
      r.placeOfSupply,
      r.rate,
      r.taxableValue,
      r.igst,
      r.portCode,
      r.shippingBillNo,
      r.shippingBillDate,
    ]),
    [
      [
        names.A,
        'WOPAY',
        EXPORT_PLACE_OF_SUPPLY,
        0,
        '2000.00',
        '0.00',
        'INXYZ1',
        'SB-0001',
        '2026-06-12',
      ],
      [
        names.B,
        'WPAY',
        EXPORT_PLACE_OF_SUPPLY,
        18,
        '1000.00',
        '180.00',
        null,
        null,
        null,
      ],
      [
        names.C,
        'WPAY',
        EXPORT_PLACE_OF_SUPPLY,
        18,
        '500.00',
        '90.00',
        null,
        null,
        null,
      ],
      [
        names.U,
        'WOPAY',
        EXPORT_PLACE_OF_SUPPLY,
        0,
        '1665.00',
        '0.00',
        'INABC4',
        'SB-0002',
        '2026-06-13',
      ],
    ],
    '6A: A, B, C, U; B and C with their IGST; the bills where recorded'
  );
  t.deepEqual(
    g.cdnur.map((r) => [
      r.invoice,
      r.against,
      r.urType,
      r.taxableValue,
      r.igst,
    ]),
    [
      [names.D, names.A, 'EXPWOP', '-1000.00', '0.00'],
      [names.E, names.B, 'EXPWP', '-1000.00', '-180.00'],
    ],
    '9B cdnur: the notes, EXPWOP and EXPWP, negative'
  );
  const exportNames = new Set(
    ['A', 'B', 'C', 'U', 'D', 'E'].map((k) => names[k])
  );
  t.notOk(
    [...g.b2b, ...g.b2cl, ...g.cdnr].some((r) => exportNames.has(r.invoice)),
    'no export in B2B, B2CL or CDNR'
  );
  t.deepEqual(
    g.b2cs.map((r) => [r.placeOfSupply, r.taxableValue]),
    [[null, '1000.00']],
    'B2CS: only G (place of supply unknown), no export'
  );
  t.deepEqual(
    g.nil.map((r) => [r.description, r.nil, r.exempt, r.nonGst]),
    [
      [
        'Inter-state supplies to unregistered persons',
        '1000.00',
        '0.00',
        '0.00',
      ],
    ],
    'table 8: only F, nil; no export'
  );
  t.ok(
    g.hsn.some((h) => h.hsnCode === '998313' && h.taxableValue === '500.00') &&
      g.hsn.some((h) => h.hsnCode === '84719000' && h.rate === 0),
    '12 (HSN): the exports are there'
  );
  t.notOk(
    g.notFilled.some((n) => n.table.includes('6A')),
    '6A is filled now'
  );
  t.ok(
    g.notFilled.some((n) => n.table === '6B/6C'),
    '6B/6C stay not filled'
  );

  // Every table together = the register's total.
  const sum = (rows: Any[], k: string) =>
    rows.reduce((a, r) => a + Number(r[k]), 0);
  const tables = [g.b2b, g.b2cl, g.b2cs, g.exp, g.cdnr, g.cdnur];
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const taxable =
    tables.reduce((a, rows) => a + sum(rows, 'taxableValue'), 0) +
    sum(g.nil, 'nil') +
    sum(g.nil, 'exempt') +
    sum(g.nil, 'nonGst');
  t.equal(
    r2(taxable),
    Number(g.total.taxableValue),
    `taxable value: the tables = the register (${g.total.taxableValue})`
  );
  t.equal(
    r2(tables.reduce((a, rows) => a + sum(rows, 'igst'), 0)),
    Number(g.total.igst),
    `IGST: the tables = the register (${g.total.igst})`
  );
  t.equal(
    g.totals.exp.taxableValue,
    '5165.00',
    '6A total: 2,000 + 1,000 + 500 + 1,665'
  );

  const kept = await fyo.db.getAllRaw('ShippingBill', {
    fields: ['billNumber'],
    filters: { salesInvoice: names.X },
  });
  t.deepEqual(
    [
      kept.map((b) => b.billNumber),
      tables.some((rows) =>
        rows.some((r) => 'invoice' in r && r.invoice === names.X)
      ),
      (
        await getGstRegister(fyo, { kind: 'sales', fromDate: FROM, toDate: TO })
      ).rows.some((r) => r.invoice === names.X),
    ],
    [['SB-0009'], false, false],
    'cancelled X keeps its bill SB-0009; no 6A row, table or register row shows it'
  );
});

test('GSTR-3B: 3.1(b) the exports net of their notes; 3.1(a) and (c) without them', async (t) => {
  const f = await getGstr3bFigures(fyo, FROM, TO);
  t.deepEqual(
    [
      f.outward.zeroRated.taxableValue,
      f.outward.zeroRated.igst,
      f.outward.zeroRated.cess,
    ],
    ['3165.00', '90.00', '0.00'],
    '3.1(b): 5,165 − 2,000 of notes; IGST 180 + 90 − 180'
  );
  t.deepEqual(
    [f.outward.taxable.taxableValue, f.outward.taxable.igst],
    ['1000.00', '180.00'],
    '3.1(a): only G'
  );
  t.equal(f.outward.nilExempt.taxableValue, '1000.00', '3.1(c): only F');
  t.ok(
    f.warnings.some(
      (w) => w.code === 'SHIPPING_BILL_MISSING' && w.invoice === names.B
    ),
    "the register's SHIPPING_BILL_MISSING is a 3B warning"
  );

  const lines = IN_GSTR_3B.lines.filter((l) => l.code.startsWith('3.1.b'));
  const at = (path: string) => path.split('.').reduce((o: Any, k) => o?.[k], f);
  t.deepEqual(
    lines.map((l) => [
      l.code,
      l.source.kind === 'statement' ? at(l.source.path) : 'none',
    ]),
    [
      ['3.1.b.tv', '3165.00'],
      ['3.1.b.igst', '90.00'],
      ['3.1.b.cess', '0.00'],
    ],
    "IN-GSTR-3B's 3.1(b) rows read those figures (value, integrated tax, cess)"
  );
});

closeTestFyo(fyo, __filename);
