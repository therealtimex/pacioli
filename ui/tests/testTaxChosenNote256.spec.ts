/**
 * Issue 256: what the pages say beside an invoice whose tax Pacioli chose,
 * and what a typed line says when its item's default is the other side's.
 * Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { lineRefusalWords } from '../src/lib/draftForm';
import { session, t as words } from '../src/lib/session';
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
    bill.includes('Pacioli chose this tax') &&
      bill.includes(
        'Line 1, Synthetic tea: VAT-10-IN. The item’s own tax, VAT-10-OUT, is for sales, so Pacioli used the purchase template of the same rate and kind. Check it against the supplier’s invoice.'
      ),
    bill
  );
  const sale = await said(
    [{ ...line, itemTax: 'VAT-10-IN', tax: 'VAT-10-OUT' }],
    'SalesInvoice'
  );
  t.ok(sale.endsWith('Check that it is right for this sale.'), sale);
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
    ordered.includes('as on order PO-1') &&
      ordered.includes('Line 2, Synthetic tea') &&
      ordered.includes('The tax on order PO-1, VAT-8-OUT, is for sales'),
    ordered
  );
});

test('issue 256: every wording, in each language, with every fact filled in', async (t) => {
  for (const lang of langs)
    for (const from of ['counterpart', 'order', 'orderCounterpart'] as const)
      for (const schemaName of ['PurchaseInvoice', 'SalesInvoice']) {
        const s = await said(
          [{ ...line, from, order: 'PO-1', orderTax: 'VAT-8-OUT' }],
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
