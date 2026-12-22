/**
 * Issue 256: what the pages say beside an invoice whose tax Pacioli chose,
 * and what a typed line says when its item's default is the other side's.
 * Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { lineRefusalWords } from '../src/lib/draftForm';
import { session, t as words } from '../src/lib/session';
import { groupChosen } from '../src/lib/taxChosen';
import type { TaxChosen } from '../src/lib/view';
import { renderSfc } from './sfc';

const file = path.resolve(__dirname, '../src/components/TaxChosenNote.vue');
const line: TaxChosen = {
  line: 1,
  row: 'r1',
  item: 'Synthetic tea',
  itemTax: 'VAT-10-OUT',
  tax: 'VAT-10-IN',
  from: 'counterpart',
  note: '',
};
const langs = ['en', 'vi', 'pl'] as const;
const FROM = [
  'counterpart',
  'order',
  'orderDiffers',
  'orderOnly',
  'orderCounterpart',
  'itemCutEnded',
  'itemCutOutside',
  'itemOrderNoGst',
  'itemOrderOther',
  'itemOrderNone',
] as const;
const cut = {
  through: '2026-12-31',
  day: '2027-01-05',
  received: '2027-01-04',
  early: 5,
  units: 10,
};

async function inLang<T>(lang: typeof session.lang, f: () => T | Promise<T>) {
  const was = session.lang;
  session.lang = lang;
  try {
    return await f();
  } finally {
    session.lang = was;
  }
}

const said = (
  chosen: TaxChosen[] | undefined,
  schemaName = 'PurchaseInvoice',
  lang: typeof session.lang = 'en'
) =>
  inLang(lang, async () =>
    (await renderSfc(file, { chosen, schemaName }))
      .replace(/<!--.*?-->/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );

test('issue 256: the note, for a bill, a sale and an order', async (t) => {
  t.equal(await said(undefined), '', 'nothing chosen: nothing shown');
  t.equal(await said([]), '', 'an empty list: nothing shown');
  const bill = await said([line]);
  t.ok(
    bill.includes('Tax chosen by Pacioli') &&
      bill.includes(
        'The item’s own tax is for sales, so Pacioli used the purchase template of the same rate and kind. Check it against the supplier’s invoice. Line 1 Synthetic tea VAT-10-IN'
      ),
    bill
  );
  const sale = await said(
    [{ ...line, itemTax: 'VAT-10-IN', tax: 'VAT-10-OUT' }],
    'SalesInvoice'
  );
  t.ok(
    sale.includes('is for purchases') &&
      sale.includes('Check that it is right for this sale.'),
    sale
  );
  const ordered = await said([
    { ...line, from: 'order', order: 'PO-1', orderTax: 'VAT-10-IN' },
    {
      ...line,
      line: 2,
      row: 'r2',
      from: 'orderCounterpart',
      order: 'PO-1',
      orderTax: 'VAT-8-OUT',
    },
  ]);
  t.ok(
    ordered.includes('used the tax on order PO-1. Line 1 Synthetic tea') &&
      ordered.includes('The tax on order PO-1 is for sales') &&
      ordered.includes('Line 2 Synthetic tea'),
    ordered
  );
});

test('issue 256: every wording, in each language, with every fact filled in', async (t) => {
  for (const lang of langs)
    for (const from of FROM)
      for (const schemaName of ['PurchaseInvoice', 'SalesInvoice']) {
        const s = await said(
          [{ ...line, from, order: 'PO-1', orderTax: 'VAT-8-OUT', cut }],
          schemaName,
          lang
        );
        t.ok(
          s.includes('Synthetic tea') &&
            s.includes('VAT-10-IN') &&
            !/[{}]|taxChosen\./.test(s),
          `${lang}, ${from}, ${schemaName}`
        );
      }
});

test('issue 256: a typed line whose item has the other side’s tax', async (t) => {
  for (const lang of langs)
    await inLang(lang, () => {
      for (const side of ['PURCHASE', 'SALE'])
        for (const none of ['', '_NONE']) {
          const code = `ITEM_DEFAULT_TAX_${side}${none}`;
          const facts = {
            item: 'Tea',
            tax: 'TAX-A',
            ...(none ? {} : { takes: 'TAX-B' }),
          };
          const w = lineRefusalWords({ code, facts });
          const s = w ? words(w.key, w.params) : '';
          t.ok(
            s.includes('TAX-A') &&
              s.includes('TAX-B') === !none &&
              !/[{}]|lineRefusal/.test(s),
            `${lang}, ${code}`
          );
        }
    });
});

test('issue 256: a margin set on the note stays inside its card', async (t) => {
  const html = (
    await renderSfc(file, { chosen: [line], schemaName: 'PurchaseInvoice' })
  ).replace(/<!--.*?-->/gs, '');
  const root = /<div[^>]*>/.exec(html)?.[0] ?? '';
  t.ok(root.includes('data-test="tax-chosen"'), root);
  t.notOk(
    /ui-notice/.test(root),
    "the outer box isn't the Notice, which is full width: a batch indents it"
  );
});

test('issue 256: ten lines share one explanation', async (t) => {
  const ten = Array.from({ length: 10 }, (_, i) => ({
    ...line,
    line: i + 1,
    row: `r${i + 1}`,
    item: `Tea ${i + 1}`,
  }));
  const s = await said(ten);
  t.equal(s.split('The item’s own tax').length - 1, 1, 'explained once');
  t.deepEqual(
    ten.filter((c) => !s.includes(`Line ${c.line} ${c.item} VAT-10-IN`)),
    [],
    'every line, with its item and tax'
  );
  const twoOrders = groupChosen([
    { ...line, from: 'order', order: 'PO-1' },
    { ...line, line: 2, row: 'r2', from: 'order', order: 'PO-2' },
  ]);
  t.equal(twoOrders.length, 2, 'two orders: each explained with its number');
});

test('issue 256: the line’s tax is marked, only where it is still that tax', async (t) => {
  const row = { item: line.item, quantity: '1', rate: '10', amount: '10' };
  const marks = async (tax: string, taxChosen?: TaxChosen[]) =>
    (
      await renderSfc(
        path.resolve(__dirname, '../src/components/DocumentContent.vue'),
        {
          snapshot: {
            schemaName: 'PurchaseInvoice',
            items: [
              { ...row, tax: 'VAT-8-IN' },
              { ...row, tax },
            ],
          },
          taxChosen,
        }
      )
    ).match(/Line \d+: chosen by Pacioli/g);
  const second = [{ ...line, line: 2 }];
  t.deepEqual(
    await marks('VAT-10-IN', second),
    ['Line 2: chosen by Pacioli'],
    'the second line only, in words'
  );
  t.equal(await marks('VAT-5-IN', second), null, 'another tax there: no mark');
  t.equal(await marks('VAT-10-IN'), null, 'nothing chosen: no mark');
});

test('issue 261: the order’s tax and the item’s, each named', async (t) => {
  const ordered = {
    ...line,
    itemTax: 'VAT-10-IN',
    tax: 'VAT-8-IN',
    from: 'orderDiffers' as const,
    order: 'PO-1',
    orderTax: 'VAT-8-IN',
  };
  const s = await said([
    ordered,
    { ...ordered, line: 2, row: 'r2' },
    { ...ordered, line: 3, row: 'r3', itemTax: 'VAT-5-IN' },
  ]);
  t.equal(
    s.split('Order PO-1 says VAT-8-IN').length - 1,
    2,
    'two item taxes, two explanations: the lines alike share theirs'
  );
  t.ok(s.includes('the item’s tax is VAT-5-IN. Pacioli used the order’s'), s);
  const late = {
    ...line,
    itemTax: 'VAT-10-IN',
    from: 'itemCutEnded' as const,
    order: 'PO-1',
    orderTax: 'VAT-8-IN',
    cut,
  };
  const whole = await said([late]);
  t.ok(whole.includes('5 of the 10 were received by'), whole);
  const { early, units, ...all } = cut;
  t.ok(early < units, 'the part, when only some came in time');
  t.notOk(
    (await said([{ ...late, cut: all }])).includes('were received by'),
    'none came in time: no part'
  );
});
