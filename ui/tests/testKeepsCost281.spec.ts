/**
 * Issue 281: what the approver reads when a cancel leaves later documents at
 * a cost that counted it, in each language. Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { session } from '../src/lib/session';
import type { KeepsCostRow } from '../src/lib/view';
import { renderSfc } from './sfc';

const file = path.resolve(__dirname, '../src/components/KeepsCostNote.vue');
const SHIPMENT: KeepsCostRow = {
  schemaName: 'Shipment',
  name: 'SHPM-1002',
  date: '2026-03-05',
  cost: '400.00',
  why: 'INVOICED',
  invoices: ['SINV-1004'],
};
const said = async (
  rows: Partial<KeepsCostRow>[],
  lang: typeof session.lang = 'en',
  props: Record<string, unknown> = {}
) => {
  const was = session.lang;
  session.lang = lang;
  try {
    return (
      await renderSfc(file, {
        rows: rows.map((r) => ({ ...SHIPMENT, ...r })),
        schemaName: 'PurchaseReceipt',
        name: 'PREC-1003',
        currency: 'USD',
        ...props,
      })
    )
      .replace(/<!--.*?-->/g, '')
      .replace(/<[^>]+>/g, '')
      .replace(/&#39;/g, "'")
      .replace(/[\s\u2060]+/g, ' ')
      .trim();
  } finally {
    session.lang = was;
  }
};

test('issue 281: which document keeps its cost, why, and what not to do', async (t) => {
  for (const [lang, words] of [
    [
      'en',
      [
        'If Purchase receipt PREC-1003 is cancelled, these keep a cost that counted it:',
        'Shipment SHPM-1002: ',
        'It stays because it was invoiced (SINV-1004).',
        'What is sold or used later can carry the difference in its cost, but that doesn’t correct earlier periods.',
        'If no goods are left, that amount stays on the stock account',
        'A journal entry alone can’t change the cost',
        'ask your accountant whether to take the stock out',
      ],
    ],
    [
      'vi',
      [
        'Nếu hủy Phiếu nhập kho mua hàng PREC-1003',
        'Giữ nguyên vì đã lập hóa đơn (SINV-1004).',
        'Nếu không còn hàng tồn, số tiền đó nằm lại',
        'Bút toán trên sổ cái không tự làm thay đổi giá trị',
      ],
    ],
    [
      'pl',
      [
        'PREC-1003 te dokumenty zachowają koszt',
        'Pozostaje, bo wystawiono do niego fakturę (SINV-1004).',
        'Jeśli towaru już nie ma, ta kwota pozostaje',
        'Sam zapis w księdze głównej nie zmieni wyceny',
      ],
    ],
  ] as [typeof session.lang, string[]][]) {
    const text = await said([{}], lang);
    for (const w of words) t.ok(text.includes(w), `${lang}: ${w} | ${text}`);
  }
});

test('issue 281: each reason has its words in each language', async (t) => {
  const why = [
    { why: 'CLOSED', lockDate: '2026-02-28' },
    { why: 'TILL_SALE' },
    { why: 'RETURNED' },
    { why: 'USED_BY', by: 'StockMovement SMOV-1010' },
    { why: 'CAME_THROUGH', by: 'StockMovement SMOV-1010' },
    { why: 'BILL_STANDS', by: 'PurchaseInvoice PINV-1004' },
    { why: 'GOODS_WENT_OUT' },
  ] as Partial<KeepsCostRow>[];
  for (const lang of ['en', 'vi', 'pl'] as const)
    for (const r of why) {
      const text = await said([r], lang);
      t.notOk(/keepsCost\.|[{}]/.test(text), `${lang} ${r.why!}: ${text}`);
      if (r.by) t.ok(text.includes(r.by.split(' ')[1]), 'names the other one');
    }
  for (const none of ['USED_BY', 'CAME_THROUGH'] as const)
    t.notOk(
      /because/.test(await said([{ why: none }])),
      `${none}, the other one not named: no reason is said`
    );
  t.ok(
    (await said([{ why: 'GOODS_WENT_OUT' }])).includes(
      'Without Purchase receipt PREC-1003, these would have cost something else.'
    ),
    'goods that went out: its own first line'
  );
});

test('issue 281: a warning, or a quiet note where nothing has to be done', async (t) => {
  const level = async (...rows: Partial<KeepsCostRow>[]) =>
    /data-level="(\w+)"/.exec(
      await renderSfc(file, {
        rows: rows.map((r) => ({ ...SHIPMENT, ...r })),
        schemaName: 'Shipment',
        name: 'SHPM-1001',
        currency: 'USD',
      })
    )?.[1];
  t.equal(await level({}), 'attention');
  t.equal(await level({ why: 'GOODS_WENT_OUT' }), 'note');
  t.equal(await level({ why: 'GOODS_WENT_OUT' }, {}), 'attention', 'both');
});

test('issue 281: many: five first, and how many aren’t listed', async (t) => {
  const rows = Array.from({ length: 100 }, (_, i) => ({ name: `SHPM-${i}` }));
  const text = await said(rows, 'en', { count: 240 });
  t.equal(text.match(/It stays because/g)?.length, 5);
  t.ok(text.includes('Show all (100)'), text);
  t.ok(text.includes('There are 240 in all; 140 aren’t listed here.'), text);
  t.notOk((await said(rows.slice(0, 5))).includes('Show all'), 'five: all');
});

/** A row of a document that would have cost something else. */
const wentOut = (
  went: KeepsCostRow['went'],
  costWithout?: string,
  off?: string
): Partial<KeepsCostRow> => ({
  why: 'GOODS_WENT_OUT',
  went,
  ...(off ? { costWithout, off } : {}),
});

test('goods that went out: how much each is off, and the sums', async (t) => {
  const low = wentOut('SOLD', '520.00', '-120.00');
  const text = await said([low], 'en', { off: { sold: '-120.00' } });
  for (const words of [
    'Shipment SHPM-1002: 400.00. Without PREC-1003: about 520.00, so 120.00 too low.',
    'the cost of goods sold is about 120.00 too low for now, and your profit as much too high. The stock left is too high by the same amount.',
  ])
    t.ok(text.includes(words), text);
  t.notOk(text.includes('If a cost is wrong'), 'the sum says it');

  const high = await said([wentOut('USED', '390.00', '10.00')], 'en', {
    off: { used: '10.00' },
  });
  t.ok(/10\.00 too high\./.test(high), high);
  t.ok(high.includes('What is sold or used later can carry'), high);
  t.notOk(high.includes('If no goods are left'), 'the cancel brings some back');
  const mixed = await said([low, {}]);
  t.ok(mixed.includes('If no goods are left'), 'a receipt’s cancel: as before');
  const vi = await said([low], 'vi', { off: { sold: '-120.00' } });
  t.ok(vi.includes('520,00, tức là đang thiếu 120,00.'), vi);
  t.ok(vi.includes('thiếu khoảng 120,00, và lợi nhuận thừa'), vi);
  t.ok(
    /goods used is about .*10\.00 too high for now\. The stock left is too low/.test(
      high
    ),
    high
  );

  const both = await said([low], 'en', {
    off: { sold: '-120.00', used: '10.00' },
  });
  t.ok(
    both.includes('Check the remaining stock value against the combined cost'),
    both
  );
  t.notOk(both.includes('The stock left is too'), 'no amount of the stock');

  for (const [row, words] of [
    [wentOut('SOLD'), 'another amount, but Pacioli can’t say which.'],
    [wentOut('SOLD', '400.00', '0.00'), 'Without PREC-1003: about the same.'],
    [wentOut('MOVED', '390.00', '10.00'), 'Sales from the other place'],
    [wentOut('MADE', '390.00', '10.00'), 'The goods made from it'],
  ] as const) {
    const one = await said([row]);
    t.ok(one.includes(words), one);
    t.ok(one.includes('Check the remaining stock value'), 'no sum: as before');
  }
});

test('goods that went out: a year that is over', async (t) => {
  for (const [y, words] of [
    [
      { sold: '-120.00' },
      /Of the cost of goods sold, about 120\.00 is in 2025, which is over/,
    ],
    [
      { sold: '-120.00', used: '-10.00' },
      /Of the cost of the goods used, about 10\.00 is in 2025/,
    ],
    [{}, /Some of these are in 2025, which is over/],
  ] as const) {
    const off = { sold: '-120.00', earlier: [{ year: '2025', ...y }] };
    const text = await said([wentOut('SOLD', '520.00', '-120.00')], 'en', {
      off,
    });
    t.ok(words.test(text), text);
    t.ok(text.includes('or the tax return for 2025 are filed.'), text);
    for (const lang of ['vi', 'pl'] as const) {
      const other = await said([wentOut('MADE', '520.00', '-120.00')], lang, {
        off,
      });
      t.notOk(/keepsCost\.|[{}]/.test(other), other);
      t.ok(other.includes('2025'), lang);
    }
  }
});

test('issue 467: after the cancel, as it was said then', async (t) => {
  const cancelledAt = '2026-12-30T08:00:00.000Z';
  for (const [lang, done, then] of [
    ['en', 'PREC-1003 was cancelled. These kept', 'when Purchase receipt'],
    ['vi', 'PREC-1003 đã bị hủy.', 'tại thời điểm hủy'],
    ['pl', 'PREC-1003 został anulowany.', 'z chwili anulowania'],
  ] as const) {
    const after = await said([{}], lang, { cancelledAt });
    t.ok(after.includes(done), `${lang}: ${after}`);
    t.ok(after.includes(then), `${lang}: from which day it is`);
    t.ok(/30/.test(after.slice(after.indexOf(then))), `${lang}: the day`);
    t.notOk((await said([{}], lang)).includes(then), `${lang}: not before`);
  }
  t.end();
});
