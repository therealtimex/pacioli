/**
 * Issue 460: the notice on a bill at another price than its goods receipt,
 * rendered on the server: the server's words with their documents as links, in
 * a batch the bill first; at Month end one line with the list, open in the
 * year's last month; and on every page whose answer can have it.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { pricesAbove } from '../src/lib/otherPrice';
import { readFirst } from '../src/lib/periodClose';
import type { PeriodCloseCheck } from '../src/lib/periodClose';
import { loadSfc } from './sfc';

const SRC = path.resolve(__dirname, '../src');
const Notice = loadSfc(
  path.join(SRC, 'components/OtherPriceNotice.vue')
) as DefineComponent;

async function shown(props: Record<string, unknown>) {
  const links: string[] = [];
  const app = createSSRApp({ render: () => h(Notice, props) });
  app.component('RouterLink', {
    props: ['to'],
    setup(own: Record<string, unknown>, { slots }) {
      const { params } = own.to as {
        params: { schemaName: string; name: string };
      };
      links.push(`${params.schemaName}/${params.name}`);
      return () => h('a', slots.default?.());
    },
  });
  const html = await renderToString(app);
  const text = html
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\u2060/g, '')
    .replace(/\s+/g, ' ');
  return { links, text, isOpen: /<details[^>]*\sopen/.test(html) };
}
const words = (en: string) => ({ en, vi: 'vi', pl: 'pl' });
const note = {
  goods: [{ item: 'Tea box', receipts: ['PREC-1001'] }],
  words: words('Tea box: PREC-1001 has 8 at 80.\nIs the bill wrong?'),
};
const left = (isYearEnd: boolean, count = 1) => ({
  count,
  isYearEnd,
  summary: words('1 goods receipt was billed at another price: 80.'),
  todo: words('Show this to your accountant.'),
  receipts: [
    {
      receipt: 'PREC-1001',
      documents: [
        { schemaName: 'PurchaseReceipt', name: 'PREC-1001' },
        { schemaName: 'PurchaseInvoice', name: 'PINV-1001' },
      ],
      words: words('PREC-1001: 8 came in at 80 (PINV-1001).'),
    },
  ],
});

test('issue 460: on a draft and in a batch', async (t) => {
  const one = await shown({ notes: [note] });
  t.deepEqual(one.links, ['PurchaseReceipt/PREC-1001']);
  t.ok(one.text.includes('Tea box: PREC-1001 has 8 at 80.'), one.text);
  t.ok(one.text.includes('Is the bill wrong?'), one.text);
  const batch = await shown({
    notes: [{ ...note, schemaName: 'PurchaseInvoice', name: 'PINV-1007' }],
  });
  t.notOk(batch.text.includes('For each'), 'one bill has its steps itself');
  t.equal(batch.links[0], 'PurchaseInvoice/PINV-1007');
  t.equal((await shown({ notes: [] })).text.trim(), '', 'nothing without one');
});

test('issue 460: a batch tells once what all of its bills say', async (t) => {
  const bill = (name: string, last: string) => ({
    ...note,
    ...{ schemaName: 'PurchaseInvoice', name },
    words: words(`Tea box of ${name}.\nCompare it.\n${last}`),
  });
  const same = await shown({
    notes: [bill('PINV-1007', 'Wrong?'), bill('PINV-1008', 'Wrong?')],
  });
  t.equal(same.text.split('Compare it.').length, 2, 'once');
  t.ok(
    /PINV-1008\. Tea box of PINV-1008\. ?For each of these bills: ?Compare it\. ?Wrong\?/.test(
      same.text
    ),
    same.text
  );
  const other = await shown({
    notes: [bill('PINV-1007', 'Ask the supplier.'), bill('PINV-1008', 'No.')],
  });
  t.ok(
    /PINV-1007\. Tea box of PINV-1007\. ?Ask the supplier\. ?PINV-1008/.test(
      other.text
    ),
    'a step of its own stays with its bill'
  );
});

test('issue 460: above the decision, the bills by name', (t) => {
  const say = (key: string, p?: Record<string, string | number>) =>
    `${key} ${Object.values(p ?? {}).join()}`;
  t.equal(pricesAbove(['A'], say), 'otherPrice.above A');
  const five = ['A', 'B', 'C', 'D', 'E'];
  t.equal(pricesAbove(five, say), 'otherPrice.above A, B, C, D, E');
  t.equal(
    pricesAbove([...five, 'F'], say),
    'otherPrice.above A, B, C, D, E beforeItsBill.more 1'
  );
  for (const [page, its] of [
    ['ApprovalDetail', '!approval.decision && !reader && approval.otherPrice'],
    ['BatchDetail', '!superseded && batch.otherPrices?.length'],
  ]) {
    const source = fs
      .readFileSync(path.join(SRC, `pages/${page}.vue`), 'utf-8')
      .replace(/\s+/g, ' ');
    const above = (source.match(/<NoticeAbove .*?\/>/g) ?? []).filter((x) =>
      x.includes('target="other-price-heading"')
    );
    t.equal(above.length, 1, page);
    t.ok(above[0]?.includes(its), `${page}: ${above[0]}`);
  }
  t.end();
});

test('issue 460: at Month end, one line with its list', async (t) => {
  const month = await shown({ left: left(false) });
  t.ok(month.text.includes('1 goods receipt was billed'), month.text);
  t.ok(month.text.includes('Show this to your accountant.'), month.text);
  t.deepEqual(month.links, [
    'PurchaseReceipt/PREC-1001',
    'PurchaseInvoice/PINV-1001',
  ]);
  t.notOk(month.isOpen, 'closed');
  t.notOk(/more\./.test(month.text), 'all of them are listed');
  const year = await shown({ left: left(true, 53) });
  t.ok(year.isOpen, 'open in the last month of the year');
  t.ok(year.text.includes('And 52 more.'), year.text);
  t.ok(
    readFirst({ otherPrices: left(false) } as unknown as PeriodCloseCheck),
    'and it is read first'
  );
});

test('issue 474: the same for a goods receipt whose bill is from the order', async (t) => {
  const its = {
    goods: [{ item: 'Tea box', bill: 'PINV-1001', units: 6, way: 'receive' }],
    words: words('Tea box: bill PINV-1001 has 6.\nDon’t approve yet.'),
  };
  const one = await shown({ orderVats: [its] });
  t.deepEqual(one.links, ['PurchaseInvoice/PINV-1001']);
  t.ok(one.text.includes('A bill of the same order already'), one.text);
  const batch = await shown({
    orderVats: ['PREC-1002', 'PREC-1003'].map((name) => ({
      ...{ ...its, schemaName: 'PurchaseReceipt', name },
    })),
  });
  t.equal(batch.links[0], 'PurchaseReceipt/PREC-1002');
  t.ok(batch.text.includes('For each of these goods receipts:'), batch.text);
  t.ok(
    readFirst({ orderVatLeft: left(false) } as unknown as PeriodCloseCheck),
    'Month end: it is read first'
  );
  t.ok(
    readFirst({
      orderDiscountLeft: left(false),
    } as unknown as PeriodCloseCheck),
    'and so is a discount left'
  );
  for (const [page, prop] of [
    ['ApprovalDetail', ':order-vats="[approval.orderVat]"'],
    ['BatchDetail', ':order-vats="batch.orderVats"'],
    ['DocumentPage', ':order-vats="[orderVat]"'],
    ['MonthEnd', ':left="check.data.value.orderVatLeft"'],
    ['MonthEnd', ':left="check.data.value.orderDiscountLeft"'],
    ['MonthEnd', ':left="check.data.value.typedBillsLeft"'],
    ['MonthEnd', ':left="check.data.value.smallPricesLeft"'],
  ]) {
    const source = fs.readFileSync(
      path.join(SRC, `pages/${page}.vue`),
      'utf-8'
    );
    const tags = source.match(/<OtherPriceNotice[^>]*>/g) ?? [];
    t.equal(tags.filter((x) => x.includes(prop)).length, 1, page);
  }
  t.end();
});

test('issue 460: on every page whose answer can have it', (t) => {
  for (const [page, its] of [
    ['ApprovalDetail', '[approval.otherPrice]'],
    ['BatchDetail', 'batch.otherPrices'],
    ['DocumentPage', '[otherPrice]'],
    ['MonthEnd', 'otherPrices'],
  ]) {
    const source = fs.readFileSync(
      path.join(SRC, `pages/${page}.vue`),
      'utf-8'
    );
    const [, tag = ''] = /<OtherPriceNotice([^>]*)>/.exec(source) ?? [];
    t.ok(tag.includes(its), page);
  }
  t.end();
});
