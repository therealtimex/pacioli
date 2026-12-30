/**
 * #171 (task rl1): one item on two lines of a sale at one price, one at a
 * standard rate and one at zero rate. A note returned part of it, then the
 * note for the rest. Returns were counted against the sale's lines by item,
 * price, cost centre and project, not by tax template, so a zero-rate
 * return took the standard-rate line's units, and the rest note returned
 * the wrong line: in #171's case one zero-rate line, and 7.87 of GST was
 * never reversed. Each line now returns its own units at its own tax, the
 * rest note is exact, and the sale and its notes net to 0 on every account.
 *
 * Singapore and Vietnam, through create_draft_credit_note (before tax, line
 * discounts, a purchase) and the core's return document (getReturnDoc, as
 * the desk and the till make it; a discount after tax). A note posted with
 * a merged line, as before the fix, is still allowed (a changed tax is),
 * and get_return_tax_audit lists it.
 *
 * Synthetic companies; all names and figures are made up (rule 9).
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { invokeAgentTool } from '../invoke';
import { handleTillRequest } from '../till/tillHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const CUSTOMER = 'Rl1 Customer (synthetic)';
const SUPPLIER = 'Rl1 Supplier (synthetic)';
const ITEM = 'Rl1 Widget (synthetic)';

/** A line: [quantity, tax template, more fields]. */
type Line = [number, string | null, Record<string, unknown>?];

function company(country: 'Singapore' | 'Vietnam') {
  const fyo: Fyo = getTestFyo();
  let seq = 0;
  let day = 0;
  const price = country === 'Vietnam' ? 437000 : 43.7;
  const nextDate = () => `2026-08-${String(++day).padStart(2, '0')}`;

  const call = async (tool: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `rl1-${country}-${tool}-${++seq}`,
        agentId: 'rl1-test',
        reason: 'rl1 test (synthetic)',
        ...input,
      })
    ).result as Any;

  async function setup() {
    const options = await resolveSetupWizardOptions(fyo, {
      country,
      companyName: `Rl1 ${country} Co (synthetic)`,
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    if (country === 'Singapore') {
      const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
      await s.setAndSync({
        gstRegistrationNumber: 'M91234567X',
      } as DocValueMap);
    }
    await call('create_party', { name: CUSTOMER, role: 'Customer' });
    await call('create_party', { name: SUPPLIER, role: 'Supplier' });
    const accounts = (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'rootType', 'isGroup'],
      orderBy: 'name',
      order: 'asc',
    })) as Any[];
    const leaf = (rootType: string) =>
      accounts.find((a) => a.rootType === rootType && !a.isGroup)!.name;
    await call('create_item', {
      name: ITEM,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: leaf('Income'),
      expenseAccount: leaf('Expense'),
      tax: null,
    });
  }

  async function invoice(
    lines: Line[],
    opts: { purchase?: boolean; fields?: Record<string, unknown> } = {}
  ): Promise<Invoice> {
    const doc = fyo.doc.getNewDoc(
      opts.purchase
        ? ModelNameEnum.PurchaseInvoice
        : ModelNameEnum.SalesInvoice,
      {
        party: opts.purchase ? SUPPLIER : CUSTOMER,
        date: parseCalendarDate(nextDate()),
        items: lines.map(([quantity, tax, more]) => ({
          item: ITEM,
          rate: fyo.pesa(price),
          quantity,
          tax,
          ...more,
        })),
      } as DocValueMap
    ) as Invoice;
    for (const [field, value] of Object.entries(opts.fields ?? {})) {
      await doc.set(field, value as never);
    }
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    return doc;
  }

  /** A note through create_draft_credit_note, posted; `lines` null = the rest. */
  async function toolNote(
    inv: Invoice,
    lines: { line: number; quantity: number }[] | null
  ) {
    const note = await call('create_draft_credit_note', {
      returnReason: 'Returned (synthetic)',
      invoiceType: inv.schemaName,
      invoice: inv.name,
      date: nextDate(),
      ...(lines ? { lines: lines.map((l) => ({ item: ITEM, ...l })) } : {}),
    });
    const doc = (await fyo.doc.getDoc(inv.schemaName, note.name)) as Invoice;
    await doc.submit();
    return { note, doc };
  }

  /**
   * A note from the core's return document (getReturnDoc), as the desk and
   * the till make it: `keep` maps a sale line (1-based) to the quantity
   * returned from it; null keeps the rest. `edit` changes it before saving.
   */
  async function coreNote(
    inv: Invoice,
    keep: Record<number, number> | null,
    edit?: (doc: Invoice) => Promise<void>
  ) {
    const doc = (await inv.getReturnDoc()) as Invoice;
    if (keep) {
      const remaining = await inv.getReturnableByLine();
      const lineOf = remaining
        .map((q, i) => (q > 1e-9 ? i : -1))
        .filter((i) => i >= 0);
      const rows = doc.items as Doc[];
      for (let k = rows.length - 1; k >= 0; k--) {
        const q = keep[lineOf[k] + 1];
        if (!q) await doc.remove('items', k);
        else await rows[k].set('quantity', -q);
      }
    }
    await doc.set('date', parseCalendarDate(nextDate()));
    await edit?.(doc);
    withReturnReason(doc);
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    return doc;
  }

  /** The sale's and its notes' ledger, summed by account: every value 0. */
  async function net(names: string[]) {
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: ['in', names], reverted: false },
    })) as Any[];
    const out: Record<string, string> = {};
    for (const r of rows) {
      const was = fyo.pesa(out[r.account] ?? 0);
      out[r.account] = was.add(r.debit).sub(r.credit).round(2);
    }
    return Object.fromEntries(
      Object.entries(out).filter(([, v]) => !fyo.pesa(v).isZero())
    );
  }

  /** Each line of a document as "quantity tax amount". */
  const linesOf = (doc: Invoice) =>
    (doc.items ?? []).map(
      (i) => `${i.quantity} ${i.tax || '(none)'} ${i.amount!.float}`
    );
  const taxOf = (doc: Invoice) =>
    (doc.taxes ?? []).reduce((a, t) => a + t.amount!.float, 0);

  return { fyo, call, setup, invoice, toolNote, coreNote, net, linesOf, taxOf };
}

const APPROVER_TOKEN = 'test-approver-token-rl1-171-till-01';
const sg = company('Singapore');
const vn = company('Vietnam');

test('setup: a GST-registered Singapore company and a Vietnamese company, synthetic', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  await sg.setup();
  await vn.setup();
  t.pass('ready');
});

test("#171's case: SR 2 + ZR 3 of one item; a note for the 3 ZR units, then the rest returns the 2 SR units with their 7.87 of GST", async (t) => {
  const sale = await sg.invoice([
    [2, 'SR'],
    [3, 'ZR'],
  ]);
  t.equal(
    sg.taxOf(sale),
    7.87,
    'the sale charged 7.87 of GST (2 × 43.70 × 9%)'
  );

  const zr = await sg.toolNote(sale, [{ line: 2, quantity: 3 }]);
  t.deepEqual(
    sg.linesOf(zr.doc),
    ['-3 ZR -131.1'],
    'the first note: 3 ZR units, no GST'
  );

  const rest = await sg.toolNote(sale, null);
  t.deepEqual(
    sg.linesOf(rest.doc),
    ['-2 SR -87.4'],
    'the rest: the 2 SR units (before: one ZR line of 2 units)'
  );
  t.equal(sg.taxOf(rest.doc), -7.87, 'it reverses the 7.87 of GST (before: 0)');
  t.equal(rest.note.creditNote.exact, true, 'it is the exact completing note');
  t.deepEqual(
    await sg.net([sale.name!, zr.doc.name!, rest.doc.name!]),
    {},
    'the sale and its notes net to 0 on every account, GST-Output included'
  );
});

test('a part of the ZR line first, then the rest: SR 2 and ZR 2, every line at its own tax', async (t) => {
  const sale = await sg.invoice([
    [2, 'SR'],
    [3, 'ZR'],
  ]);
  const zr = await sg.toolNote(sale, [{ line: 2, quantity: 1 }]);
  const rest = await sg.toolNote(sale, null);
  t.deepEqual(
    sg.linesOf(rest.doc),
    ['-2 SR -87.4', '-2 ZR -87.4'],
    'the rest: 2 SR units and 2 ZR units (before: 1 SR and 3 ZR)'
  );
  t.equal(
    sg.taxOf(rest.doc),
    -7.87,
    'it reverses all 7.87 of GST (before: 3.93)'
  );
  t.equal(rest.note.creditNote.exact, true, 'exact');
  t.deepEqual(
    await sg.net([sale.name!, zr.doc.name!, rest.doc.name!]),
    {},
    'nets to 0'
  );
});

test('the lines the other way round, ZR then SR: a part of the SR line, then the rest', async (t) => {
  const sale = await sg.invoice([
    [3, 'ZR'],
    [2, 'SR'],
  ]);
  const sr = await sg.toolNote(sale, [{ line: 2, quantity: 1 }]);
  t.equal(sg.taxOf(sr.doc), -3.93, 'the first note: 1 SR unit, 3.93 of GST');
  const rest = await sg.toolNote(sale, null);
  t.deepEqual(
    sg.linesOf(rest.doc),
    ['-3 ZR -131.1', '-1 SR -43.7'],
    'the rest: 3 ZR units and 1 SR unit'
  );
  t.equal(rest.note.creditNote.exact, true, 'exact');
  t.deepEqual(
    await sg.net([sale.name!, sr.doc.name!, rest.doc.name!]),
    {},
    'nets to 0'
  );
});

test('line discounts of 10% before tax: each line keeps its own discount; the rest is exact', async (t) => {
  await sg.call('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: 'Discounts',
  });
  const sale = await sg.invoice([
    [2, 'SR', { itemDiscountPercent: 10 }],
    [3, 'ZR', { itemDiscountPercent: 10 }],
  ]);
  t.equal(sg.taxOf(sale), 7.08, 'GST on the discounted SR base: 7.08');
  const zr = await sg.toolNote(sale, [{ line: 2, quantity: 3 }]);
  const rest = await sg.toolNote(sale, null);
  t.deepEqual(
    sg.linesOf(rest.doc),
    ['-2 SR -87.4'],
    'the rest: the 2 SR units'
  );
  t.equal(sg.taxOf(rest.doc), -7.08, 'it reverses the 7.08');
  t.equal(rest.note.creditNote.exact, true, 'exact');
  t.deepEqual(
    await sg.net([sale.name!, zr.doc.name!, rest.doc.name!]),
    {},
    'nets to 0, Discounts included'
  );
});

test('a purchase, TX 2 + ZP 3: a debit note for the 3 ZP units, then the rest reclaims back the 7.87 of input GST', async (t) => {
  const bill = await sg.invoice(
    [
      [2, 'TX'],
      [3, 'ZP'],
    ],
    { purchase: true }
  );
  const zp = await sg.toolNote(bill, [{ line: 2, quantity: 3 }]);
  const rest = await sg.toolNote(bill, null);
  t.deepEqual(
    sg.linesOf(rest.doc),
    ['-2 TX -87.4'],
    'the rest: the 2 TX units'
  );
  t.equal(sg.taxOf(rest.doc), -7.87, 'it reverses the 7.87 of input GST');
  t.equal(rest.note.creditNote.exact, true, 'exact');
  t.deepEqual(
    await sg.net([bill.name!, zp.doc.name!, rest.doc.name!]),
    {},
    'nets to 0, GST-Input included'
  );
});

test("a discount after tax, through the core's return document (desk and till): ZR first, then the rest", async (t) => {
  const sale = await sg.invoice(
    [
      [2, 'SR', { itemDiscountPercent: 10 }],
      [3, 'ZR', { itemDiscountPercent: 10 }],
    ],
    { fields: { discountAfterTax: true } }
  );
  const zr = await sg.coreNote(sale, { 2: 3 });
  t.deepEqual(
    sg.linesOf(zr),
    ['-3 ZR -131.1'],
    'the first note: the 3 ZR units'
  );
  const rest = await sg.coreNote(sale, null);
  t.deepEqual(
    sg.linesOf(rest),
    ['-2 SR -87.4'],
    "the core's rest: the 2 SR units (before: one ZR line of 2 units)"
  );
  t.equal(
    sg.taxOf(rest),
    -sg.taxOf(sale),
    'it reverses all the GST the sale charged'
  );
  t.ok(await rest.getReturnCompletion(), 'exact');
  t.deepEqual(
    await sg.net([sale.name!, zr.name!, rest.name!]),
    {},
    'nets to 0'
  );
});

test('a note posted with the two lines merged, as before #171: still allowed, and get_return_tax_audit lists it, not the note before it', async (t) => {
  const sale = await sg.invoice([
    [2, 'SR'],
    [3, 'ZR'],
  ]);
  const zr = await sg.toolNote(sale, [{ line: 2, quantity: 3 }]);
  // The 2 SR units returned at ZR, as the rest note was before the fix (a
  // tax changed by hand is allowed; #133 lists it for review).
  const merged = await sg.coreNote(sale, null, async (doc) => {
    await (doc.items as Doc[])[0].set('tax', 'ZR');
  });
  t.deepEqual(
    sg.linesOf(merged),
    ['-2 ZR -87.4'],
    'posted: one ZR line of 2 units, no GST'
  );
  const audit = (await invokeAgentTool(sg.fyo, 'get_return_tax_audit', {}))
    .result as Any;
  const listed = (audit.candidates as Any[]).filter(
    (c) => c.returnAgainst === sale.name
  );
  t.deepEqual(
    listed.map((c) => [c.name, c.categories]),
    [[merged.name, ['TAX_TEMPLATE_CHANGED']]],
    'the audit lists the merged note (before the fix: the ZR note instead)'
  );
  t.notOk(
    listed.some((c) => c.name === zr.doc.name),
    'not the ZR note, which returned its own line'
  );
  t.deepEqual(
    await sg.net([sale.name!, zr.doc.name!, merged.name!]),
    { Debtors: '7.87', 'GST-Output': '-7.87' },
    'its 7.87 of GST stays on GST-Output and on the customer: nothing repairs a posted note'
  );
});

test('pin: one item on two lines with the same template (a split) counts as before: the first line first', async (t) => {
  const sale = await sg.invoice([
    [2, 'SR'],
    [3, 'SR'],
  ]);
  const first = await sg.toolNote(sale, [{ line: 2, quantity: 3 }]);
  t.deepEqual(
    await sale.getReturnableByLine(),
    [0, 2],
    "the 3 units are taken off line 1's 2 then line 2, in line order, as before #171"
  );
  const rest = await sg.toolNote(sale, null);
  t.deepEqual(sg.linesOf(rest.doc), ['-2 SR -87.4'], 'the rest: 2 SR units');
  t.equal(rest.note.creditNote.exact, true, 'exact');
  t.deepEqual(
    await sg.net([sale.name!, first.doc.name!, rest.doc.name!]),
    {},
    'nets to 0'
  );
});

test('pin: a line with no tax template next to an SR line of the same item: a return of untaxed units takes the untaxed line', async (t) => {
  const sale = await sg.invoice([
    [2, 'SR'],
    [3, null],
  ]);
  const untaxed = await sg.toolNote(sale, [{ line: 2, quantity: 2 }]);
  t.deepEqual(
    await sale.getReturnableByLine(),
    [2, 1],
    'the untaxed line gives the 2 units; the SR line keeps its 2 (before: [0, 3])'
  );
  const rest = await sg.toolNote(sale, null);
  t.deepEqual(
    sg.linesOf(rest.doc),
    ['-2 SR -87.4', '-1 (none) -43.7'],
    'the rest: 2 SR units and 1 untaxed'
  );
  t.equal(sg.taxOf(rest.doc), -7.87, 'it reverses the 7.87 of GST');
  t.equal(rest.note.creditNote.exact, true, 'exact');
  t.deepEqual(
    await sg.net([sale.name!, untaxed.doc.name!, rest.doc.name!]),
    {},
    'nets to 0'
  );
});

test('pin: a posted ZR note whose centre or price differs from the sale (a legacy note, edited by hand) still counts against the ZR line', async (t) => {
  const fyo = sg.fyo;
  await fyo.doc
    .getNewDoc(ModelNameEnum.CostCenter, {
      name: 'Rl1 Other Centre (synthetic)',
    })
    .sync();
  for (const [field, value] of [
    ['costCenter', 'Rl1 Other Centre (synthetic)'],
    ['rate', '40'],
  ] as const) {
    const sale = await sg.invoice([
      [2, 'SR'],
      [3, 'ZR'],
    ]);
    const zr = await sg.toolNote(sale, [{ line: 2, quantity: 3 }]);
    // As a note posted before the checks by centre (#42) and price
    // (lead decision 3), or edited in the file.
    const row = (zr.doc.items ?? [])[0];
    await fyo.db.update('SalesInvoiceItem', {
      name: row.name!,
      [field]: value,
    });
    fyo.doc.removeFromCache('SalesInvoice', zr.doc.name!);
    t.deepEqual(
      await sale.getReturnableByLine(),
      [2, 0],
      `a ZR note with another ${field} takes the ZR line's 3 units, not the SR line's 2`
    );
  }
});

test('Vietnam: VAT-10-OUT 2 + VAT-0-OUT 3; a note for the 3 VAT-0 units, then the rest reverses the 87,400 of VAT', async (t) => {
  const sale = await vn.invoice([
    [2, 'VAT-10-OUT'],
    [3, 'VAT-0-OUT'],
  ]);
  t.equal(vn.taxOf(sale), 87400, 'the sale charged 87,400 of VAT');
  const zero = await vn.toolNote(sale, [{ line: 2, quantity: 3 }]);
  const rest = await vn.toolNote(sale, null);
  t.deepEqual(
    vn.linesOf(rest.doc),
    ['-2 VAT-10-OUT -874000'],
    'the rest: the 2 units at 10% (before: one 0% line of 2 units)'
  );
  t.equal(vn.taxOf(rest.doc), -87400, 'it reverses the 87,400 (before: 0)');
  t.equal(rest.note.creditNote.exact, true, 'exact');
  t.deepEqual(
    await vn.net([sale.name!, zero.doc.name!, rest.doc.name!]),
    {},
    'nets to 0, 33311 included'
  );
});

test('Vietnam: a part of the 0% line, then the rest', async (t) => {
  const sale = await vn.invoice([
    [2, 'VAT-10-OUT'],
    [3, 'VAT-0-OUT'],
  ]);
  const zero = await vn.toolNote(sale, [{ line: 2, quantity: 1 }]);
  const rest = await vn.toolNote(sale, null);
  t.deepEqual(
    vn.linesOf(rest.doc),
    ['-2 VAT-10-OUT -874000', '-2 VAT-0-OUT -874000'],
    'the rest: 2 units at 10% and 2 at 0%'
  );
  t.equal(rest.note.creditNote.exact, true, 'exact');
  t.deepEqual(
    await vn.net([sale.name!, zero.doc.name!, rest.doc.name!]),
    {},
    'nets to 0'
  );
});

test("Vietnam, the till's refund: after a note for the 3 units at 0%, the till gives back the 2 units at 10% with their VAT", async (t) => {
  const fyo = vn.fyo;
  await fyo.doc.getNewDoc('Location', { name: 'Rl1 Counter' }).sync();
  await fyo.db.update('POSSettings', { inventory: 'Rl1 Counter' });
  await fyo.singles.POSSettings!.load();
  const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
  let k = 0;
  const till = (parts: string[], body: Record<string, unknown>) =>
    handleTillRequest(
      { method: 'POST', parts, body, headers: auth },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const key = () => `rl1-171-till-key-${++k}-abcdefgh`;

  const sale = await vn.invoice([
    [2, 'VAT-10-OUT'],
    [3, 'VAT-0-OUT'],
  ]);
  const zero = await vn.toolNote(sale, [{ line: 2, quantity: 3 }]);
  const opened = await till([], {
    idempotencyKey: key(),
    openedBy: 'Rl1 Cashier',
    openingCount: [{ denomination: '500000', count: 1 }],
  });
  t.equal(opened.status, 200, 'a till session is open');
  const ret = await till([opened.payload.session.name, 'returns'], {
    idempotencyKey: key(),
    draftedBy: 'Rl1 Cashier',
    returnAgainst: sale.name,
    lines: [{ item: ITEM, line: 1, quantity: 2 }],
    refundMethod: 'Cash',
  });
  t.equal(ret.status, 200, JSON.stringify(ret.payload).slice(0, 300));
  const note = (await fyo.doc.getDoc(
    'SalesInvoice',
    ret.payload.sale.invoice
  )) as Invoice;
  t.deepEqual(
    vn.linesOf(note),
    ['-2 VAT-10-OUT -874000'],
    "the till's note: the 2 units at 10% (before: at 0%, no VAT)"
  );
  t.equal(vn.taxOf(note), -87400, 'it reverses the 87,400 of VAT');
  t.ok(
    await note.getReturnCompletion(),
    "the core makes it the sale's exact completing note"
  );
  t.notOk(zero.doc.cancelled, 'the earlier note stands');
});

closeTestFyo(sg.fyo, __filename);
closeTestFyo(vn.fyo, __filename);
