/**
 * #120 InvoiceNow 3b-2: postedPartsOf, the GST F5's own per-document parts
 * (agent-tools/tools/sgGstF5.ts), exported for the InvoiceNow mapper so a
 * file tallies with the F5 by construction (3b plan §5.4).
 *
 * A synthetic Singapore company on its own chart, GST-registered, 2026-Q2:
 * - an SR 1,000 sale less an invoice discount of 100 before tax (#122);
 * - an SR 500 sale with a 10% line discount before tax;
 * - one sale with ZR 300, ES33 120 and three SR lines of 33.33 (the
 *   residue rule);
 * - an SR 200 x 2 sale and its credit note returning one;
 * - a TX 600 purchase and a ZP 80 purchase;
 * - left out: a cancelled SR 400 sale and a draft SR 70 sale.
 *
 * Expected: per code, the sum of postedPartsOf over the period's posted
 * documents equals get_gst_f5_return's byCode (base, GST and the number of
 * invoices), sales and purchases; a draft, a cancelled sale and another
 * schema are refused.
 *
 * All names, numbers and figures are made up.
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { formatUnits, Units, ZERO } from '../decimal';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { postedPartsOf } from '../tools/sgGstF5';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo();
const who = { agentId: 'sg-invoicenow-parts-120', reason: '3b-2 test' };
let seq = 0;
const k = (s: string) => `sg-invoicenow-parts-120-${s}-${++seq}`;

const CUSTOMER = 'Sample Parts Customer Pte. Ltd.';
const SUPPLIER = 'Sample Parts Supplier Pte. Ltd.';
const ITEM = 'Sample Parts Service (synthetic)';
/** A made-up number in the GST registration number's shape. */
const GST_NO = 'M91234567X';

async function write(tool: string, input: Record<string, unknown>) {
  return (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: k(tool),
      ...who,
      ...input,
    })
  ).result as Any;
}

/** A line: [rate, code, quantity, the line's other fields]. */
type Line = [number, string, number?, Record<string, unknown>?];

async function invoice(
  kind: 'sales' | 'purchase',
  date: string,
  lines: Line[],
  fields: Record<string, unknown> = {},
  draft = false
): Promise<Invoice> {
  const sales = kind === 'sales';
  const doc = fyo.doc.getNewDoc(
    sales ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice,
    {
      party: sales ? CUSTOMER : SUPPLIER,
      date: parseCalendarDate(date),
      items: lines.map(([rate, tax, quantity, more]) => ({
        item: ITEM,
        rate: fyo.pesa(rate),
        quantity: quantity ?? 1,
        tax,
        ...more,
      })),
    } as DocValueMap
  ) as Invoice;
  for (const [field, value] of Object.entries(fields))
    await doc.set(field, value as never);
  await doc.runFormulas();
  await doc.sync();
  if (!draft) await doc.submit();
  return doc;
}

const posted: { schemaName: string; name: string }[] = [];
const left: Record<string, string> = {};

test('setup: a GST-registered Singapore company, a customer, a supplier and an item', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: 'Sample Parts Pte. Ltd.',
    bankName: 'Sample Parts Bank',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  await setupInstance(':memory:', options, fyo);
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ gstRegistrationNumber: GST_NO } as DocValueMap);
  await write('create_party', { name: CUSTOMER, role: 'Customer' });
  await write('create_party', { name: SUPPLIER, role: 'Supplier' });
  await write('create_item', {
    name: ITEM,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Legal and Professional Fees',
    tax: null,
  });
  await write('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: 'Other Income',
  });
  t.ok(fyo.singles.AccountingSettings, 'company set up');
  t.end();
});

test('2026-Q2: a discounted sale, a line discount, a mixed sale, a credit note and two purchases posted', async (t) => {
  const sale = (doc: Invoice) =>
    posted.push({ schemaName: doc.schemaName, name: doc.name! });
  sale(
    await invoice('sales', '2026-04-06', [[1000, 'SR']], {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(100),
      discountAfterTax: false,
    })
  );
  sale(
    await invoice('sales', '2026-04-13', [
      [500, 'SR', 1, { itemDiscountPercent: 10 }],
    ])
  );
  sale(
    await invoice('sales', '2026-05-04', [
      [300, 'ZR'],
      [120, 'ES33'],
      [33.33, 'SR'],
      [33.33, 'SR'],
      [33.33, 'SR'],
    ])
  );
  const two = await invoice('sales', '2026-05-11', [[200, 'SR', 2]]);
  sale(two);
  const note = withReturnReason(await two.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate('2026-06-15'));
  await (note.items as Doc[])[0].set('quantity', -1);
  await note.runFormulas();
  await note.sync();
  await note.submit();
  sale(note);
  sale(await invoice('purchase', '2026-04-08', [[600, 'TX']]));
  sale(await invoice('purchase', '2026-05-27', [[80, 'ZP']]));
  const cancelled = await invoice('sales', '2026-05-15', [[400, 'SR']]);
  await cancelled.cancel();
  left.cancelled = cancelled.name!;
  left.draft = (
    await invoice('sales', '2026-06-05', [[70, 'SR']], {}, true)
  ).name!;
  t.equal(
    note.grandTotal?.float.toFixed(2),
    '-218.00',
    'the credit note: −200 and −18 GST'
  );
  t.end();
});

test('postedPartsOf summed per code equals the F5’s byCode, sales and purchases', async (t) => {
  const r = (
    await invokeAgentTool(fyo, 'get_gst_f5_return', { period: '2026-Q2' })
  ).result as Any;
  const sums: Record<string, { base: Units; gst: Units; invoices: number }> =
    {};
  const parts: Any[] = [];
  for (const d of posted) {
    const p = await postedPartsOf(fyo, d.schemaName, d.name);
    parts.push(p);
    for (const part of p.parts) {
      if (!part.code) continue;
      const key = `${d.schemaName}:${part.code}`;
      const s = (sums[key] ??= { base: ZERO, gst: ZERO, invoices: 0 });
      s.base += part.base;
      s.gst += part.gst;
      s.invoices += 1;
    }
  }
  for (const [side, schemaName] of [
    ['sales', ModelNameEnum.SalesInvoice],
    ['purchases', ModelNameEnum.PurchaseInvoice],
  ] as const)
    for (const row of r.byCode[side] as Any[]) {
      const s = sums[`${schemaName}:${row.code}`] ?? {
        base: ZERO,
        gst: ZERO,
        invoices: 0,
      };
      t.deepEqual(
        {
          base: formatUnits(s.base, 2),
          gst: formatUnits(s.gst, 2),
          invoices: s.invoices,
        },
        { base: row.base, gst: row.gst, invoices: row.invoices },
        `${side} ${row.code}: the parts add up to the F5’s row`
      );
    }
  const byCode = (side: string, code: string) =>
    (r.byCode[side] as Any[]).find((x) => x.code === code);
  t.deepEqual(
    [byCode('sales', 'SR').base, byCode('sales', 'SR').gst],
    ['1649.99', '148.50'],
    'SR: base 900 (discounted) + 450 (line discount) + 99.99 + 400 − 200; GST 81 + 40.50 + 9.00 + 36 − 18'
  );
  t.equal(byCode('sales', 'ZR').base, '300.00', 'ZR 300');
  t.equal(byCode('sales', 'ES33').base, '120.00', 'ES33 120');
  t.equal(byCode('purchases', 'TX').gst, '54.00', 'TX GST 54');
  const discounted = parts[0];
  t.equal(discounted.isReturn, false, 'the discounted sale is no return');
  t.deepEqual(
    discounted.parts.map((p: Any) => [
      p.code,
      formatUnits(p.base, 2),
      formatUnits(p.gst, 2),
    ]),
    [['SR', '900.00', '81.00']],
    'the invoice discount comes off its base (#122)'
  );
  t.equal(discounted.discount, null, 'no discount outside the GST base');
  t.deepEqual(
    parts[1].parts.map((p: Any) => [
      formatUnits(p.base, 2),
      formatUnits(p.gst, 2),
    ]),
    [['450.00', '40.50']],
    'the line discount comes off its base'
  );
  const credit = parts[4];
  t.equal(credit.isReturn, true, 'the credit note is a return');
  t.deepEqual(
    credit.parts.map((p: Any) => [
      p.code,
      formatUnits(p.base, 2),
      formatUnits(p.gst, 2),
    ]),
    [['SR', '-200.00', '-18.00']],
    'the credit note’s part is negative'
  );
  t.deepEqual(parts[0].lineIssues, [], 'no uncoded line');
  t.end();
});

test('postedPartsOf refuses a draft, a cancelled sale and another schema', async (t) => {
  for (const [schemaName, name, words] of [
    [ModelNameEnum.SalesInvoice, left.draft, /is a draft/],
    [ModelNameEnum.SalesInvoice, left.cancelled, /is cancelled/],
    [ModelNameEnum.SalesInvoice, 'SINV-NOT-THERE', /does not exist/],
    [ModelNameEnum.JournalEntry, left.draft, /SalesInvoice or PurchaseInvoice/],
  ] as const) {
    try {
      await postedPartsOf(fyo, schemaName, name);
      t.fail(`${schemaName} ${name} unexpectedly answered`);
    } catch (err) {
      t.ok(err instanceof AgentToolError, `${name}: an AgentToolError`);
      t.match((err as Error).message, words, `${schemaName} ${name} refused`);
    }
  }
  t.end();
});

test('close the company', async (t) => {
  await fyo.close();
  t.end();
});
