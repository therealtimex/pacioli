/**
 * Pacioli (task rd2, #133 piece 3, the lead's OK 12-14): the read-only
 * get_line_discount_audit, and create_draft_credit_note's refusal of a note
 * against an invoice posted with a discount amount below zero.
 *
 * A surcharge "posted before rd2" is made by skipping the new check for
 * one submit. A synthetic US company; every name and figure is made up
 * (rule 9).
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
const DATE = parseCalendarDate('2026-03-10');
let seq = 0;

const audit = async () =>
  ((await invokeAgentTool(fyo, 'get_line_discount_audit', {})).result as Any)
    .candidates as Any[];

async function invoice(opts: {
  schemaName?: 'SalesInvoice' | 'PurchaseInvoice';
  afterTax?: boolean;
  quantity?: number;
  perUnit?: number;
  percent?: number;
  submit?: boolean;
}) {
  const schemaName = opts.schemaName ?? 'SalesInvoice';
  const doc = fyo.doc.getNewDoc(schemaName, {
    party: 'LA Party',
    account: schemaName === 'SalesInvoice' ? 'Debtors' : 'Creditors',
    date: DATE,
    discountAfterTax: !!opts.afterTax,
    items: [
      {
        item: 'LA Service',
        rate: fyo.pesa(1000),
        quantity: opts.quantity ?? 2,
        tax: 'LA9',
        ...(opts.percent !== undefined
          ? { itemDiscountPercent: opts.percent }
          : {
              setItemDiscountAmount: true,
              itemDiscountAmount: fyo.pesa(opts.perUnit ?? 100),
            }),
      },
    ],
  }) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  if (opts.submit !== false) await doc.submit();
  return doc;
}

test('setup: a US company, 9% tax, discounting on', async (t) => {
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Line Audit Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await fyo.doc
    .getNewDoc('Account', {
      name: 'LA Tax',
      rootType: 'Liability',
      parentAccount: 'Duties and Taxes',
      accountType: 'Tax',
      isGroup: false,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'LA9',
      details: [{ account: 'LA Tax', rate: 9 }],
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'LA Service',
      rate: fyo.pesa(1000),
      unit: 'Unit',
      for: 'Both',
    })
    .sync();
  await fyo.doc.getNewDoc('Party', { name: 'LA Party', role: 'Both' }).sync();
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync('enableDiscounting', true);
  await settings.setAndSync('discountAccount', 'Discounts');
  t.deepEqual(await audit(), [], 'nothing to list yet');
});

let surcharge = '';

/** Every invoice's and note's modified time, to show the audit writes nothing. */
async function modifiedTimes() {
  const out: string[] = [];
  for (const schemaName of ['SalesInvoice', 'PurchaseInvoice'])
    for (const r of (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'modified'],
      orderBy: 'name',
    })) as Any[])
      out.push(`${r.name} ${String(r.modified)}`);
  return out;
}

test('rd2 audit: lists what it should, and nothing else', async (t) => {
  // Listed: after tax, 2 units (posted 200 off; once would be 100).
  const sale = await invoice({ afterTax: true });
  // Listed: its note for 1 unit (a note: listed whatever its quantity).
  const note = withReturnReason(await sale.getReturnDoc())!;
  note.date = DATE;
  await note.items![0].set('quantity', -1);
  await note.runFormulas();
  await note.sync();
  await note.submit();
  // Listed: a draft bill after tax, 3 units.
  const bill = await invoice({
    schemaName: 'PurchaseInvoice',
    afterTax: true,
    quantity: 3,
    submit: false,
  });
  // Not listed: after tax, one unit (once = per unit); after tax with a
  // percentage; before tax with an amount; a cancelled one.
  await invoice({ afterTax: true, quantity: 1 });
  await invoice({ afterTax: true, percent: 10 });
  await invoice({ afterTax: false });
  const gone = await invoice({ afterTax: true });
  await gone.cancel();
  // Listed: a surcharge posted before rd2 (the check skipped once).
  const s = (await invoice({ submit: false, perUnit: 0 })) as Any;
  s.items[0].itemDiscountAmount = fyo.pesa(-50);
  s.validateLineDiscountAmounts = async () => undefined;
  await s.runFormulas();
  await s.submit();
  surcharge = s.name;
  // Not listed: a draft saved with one before rd2 (its next save is
  // refused, which says so; only posted ones need the audit).
  const d = await invoice({ submit: false });
  await fyo.db.update('SalesInvoiceItem', {
    name: d.items![0].name!,
    itemDiscountAmount: fyo.pesa(-50),
  });
  fyo.doc.removeFromCache('SalesInvoice', d.name!);

  const before = await modifiedTimes();
  const line = {
    status: 'posted',
    returnAgainst: null,
    line: 1,
    item: 'LA Service',
    quantity: 2,
    discountAmount: '100.00',
  };
  t.deepEqual(
    await audit(),
    [
      {
        schemaName: 'SalesInvoice',
        name: sale.name,
        ...line,
        category: 'AFTER_TAX_AMOUNT',
        postedLineDiscount: '200.00',
      },
      {
        schemaName: 'SalesInvoice',
        name: note.name,
        ...line,
        returnAgainst: sale.name,
        quantity: -1,
        category: 'AFTER_TAX_AMOUNT',
        postedLineDiscount: '100.00',
      },
      {
        schemaName: 'SalesInvoice',
        name: surcharge,
        ...line,
        discountAmount: '-50.00',
        category: 'SURCHARGE_LINE',
      },
      {
        schemaName: 'PurchaseInvoice',
        name: bill.name,
        ...line,
        status: 'draft',
        quantity: 3,
        category: 'AFTER_TAX_AMOUNT',
        postedLineDiscount: '300.00',
      },
    ],
    'the sale, its note, the surcharge, the draft bill'
  );

  const out = (await invokeAgentTool(fyo, 'get_line_discount_audit', {}))
    .result as Any;
  t.match(
    out.note,
    /the ledger, totals and tax were always per unit/,
    'the note says the ledger is right'
  );
  t.match(
    out.noteVi,
    /sổ cái, tổng tiền và thuế luôn tính theo từng đơn vị/,
    'in vi too'
  );
  t.deepEqual(await modifiedTimes(), before, 'reading it changes no document');
});

test('rd2: create_draft_credit_note refuses a note against the surcharge', async (t) => {
  const out = await invokeAgentTool(fyo, 'create_draft_credit_note', {
    idempotencyKey: `rd2-la-${++seq}`,
    agentId: 'rd2-agent',
    reason: 'rd2 test',
    returnReason: 'Returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: surcharge,
    date: '2026-03-20',
  }).then(
    () => null,
    (e: Any) => e
  );
  t.ok(out, 'refused');
  t.equal(
    String(out?.message),
    `invoice: line 1 of ${surcharge} (item "LA Service") has a discount amount below zero (-50.00), a surcharge; a credit note can't return it, since it would credit more than was charged. Cancel ${surcharge} if nothing has been filed on it; otherwise make an adjusting entry with the accountant. get_line_discount_audit lists such invoices`,
    'with the reason and the way out'
  );
  const notes = await fyo.db.getAllRaw('SalesInvoice', {
    filters: { returnAgainst: surcharge },
  });
  t.equal(notes.length, 0, 'no note drafted');
});

closeTestFyo(fyo, __filename);
