/**
 * #173 (task ld1): one item on two lines of a sale with the same tax
 * template and price but different line discounts (2 units with none, 3 at
 * 10% off). Returns were counted against the sale's lines by item, price,
 * cost centre, project and (#171) tax template, not by the line's own
 * discount, so a note for line 2's 3 units counted as line 1's 2 plus line
 * 2's 1. The note completing the sale then wasn't exact, and the sale and
 * its notes left GST, Discounts and Debtors open. Each line now returns its
 * own units at its own discount, the rest note is exact, and the sale and
 * its notes net to 0 on every account.
 *
 * Singapore and Vietnam; a percentage and an amount off each unit; before
 * tax through create_draft_credit_note, after tax through the core's return
 * document (getReturnDoc, as the desk and the till make it; the tool refuses
 * after-tax invoices). Pins: one discount on both lines still counts in line
 * order; a note whose discount was changed by hand, or a legacy line with
 * empty discount fields, still counts and is still allowed.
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const CUSTOMER = 'Ld1 Customer (synthetic)';
const SUPPLIER = 'Ld1 Supplier (synthetic)';
const ITEM = 'Ld1 Widget (synthetic)';

/** A line's discount: a percentage, or `amount` off each unit. */
type Off = { percent: number } | { amount: number } | null;
/** A line: [quantity, tax template, discount]. */
type Line = [number, string | null, Off?];

function company(country: 'Singapore' | 'Vietnam') {
  const fyo: Fyo = getTestFyo();
  let seq = 0;
  let day = 0;
  const price = country === 'Vietnam' ? 437000 : 43.7;
  // One day each, from 1 July 2026 (more than a month of documents).
  const nextDate = () =>
    new Date(Date.UTC(2026, 6, ++day)).toISOString().slice(0, 10);

  const call = async (tool: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `ld1-${country}-${tool}-${++seq}`,
        agentId: 'ld1-test',
        reason: 'ld1 test (synthetic)',
        ...input,
      })
    ).result as Any;

  async function setup() {
    const options = await resolveSetupWizardOptions(fyo, {
      country,
      companyName: `Ld1 ${country} Co (synthetic)`,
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
    // Singapore: the Discounts account setup made. Vietnam has none (its
    // line discounts before tax post to the line); a discount after tax
    // posts to the sale's income account.
    await call('update_accounting_settings', {
      enableDiscounting: true,
      ...(country === 'Vietnam' ? { discountAccount: leaf('Income') } : {}),
    });
  }

  const offFields = (off?: Off) =>
    !off
      ? {}
      : 'percent' in off
      ? { itemDiscountPercent: off.percent }
      : {
          setItemDiscountAmount: true,
          itemDiscountAmount: fyo.pesa(off.amount),
        };

  async function invoice(
    lines: Line[],
    opts: { purchase?: boolean; afterTax?: boolean } = {}
  ): Promise<Invoice> {
    const doc = fyo.doc.getNewDoc(
      opts.purchase
        ? ModelNameEnum.PurchaseInvoice
        : ModelNameEnum.SalesInvoice,
      {
        party: opts.purchase ? SUPPLIER : CUSTOMER,
        date: parseCalendarDate(nextDate()),
        items: lines.map(([quantity, tax, off]) => ({
          item: ITEM,
          rate: fyo.pesa(price),
          quantity,
          tax,
          ...offFields(off),
        })),
      } as DocValueMap
    ) as Invoice;
    if (opts.afterTax) await doc.set('discountAfterTax', true);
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
    return { exact: note.creditNote?.exact as boolean, doc };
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
    return { exact: !!(await doc.getReturnCompletion()), doc };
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

  /** Each line of a document as "quantity tax discount". */
  const linesOf = (doc: Invoice) =>
    (doc.items ?? []).map(
      (i) =>
        `${i.quantity} ${i.tax || '(none)'} ${
          i.setItemDiscountAmount
            ? `${i.itemDiscountAmount!.float} off each`
            : `${Math.abs(i.itemDiscountPercent ?? 0)}%`
        }`
    );

  async function audited(sale: Invoice) {
    const audit = (await invokeAgentTool(fyo, 'get_return_tax_audit', {}))
      .result as Any;
    return (audit.candidates as Any[])
      .filter((c) => c.returnAgainst === sale.name)
      .map((c) => [c.name, c.categories]);
  }

  return {
    fyo,
    price,
    call,
    setup,
    invoice,
    toolNote,
    coreNote,
    net,
    linesOf,
    audited,
  };
}

const sg = company('Singapore');
const vn = company('Vietnam');
const places = [
  { name: 'Singapore', co: sg, tax: 'SR', purchaseTax: 'TX', amount: 5 },
  {
    name: 'Vietnam',
    co: vn,
    tax: 'VAT-10-OUT',
    purchaseTax: 'VAT-10-IN',
    amount: 50000,
  },
] as const;

test('setup: a GST-registered Singapore company and a Vietnamese company, synthetic, discounting on', async (t) => {
  await sg.setup();
  await vn.setup();
  t.pass('ready');
});

for (const { name, co, tax, purchaseTax, amount } of places) {
  const offs: [string, Off, string][] = [
    ['10% off', { percent: 10 }, '10%'],
    [`${amount} off each unit`, { amount }, `${amount} off each`],
  ];
  for (const [label, off, shown] of offs) {
    test(`${name}, before tax, ${label}: ${tax} 2 with no discount + ${tax} 3 at ${label}; a note for line 2's 3 units, then the rest returns line 1's 2`, async (t) => {
      const sale = await co.invoice([
        [2, tax],
        [3, tax, off],
      ]);
      const first = await co.toolNote(sale, [{ line: 2, quantity: 3 }]);
      t.deepEqual(
        co.linesOf(first.doc),
        [`-3 ${tax} ${shown}`],
        "the first note: line 2's 3 units at its discount"
      );
      t.deepEqual(
        await sale.getReturnableByLine(),
        [2, 0],
        "it takes line 2's 3 units (before: line 1's 2 and 1 of line 2's)"
      );
      const rest = await co.toolNote(sale, null);
      t.deepEqual(
        co.linesOf(rest.doc),
        [`-2 ${tax} 0%`],
        "the rest: line 1's 2 units, no discount (before: 2 at the discount)"
      );
      t.equal(rest.exact, true, 'it is the exact completing note');
      t.deepEqual(
        await co.net([sale.name!, first.doc.name!, rest.doc.name!]),
        {},
        'the sale and its notes net to 0 on every account, tax and Discounts included'
      );
      t.deepEqual(
        await co.audited(sale),
        [],
        'get_return_tax_audit lists neither note'
      );
    });

    test(`${name}, after tax, ${label}, through the core's return document: a note for line 2's 3 units, then the rest`, async (t) => {
      const sale = await co.invoice(
        [
          [2, tax],
          [3, tax, off],
        ],
        { afterTax: true }
      );
      const first = await co.coreNote(sale, { 2: 3 });
      t.deepEqual(
        co.linesOf(first.doc),
        [`-3 ${tax} ${shown}`],
        "the first note: line 2's 3 units at its discount"
      );
      t.deepEqual(await sale.getReturnableByLine(), [2, 0], "line 2's units");
      const rest = await co.coreNote(sale, null);
      t.deepEqual(
        co.linesOf(rest.doc),
        [`-2 ${tax} 0%`],
        "the core's rest: line 1's 2 units, no discount"
      );
      t.equal(rest.exact, true, 'exact');
      t.deepEqual(
        await co.net([sale.name!, first.doc.name!, rest.doc.name!]),
        {},
        'nets to 0 on every account'
      );
    });
  }

  test(`${name}: two discounts, 5% and 10%; a part of the 10% line, then the rest returns each line's own units`, async (t) => {
    const sale = await co.invoice([
      [2, tax, { percent: 5 }],
      [3, tax, { percent: 10 }],
    ]);
    const first = await co.toolNote(sale, [{ line: 2, quantity: 1 }]);
    t.deepEqual(await sale.getReturnableByLine(), [2, 2], 'one 10% unit');
    const rest = await co.toolNote(sale, null);
    t.deepEqual(
      co.linesOf(rest.doc),
      [`-2 ${tax} 5%`, `-2 ${tax} 10%`],
      'the rest: 2 at 5% and 2 at 10% (before: 1 at 5% and 3 at 10%)'
    );
    t.equal(rest.exact, true, 'exact');
    t.deepEqual(
      await co.net([sale.name!, first.doc.name!, rest.doc.name!]),
      {},
      'nets to 0'
    );
  });

  test(`${name}: the lines the other way round (10% first); a part of the undiscounted line, then the rest`, async (t) => {
    const sale = await co.invoice([
      [3, tax, { percent: 10 }],
      [2, tax],
    ]);
    const first = await co.toolNote(sale, [{ line: 2, quantity: 1 }]);
    t.deepEqual(
      await sale.getReturnableByLine(),
      [3, 1],
      'one undiscounted unit (before: one 10% unit)'
    );
    const rest = await co.toolNote(sale, null);
    t.deepEqual(
      co.linesOf(rest.doc),
      [`-3 ${tax} 10%`, `-1 ${tax} 0%`],
      'the rest: 3 at 10% and 1 undiscounted'
    );
    t.equal(rest.exact, true, 'exact');
    t.deepEqual(
      await co.net([sale.name!, first.doc.name!, rest.doc.name!]),
      {},
      'nets to 0'
    );
  });

  test(`${name}: a purchase, ${purchaseTax} 2 + ${purchaseTax} 3 at 10%; a debit note for line 2's 3 units, then the rest`, async (t) => {
    const bill = await co.invoice(
      [
        [2, purchaseTax],
        [3, purchaseTax, { percent: 10 }],
      ],
      { purchase: true }
    );
    const first = await co.toolNote(bill, [{ line: 2, quantity: 3 }]);
    const rest = await co.toolNote(bill, null);
    t.deepEqual(
      co.linesOf(rest.doc),
      [`-2 ${purchaseTax} 0%`],
      "the rest: line 1's 2 units"
    );
    t.equal(rest.exact, true, 'exact');
    t.deepEqual(
      await co.net([bill.name!, first.doc.name!, rest.doc.name!]),
      {},
      'nets to 0, input tax included'
    );
  });
}

test('pin: one discount on both lines (a split) counts as before: the first line first', async (t) => {
  const sale = await sg.invoice([
    [2, 'SR', { percent: 10 }],
    [3, 'SR', { percent: 10 }],
  ]);
  const first = await sg.toolNote(sale, [{ line: 2, quantity: 3 }]);
  t.deepEqual(
    await sale.getReturnableByLine(),
    [0, 2],
    "line 1's 2 then line 2, in line order, as before #173"
  );
  const rest = await sg.toolNote(sale, null);
  t.deepEqual(sg.linesOf(rest.doc), ['-2 SR 10%'], 'the rest: 2 at 10%');
  t.equal(rest.exact, true, 'exact');
  t.deepEqual(
    await sg.net([sale.name!, first.doc.name!, rest.doc.name!]),
    {},
    'nets to 0'
  );
});

test('pin: the tax template comes first: SR 2 at 10% + ZR 3; a ZR note with 10% off takes the ZR line, not the SR line with its discount', async (t) => {
  const sale = await sg.invoice([
    [2, 'SR', { percent: 10 }],
    [3, 'ZR'],
  ]);
  // As an owner who typed the 10% on the ZR note by hand.
  const zr = await sg.coreNote(sale, { 2: 3 }, async (doc) => {
    await (doc.items as Doc[])[0].set('itemDiscountPercent', 10);
  });
  t.deepEqual(sg.linesOf(zr.doc), ['-3 ZR 10%'], 'posted: 3 ZR at 10%');
  t.deepEqual(
    await sale.getReturnableByLine(),
    [2, 0],
    "the ZR line's 3 units: the template outranks the discount"
  );
});

test('pin: a note whose discount was changed by hand is still allowed, counts in line order, and get_return_tax_audit lists it', async (t) => {
  const sale = await sg.invoice([
    [2, 'SR'],
    [3, 'SR', { percent: 10 }],
  ]);
  // 3 units at 7%, a discount neither line has.
  const edited = await sg.coreNote(sale, { 2: 3 }, async (doc) => {
    await (doc.items as Doc[])[0].set('itemDiscountPercent', 7);
  });
  t.deepEqual(sg.linesOf(edited.doc), ['-3 SR 7%'], 'posted: 3 at 7%');
  t.deepEqual(
    await sale.getReturnableByLine(),
    [0, 2],
    'no line has 7%: line 1 then line 2, in line order, as before'
  );
  t.deepEqual(
    await sg.audited(sale),
    [[edited.doc.name, ['LINE_DISCOUNT_CHANGED']]],
    'the audit lists it for review'
  );
});

test('pin: a note whose 10% was retyped as 4.37 off each unit (the same money, another kind) is still allowed and counts as before, in line order', async (t) => {
  const sale = await sg.invoice([
    [2, 'SR'],
    [3, 'SR', { percent: 10 }],
  ]);
  // 10% of 43.70 is 4.37: the owner typed the amount instead.
  const retyped = await sg.coreNote(sale, { 2: 3 }, async (doc) => {
    const row = (doc.items as Doc[])[0];
    await row.set('itemDiscountPercent', 0);
    await row.set('setItemDiscountAmount', true);
    await row.set('itemDiscountAmount', sg.fyo.pesa(4.37));
  });
  t.ok(retyped.doc.submitted, 'posted: not refused');
  t.deepEqual(
    sg.linesOf(retyped.doc),
    ['-3 SR 4.37 off each'],
    'posted: 3 at 4.37 off each'
  );
  t.deepEqual(
    await sale.getReturnableByLine(),
    [0, 2],
    'no line has an amount: any discount, line 1 then line 2, as before #173'
  );
});

test('pin: a posted note with another price (a legacy note, edited by hand) still counts against the line with its own discount', async (t) => {
  const sale = await sg.invoice([
    [2, 'SR'],
    [3, 'SR', { percent: 10 }],
  ]);
  const first = await sg.toolNote(sale, [{ line: 2, quantity: 3 }]);
  const row = (first.doc.items ?? [])[0];
  await sg.fyo.db.update('SalesInvoiceItem', { name: row.name!, rate: '40' });
  sg.fyo.doc.removeFromCache('SalesInvoice', first.doc.name!);
  t.deepEqual(
    await sale.getReturnableByLine(),
    [2, 0],
    "a 10% note at another price takes the 10% line's 3 units, not line 1's 2"
  );
});

test('pin: a legacy line with empty discount fields matches a line without a discount', async (t) => {
  const sale = await sg.invoice([
    [2, 'SR'],
    [3, 'SR', { percent: 10 }],
  ]);
  const first = await sg.toolNote(sale, [{ line: 1, quantity: 1 }]);
  // As a line stored before the discount fields existed.
  for (const doc of [sale, first.doc]) {
    const row = (doc.items ?? [])[0];
    await sg.fyo.db.update('SalesInvoiceItem', {
      name: row.name!,
      itemDiscountPercent: null,
      itemDiscountAmount: null,
    });
    sg.fyo.doc.removeFromCache('SalesInvoice', doc.name!);
  }
  const reread = (await sg.fyo.doc.getDoc(
    'SalesInvoice',
    sale.name!
  )) as Invoice;
  t.deepEqual(
    await reread.getReturnableByLine(),
    [1, 3],
    "the empty-field note takes the empty-field line's unit"
  );
  const second = await sg.toolNote(reread, [{ line: 1, quantity: 1 }]);
  t.deepEqual(
    await reread.getReturnableByLine(),
    [0, 3],
    'a new note without a discount takes it too: empty is no discount'
  );
  t.ok(second.doc.submitted, 'posted');
});

test('pin: a note whose template was changed by hand (ZR at 10%) still counts against the line with its own discount', async (t) => {
  const sale = await sg.invoice([
    [2, 'SR'],
    [3, 'SR', { percent: 10 }],
  ]);
  const changed = await sg.coreNote(sale, { 2: 3 }, async (doc) => {
    await (doc.items as Doc[])[0].set('tax', 'ZR');
  });
  t.deepEqual(sg.linesOf(changed.doc), ['-3 ZR 10%'], 'posted: 3 ZR at 10%');
  t.deepEqual(
    await sale.getReturnableByLine(),
    [2, 0],
    "no line is ZR: the 10% line's 3 units, not line 1's 2"
  );
});

test('pin: a note whose template and discount were both changed by hand is still allowed (strict: any template, any discount)', async (t) => {
  const sale = await sg.invoice([
    [2, 'SR'],
    [3, 'ZR'],
  ]);
  await sg.toolNote(sale, [{ line: 2, quantity: 3 }]);
  // The 2 SR units returned at ZR and 10% off: neither matches line 1.
  const both = await sg.coreNote(sale, null, async (doc) => {
    const row = (doc.items as Doc[])[0];
    await row.set('tax', 'ZR');
    await row.set('itemDiscountPercent', 10);
  });
  t.ok(both.doc.submitted, 'posted: not refused');
  t.deepEqual(await sale.getReturnableByLine(), [0, 0], 'all returned');
});

test('pin: an amount and a percentage with the same number are different discounts (5.00 off each unit, then 5%)', async (t) => {
  const sale = await sg.invoice([
    [2, 'SR', { amount: 5 }],
    [3, 'SR', { percent: 5 }],
  ]);
  const first = await sg.toolNote(sale, [{ line: 2, quantity: 3 }]);
  t.deepEqual(
    await sale.getReturnableByLine(),
    [2, 0],
    "the 5% note takes the 5% line's 3 units, not the amount line's 2"
  );
  const rest = await sg.toolNote(sale, null);
  t.deepEqual(sg.linesOf(rest.doc), ['-2 SR 5 off each'], 'the rest');
  t.equal(rest.exact, true, 'exact');
  t.deepEqual(
    await sg.net([sale.name!, first.doc.name!, rest.doc.name!]),
    {},
    'nets to 0'
  );
});

test('pin: a legacy line with empty discount fields, second: a note without a discount takes it, not the 10% line before it', async (t) => {
  const sale = await sg.invoice([
    [3, 'SR', { percent: 10 }],
    [2, 'SR'],
  ]);
  const row = (sale.items ?? [])[1];
  await sg.fyo.db.update('SalesInvoiceItem', {
    name: row.name!,
    itemDiscountPercent: null,
    itemDiscountAmount: null,
  });
  sg.fyo.doc.removeFromCache('SalesInvoice', sale.name!);
  const reread = (await sg.fyo.doc.getDoc(
    'SalesInvoice',
    sale.name!
  )) as Invoice;
  await sg.toolNote(reread, [{ line: 2, quantity: 1 }]);
  t.deepEqual(
    await reread.getReturnableByLine(),
    [3, 1],
    "the empty-field line gives the unit (line order would take the 10% line's)"
  );
});

// Task-verifier ld1's pins (verdict-v1 follow-up 2): each kills a mutant of
// the key the pins above let live.
test('pin (verifier W1, the key in P2): a legacy note at another cost centre still counts against its own discount line', async (t) => {
  const sale = await sg.invoice([
    [2, 'SR'],
    [3, 'SR', { percent: 10 }],
  ]);
  const first = await sg.toolNote(sale, [{ line: 2, quantity: 3 }]);
  const row = (first.doc.items ?? [])[0];
  await sg.fyo.doc
    .getNewDoc(ModelNameEnum.CostCenter, {
      name: 'Ld1 Centres (synthetic)',
      isGroup: true,
    })
    .sync();
  await sg.fyo.doc
    .getNewDoc(ModelNameEnum.CostCenter, {
      name: 'Legacy Centre (synthetic)',
      parentCostCenter: 'Ld1 Centres (synthetic)',
    })
    .sync();
  await sg.fyo.db.update('SalesInvoiceItem', {
    name: row.name!,
    costCenter: 'Legacy Centre (synthetic)',
  });
  sg.fyo.doc.removeFromCache('SalesInvoice', first.doc.name!);
  t.deepEqual(
    await sale.getReturnableByLine(),
    [2, 0],
    "the 10% note at another centre takes the 10% line's 3 units"
  );
});

test('pin (verifier W2, the key in strict P1): the rest note with its rows out of sale order (10% row first) is exact and nets to 0', async (t) => {
  const sale = await sg.invoice([
    [2, 'SR'],
    [3, 'SR', { percent: 10 }],
  ]);
  const first = await sg.toolNote(sale, [{ line: 1, quantity: 1 }]);
  const rest = await sg.coreNote(sale, null, async (doc) => {
    const rows = doc.items as Doc[];
    const data = rows[0].getValidDict(true, true) as DocValueMap;
    for (const f of [
      'name',
      'idx',
      'parent',
      'parentSchemaName',
      'parentFieldname',
    ])
      delete data[f];
    await doc.remove('items', 0);
    await doc.append('items', data);
  });
  t.deepEqual(
    sg.linesOf(rest.doc),
    ['-3 SR 10%', '-1 SR 0%'],
    'rows: the 10% row first'
  );
  t.equal(rest.exact, true, 'exact');
  t.deepEqual(
    await sg.net([sale.name!, first.doc.name!, rest.doc.name!]),
    {},
    'nets to 0'
  );
});

for (const [label, fields] of [
  ['a negative percentage', { itemDiscountPercent: -10 }],
  ['a negative amount', { itemDiscountAmount: '-5' }],
] as const) {
  test(`pin (verifier W3, magnitudes): a posted note row stored with ${label} still counts against its own discount line`, async (t) => {
    const amount = 'itemDiscountAmount' in fields;
    const sale = await sg.invoice([
      [2, 'SR'],
      [3, 'SR', amount ? { amount: 5 } : { percent: 10 }],
    ]);
    const first = await sg.toolNote(sale, [{ line: 2, quantity: 3 }]);
    const row = (first.doc.items ?? [])[0];
    await sg.fyo.db.update('SalesInvoiceItem', {
      name: row.name!,
      ...fields,
    } as Any);
    sg.fyo.doc.removeFromCache('SalesInvoice', first.doc.name!);
    t.deepEqual(
      await sale.getReturnableByLine(),
      [2, 0],
      "takes the discount line's 3 units"
    );
  });
}

test('pin (verifier W4, exact percentages): 8% and 7.5% are different discounts', async (t) => {
  const sale = await sg.invoice([
    [2, 'SR', { percent: 8 }],
    [3, 'SR', { percent: 7.5 }],
  ]);
  await sg.toolNote(sale, [{ line: 2, quantity: 3 }]);
  t.deepEqual(
    await sale.getReturnableByLine(),
    [2, 0],
    "the 7.5% note takes the 7.5% line's 3 units"
  );
});

closeTestFyo(sg.fyo, __filename);
closeTestFyo(vn.fyo, __filename);
