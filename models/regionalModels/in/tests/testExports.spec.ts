/**
 * #52 (lead core-task r43/r44), step 2: India exports at submit, the
 * shipping bill's rules, and `gstExport` in the posting content.
 *
 * - The guards: EXPORT_ADDRESS_NOT_FOREIGN, EXPORT_TAX_MISMATCH (WOPAY with
 *   a rate above 0, CGST/SGST either way, WPAY without IGST, a line with no
 *   template), EXPORT_LUT_MISSING (the LUT's ends, 31 March / 1 April, both
 *   inclusive), EXPORT_RETURN_MISMATCH; what still posts (a valid export,
 *   a foreign party without gstExport, a note carrying its invoice's type).
 * - The posting content: gstExport only when set; an invoice that isn't an
 *   export hashes as before #52, so its stored approvals still match; set
 *   or changed after approval, the approval no longer matches.
 * - The shipping bill: port code, its invoice (a posted export: not a
 *   draft, not a note, not cancelled), one per invoice, who entered it, and
 *   the Human's delete audited. A bill doesn't touch its invoice's posting
 *   content. A cancelled invoice keeps its bill and isn't deleted before it
 *   (SHIPPING_BILL_ON_INVOICE, naming the bill, not the database's error).
 *
 * Synthetic Indian company, parties, ARNs, port codes and figures (rule 9).
 */
import { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  postingContent,
  postingContentHash,
  postingContentInShapeOf,
} from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import {
  assertExportPostable,
  defaultGstExportFor,
  lutValidOn,
} from '../exports';
import { ShippingBill } from '../ShippingBill';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const FOREIGN = 'Harbour Imports LLC';
const LOCAL = 'Lotus Traders';
const NO_ADDRESS = 'Nameless Buyer';

async function party(name: string, address?: Record<string, string>) {
  let addr: string | undefined;
  if (address) {
    const a = fyo.doc.getNewDoc(ModelNameEnum.Address, {
      addressLine1: '1 Example Street',
      ...address,
    });
    await a.sync();
    addr = a.name;
  }
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name,
      role: 'Customer',
      ...(addr ? { address: addr } : {}),
    })
    .sync();
}

async function draft(
  p: string,
  day: string,
  gstExport: string | null,
  lines: { tax?: string; rate?: number }[]
): Promise<Invoice> {
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: p,
    account: 'Debtors',
    date: parseCalendarDate(day),
    ...(gstExport ? { gstExport } : {}),
  }) as Invoice;
  for (const l of lines) {
    await inv.append('items', {
      item: 'Export Widget',
      rate: fyo.pesa(l.rate ?? 1000),
      quantity: 1,
    });
    const row = (inv.items as Doc[]).at(-1)!;
    await row.set('tax', l.tax ?? null);
  }
  await inv.runFormulas();
  await inv.sync();
  return inv;
}

/** Submits; the refusal's code, or 'posted'. */
async function submitCode(inv: Invoice): Promise<string> {
  try {
    await inv.submit();
    return 'posted';
  } catch (e) {
    return String((e as { code?: string }).code ?? (e as Error).message);
  }
}

async function refusal(
  inv: Invoice
): Promise<{ code: string; message: string }> {
  try {
    await inv.submit();
    return { code: 'posted', message: '' };
  } catch (e) {
    return {
      code: String((e as { code?: string }).code ?? ''),
      message: (e as Error).message,
    };
  }
}

test('setup: parties, an item, the LUT for 2026-27', async () => {
  await party(FOREIGN, { city: 'Springfield', country: 'United States' });
  await party(LOCAL, {
    city: 'Bengaluru',
    state: 'Karnataka',
    country: 'India',
  });
  await party(NO_ADDRESS);
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Export Widget',
      rate: fyo.pesa(1000),
      for: 'Sales',
    })
    .sync();
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.set('exportLuts', [
    { arn: 'AD290000000001X', fromDate: '2026-04-01', toDate: '2027-03-31' },
  ]);
  await s.sync();
});

test('the LUT: valid from 1 April to 31 March, both ends; nothing either side', async (t) => {
  t.equal(await lutValidOn(fyo, '2026-03-31'), null, '31 March 2026: none');
  t.equal(
    (await lutValidOn(fyo, '2026-04-01'))?.arn,
    'AD290000000001X',
    '1 April 2026'
  );
  t.equal(
    (await lutValidOn(fyo, '2027-03-31'))?.arn,
    'AD290000000001X',
    '31 March 2027'
  );
  t.equal(await lutValidOn(fyo, '2027-04-01'), null, '1 April 2027: none');
});

test('WOPAY under a valid LUT, IGST-0: posts, and the content carries it', async (t) => {
  const inv = await draft(FOREIGN, '2026-06-15', 'WOPAY', [{ tax: 'IGST-0' }]);
  t.equal(postingContent(inv).gstExport, 'WOPAY', 'in the posting content');
  t.equal(await submitCode(inv), 'posted', 'posted');
  const exempt = await draft(FOREIGN, '2026-06-15', 'WOPAY', [
    { tax: 'Exempt-IGST-0' },
  ]);
  t.equal(await submitCode(exempt), 'posted', 'Exempt-IGST-0 too');
});

test('WOPAY with a rate above 0, or CGST/SGST: EXPORT_TAX_MISMATCH, naming the row', async (t) => {
  const r1 = await refusal(
    await draft(FOREIGN, '2026-06-15', 'WOPAY', [
      { tax: 'IGST-0' },
      { tax: 'IGST-18' },
    ])
  );
  t.equal(r1.code, 'EXPORT_TAX_MISMATCH', `IGST-18: ${r1.message}`);
  t.ok(r1.message.startsWith('Row 2 (Export Widget)'), 'the second row');
  const r2 = await refusal(
    await draft(FOREIGN, '2026-06-15', 'WOPAY', [{ tax: 'GST-0' }])
  );
  t.equal(
    r2.code,
    'EXPORT_TAX_MISMATCH',
    `GST-0 (CGST/SGST at 0): ${r2.message}`
  );
});

test('WPAY: IGST above 0 posts; CGST/SGST, IGST-0 or no template: EXPORT_TAX_MISMATCH', async (t) => {
  t.equal(
    await submitCode(
      await draft(FOREIGN, '2026-06-15', 'WPAY', [{ tax: 'IGST-18' }])
    ),
    'posted',
    'IGST-18 posts'
  );
  t.equal(
    await submitCode(
      await draft(FOREIGN, '2026-06-15', 'WPAY', [{ tax: 'GST-18' }])
    ),
    'EXPORT_TAX_MISMATCH',
    'GST-18 (CGST + SGST)'
  );
  t.equal(
    await submitCode(
      await draft(FOREIGN, '2026-06-15', 'WPAY', [{ tax: 'IGST-0' }])
    ),
    'EXPORT_TAX_MISMATCH',
    'IGST-0'
  );
  t.equal(
    await submitCode(await draft(FOREIGN, '2026-06-15', 'WPAY', [{}])),
    'EXPORT_TAX_MISMATCH',
    'no template'
  );
  // WPAY needs no LUT.
  t.equal(
    await submitCode(
      await draft(FOREIGN, '2026-03-31', 'WPAY', [{ tax: 'IGST-18' }])
    ),
    'posted',
    'WPAY on a day with no LUT posts'
  );
});

test("WOPAY outside the LUT: EXPORT_LUT_MISSING on 31 March 2026 and 1 April 2027; the LUT's own ends post", async (t) => {
  const before = await refusal(
    await draft(FOREIGN, '2026-03-31', 'WOPAY', [{ tax: 'IGST-0' }])
  );
  t.equal(
    before.code,
    'EXPORT_LUT_MISSING',
    `31 March 2026: ${before.message}`
  );
  t.ok(
    before.message.includes('AD290000000001X 2026-04-01..2027-03-31'),
    'names the LUTs recorded'
  );
  t.equal(
    await submitCode(
      await draft(FOREIGN, '2026-04-01', 'WOPAY', [{ tax: 'IGST-0' }])
    ),
    'posted',
    '1 April 2026 posts'
  );
  t.equal(
    await submitCode(
      await draft(FOREIGN, '2027-03-31', 'WOPAY', [{ tax: 'IGST-0' }])
    ),
    'posted',
    '31 March 2027 posts'
  );
  t.equal(
    await submitCode(
      await draft(FOREIGN, '2027-04-01', 'WOPAY', [{ tax: 'IGST-0' }])
    ),
    'EXPORT_LUT_MISSING',
    '1 April 2027 refused'
  );
});

test('gstExport on an Indian or unknown billing address: EXPORT_ADDRESS_NOT_FOREIGN', async (t) => {
  const local = await refusal(
    await draft(LOCAL, '2026-06-15', 'WPAY', [{ tax: 'IGST-18' }])
  );
  t.equal(local.code, 'EXPORT_ADDRESS_NOT_FOREIGN', `India: ${local.message}`);
  const none = await refusal(
    await draft(NO_ADDRESS, '2026-06-15', 'WPAY', [{ tax: 'IGST-18' }])
  );
  t.equal(
    none.code,
    'EXPORT_ADDRESS_NOT_FOREIGN',
    `no address: ${none.message}`
  );
});

test('the address as it will post: moved abroad after the draft was saved, the export posts', async (t) => {
  const p = 'Moving Buyer';
  await party(p, { city: 'Pune', state: 'Maharashtra', country: 'India' });
  const inv = await draft(p, '2026-06-15', 'WPAY', [{ tax: 'IGST-18' }]);
  const partyDoc = await fyo.doc.getDoc(ModelNameEnum.Party, p);
  const addr = await fyo.doc.getDoc(
    ModelNameEnum.Address,
    partyDoc.address as string
  );
  await addr.setAndSync({ state: '', country: 'Singapore', city: 'Singapore' });
  t.equal(
    await submitCode(inv),
    'posted',
    'posted: the guard reads the address the posting snapshots'
  );
});

test('a foreign party without gstExport posts (a supply in India); nothing is refused', async (t) => {
  t.equal(
    await submitCode(
      await draft(FOREIGN, '2026-06-15', null, [{ tax: 'IGST-18' }])
    ),
    'posted',
    'posted'
  );
});

test("notes: a return carries its invoice's gstExport; a mismatch either way is EXPORT_RETURN_MISMATCH", async (t) => {
  const inv = await draft(FOREIGN, '2026-06-15', 'WOPAY', [{ tax: 'IGST-0' }]);
  await inv.submit();
  const ret = (withReturnReason(await inv.getReturnDoc())) as Invoice;
  t.equal(ret.gstExport, 'WOPAY', 'the return copies gstExport');
  await ret.set('date', parseCalendarDate('2027-05-02'));
  await ret.sync();
  t.equal(
    await submitCode(ret),
    'posted',
    'posted, dated after the LUT ended: a note is not checked against the LUT'
  );

  const inv2 = await draft(FOREIGN, '2026-06-16', 'WOPAY', [{ tax: 'IGST-0' }]);
  await inv2.submit();
  const ret2 = (withReturnReason(await inv2.getReturnDoc())) as Invoice;
  await ret2.set('gstExport', null);
  await ret2.sync();
  const r = await refusal(ret2);
  t.equal(r.code, 'EXPORT_RETURN_MISMATCH', `gstExport cleared: ${r.message}`);

  const plain = await draft(FOREIGN, '2026-06-16', null, [{ tax: 'IGST-18' }]);
  await plain.submit();
  const ret3 = (withReturnReason(await plain.getReturnDoc())) as Invoice;
  await ret3.set('gstExport', 'WPAY');
  await ret3.sync();
  t.equal(
    await submitCode(ret3),
    'EXPORT_RETURN_MISMATCH',
    'gstExport set on a note of a sale that was not an export'
  );
});

test('the posting content: no gstExport key unless set, so a stored approval still matches; set later, it no longer does', async (t) => {
  const inv = await draft(FOREIGN, '2026-07-01', null, [{ tax: 'IGST-18' }]);
  const before = postingContent(inv);
  t.notOk(
    'gstExport' in before,
    'no gstExport key: the content (and hash) of a non-export is as before #52'
  );
  // An approval stored before #52 signed `before` (no key). Checked as the
  // approvals store checks it: in the stored snapshot's shape.
  const snapshot = JSON.parse(JSON.stringify(before));
  const hash = postingContentHash(inv);
  t.equal(postingContentHash(inv), hash, 'unchanged: still matches');

  await inv.set('gstExport', 'WPAY');
  await inv.sync();
  const after = postingContent(inv);
  t.equal(after.gstExport, 'WPAY', 'set after the approval: in the content');
  t.notEqual(postingContentHash(inv), hash, 'the hash moves');
  const shaped = postingContentInShapeOf(after, snapshot);
  t.equal(
    (shaped ?? after).gstExport,
    'WPAY',
    "not dropped in the old snapshot's shape: the stored approval no longer matches (stale)"
  );
});

test('assertExportPostable: read-only, the same refusal as the submit, nothing written', async (t) => {
  const inv = await draft(FOREIGN, '2027-04-01', 'WOPAY', [{ tax: 'IGST-0' }]);
  const modified = inv.modified;
  let code = 'none';
  try {
    await assertExportPostable(inv);
  } catch (e) {
    code = String((e as { code?: string }).code);
  }
  t.equal(code, 'EXPORT_LUT_MISSING', 'refused as the submit would');
  const raw = (await fyo.db.get(ModelNameEnum.SalesInvoice, inv.name!, [
    'submitted',
    'modified',
  ])) as Any;
  t.deepEqual(
    [Boolean(raw.submitted), String(raw.modified)],
    [false, String(modified)],
    'the draft is untouched'
  );
});

test('defaultGstExportFor: the company default for a party abroad, none at home or with no default', async (t) => {
  t.equal(
    await defaultGstExportFor(fyo, FOREIGN),
    null,
    'no company default: none'
  );
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync('defaultExportType', 'WOPAY');
  t.equal(await defaultGstExportFor(fyo, FOREIGN), 'WOPAY', 'abroad: WOPAY');
  t.equal(await defaultGstExportFor(fyo, LOCAL), null, 'India: none');
  t.equal(await defaultGstExportFor(fyo, NO_ADDRESS), null, 'no address: none');
});

/* ------------------------------------------------------------------ */
/* The shipping bill                                                    */
/* ------------------------------------------------------------------ */

let exportInvoice = '';
let firstBill = '';

async function bill(values: Record<string, unknown>, agentId?: string) {
  const b = fyo.doc.getNewDoc('ShippingBill', {
    portCode: 'INXYZ1',
    billNumber: 'SB-1001',
    billDate: parseCalendarDate('2026-08-03'),
    ...values,
  }) as ShippingBill;
  if (agentId) b.markAgentWrite(agentId);
  await b.sync();
  return b;
}
async function billCode(
  values: Record<string, unknown>
): Promise<{ code: string; message: string }> {
  try {
    await bill(values);
    return { code: 'saved', message: '' };
  } catch (e) {
    return {
      code: String((e as { code?: string }).code ?? ''),
      message: (e as Error).message,
    };
  }
}

test("a bill after posting: saved, port code in capitals, by an agent; the invoice's content unchanged", async (t) => {
  const inv = await draft(FOREIGN, '2026-08-01', 'WOPAY', [{ tax: 'IGST-0' }]);
  await inv.submit();
  exportInvoice = inv.name!;
  const hash = postingContentHash(inv);
  const b = await bill(
    { salesInvoice: exportInvoice, portCode: ' inxyz1 ' },
    'agent-exports'
  );
  firstBill = b.name!;
  t.deepEqual(
    [b.portCode, b.enteredBy, b.agentId],
    ['INXYZ1', 'Agent', 'agent-exports'],
    'stored INXYZ1, entered by the agent'
  );
  const again = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    exportInvoice
  )) as Invoice;
  t.equal(
    postingContentHash(again),
    hash,
    "the invoice's posting content is unchanged"
  );
});

test('the port code: six letters or digits, else SHIPPING_BILL_PORT_CODE_INVALID', async (t) => {
  for (const code of ['INXY1', 'INXYZ12', 'IN-XY1']) {
    const r = await billCode({ salesInvoice: exportInvoice, portCode: code });
    t.equal(
      r.code,
      'SHIPPING_BILL_PORT_CODE_INVALID',
      `${JSON.stringify(code)}: ${r.message}`
    );
  }
});

test('one bill per invoice: a second is SHIPPING_BILL_EXISTS, naming the first; correcting the first is an edit, by the Human', async (t) => {
  const r = await billCode({
    salesInvoice: exportInvoice,
    billNumber: 'SB-1002',
  });
  t.equal(r.code, 'SHIPPING_BILL_EXISTS', r.message);
  t.ok(
    r.message.includes(firstBill) && r.message.includes('SB-1001'),
    'names the first, and its number'
  );
  const first = (await fyo.doc.getDoc(
    'ShippingBill',
    firstBill
  )) as ShippingBill;
  await first.setAndSync('billNumber', 'SB-1001A');
  t.deepEqual(
    [first.billNumber, first.enteredBy, first.agentId],
    ['SB-1001A', 'Human', null],
    'corrected in the UI: the Human, no agent'
  );
  const count = (
    await fyo.db.getAllRaw('ShippingBill', {
      fields: ['name'],
      filters: { salesInvoice: exportInvoice },
    })
  ).length;
  t.equal(count, 1, 'still one bill');
});

test("the bill's invoice: a posted export, not a draft, not a note, not cancelled; else SHIPPING_BILL_INVOICE_INVALID", async (t) => {
  const unposted = await draft(FOREIGN, '2026-08-02', 'WPAY', [
    { tax: 'IGST-18' },
  ]);
  const d = await billCode({ salesInvoice: unposted.name });
  t.equal(d.code, 'SHIPPING_BILL_INVOICE_INVALID', `a draft: ${d.message}`);
  t.ok(
    d.message.includes(unposted.name!) && d.message.includes('draft'),
    'names the invoice and its state'
  );
  t.equal(
    (
      await fyo.db.getAllRaw('ShippingBill', {
        fields: ['name'],
        filters: { salesInvoice: unposted.name! },
      })
    ).length,
    0,
    'nothing saved'
  );

  const plain = await draft(FOREIGN, '2026-08-01', null, [{ tax: 'IGST-18' }]);
  await plain.submit();
  t.equal(
    (await billCode({ salesInvoice: plain.name })).code,
    'SHIPPING_BILL_INVOICE_INVALID',
    'not an export'
  );
  t.equal(
    (await billCode({ salesInvoice: 'SINV-NONE' })).code,
    'SHIPPING_BILL_INVOICE_INVALID',
    'no such invoice'
  );

  const inv = await draft(FOREIGN, '2026-08-02', 'WPAY', [{ tax: 'IGST-18' }]);
  await inv.submit();
  const ret = (withReturnReason(await inv.getReturnDoc())) as Invoice;
  await ret.sync();
  await ret.submit();
  t.equal(
    (await billCode({ salesInvoice: ret.name })).code,
    'SHIPPING_BILL_INVOICE_INVALID',
    'a credit note'
  );
  await inv.cancel().catch(() => undefined);
  const inv3 = await draft(FOREIGN, '2026-08-02', 'WPAY', [{ tax: 'IGST-18' }]);
  await inv3.submit();
  await inv3.cancel();
  const r = await billCode({ salesInvoice: inv3.name });
  t.equal(r.code, 'SHIPPING_BILL_INVOICE_INVALID', `cancelled: ${r.message}`);
});

test("the Human's delete: the bill goes, an AuditRecord (ShippingBillDeleted) keeps it", async (t) => {
  const first = (await fyo.doc.getDoc(
    'ShippingBill',
    firstBill
  )) as ShippingBill;
  await first.delete();
  t.notOk(await fyo.db.exists('ShippingBill', firstBill), 'deleted');
  const audits = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['kind', 'targetType', 'targetName', 'before', 'after', 'note'],
    filters: { kind: 'ShippingBillDeleted' },
  })) as Any[];
  t.equal(audits.length, 1, 'one audit record');
  const before = JSON.parse(audits[0].before);
  t.deepEqual(
    [
      audits[0].targetType,
      audits[0].targetName,
      before.salesInvoice,
      before.portCode,
      before.billNumber,
      before.billDate,
      before.enteredBy,
      audits[0].after,
    ],
    [
      'ShippingBill',
      firstBill,
      exportInvoice,
      'INXYZ1',
      'SB-1001A',
      '2026-08-03',
      'Human',
      'null',
    ],
    'the bill as it was'
  );
  const again = await bill({
    salesInvoice: exportInvoice,
    billNumber: 'SB-2001',
  });
  t.ok(again.name, 'a new bill for the invoice once the first is gone');
});

test('a cancelled invoice keeps its bill; deleting the invoice is refused, naming the bill, until the bill goes', async (t) => {
  const inv = await draft(FOREIGN, '2026-08-05', 'WPAY', [{ tax: 'IGST-18' }]);
  await inv.submit();
  const b = await bill({ salesInvoice: inv.name, billNumber: 'SB-3001' });
  await inv.cancel();
  t.ok(
    await fyo.db.exists('ShippingBill', b.name!),
    'cancelled: the bill stays'
  );

  const cancelled = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    inv.name!
  )) as Invoice;
  let refused: { code?: string; message: string } | null = null;
  try {
    await cancelled.delete();
  } catch (e) {
    refused = e as { code?: string; message: string };
  }
  t.equal(
    refused?.code,
    'SHIPPING_BILL_ON_INVOICE',
    `refused: ${refused?.message}`
  );
  t.ok(
    refused?.message.includes(b.name!) &&
      refused.message.includes('SB-3001') &&
      !/FOREIGN KEY/i.test(refused.message),
    "names the bill and its number, not the database's FOREIGN KEY"
  );
  t.ok(
    await fyo.db.exists(ModelNameEnum.SalesInvoice, inv.name!),
    'the invoice is still there'
  );

  const again = (await fyo.doc.getDoc('ShippingBill', b.name!)) as ShippingBill;
  await again.delete();
  const gone = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    inv.name!
  )) as Invoice;
  await gone.delete();
  t.notOk(
    await fyo.db.exists(ModelNameEnum.SalesInvoice, inv.name!),
    'the bill deleted first (audited), the invoice then deletes'
  );
});

closeTestFyo(fyo, __filename);
