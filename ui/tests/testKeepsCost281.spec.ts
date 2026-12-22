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
        'later sales even it out',
        'If no goods are left, that amount stays on the stock account',
        'Don’t correct it with a journal entry',
        'ask your accountant whether to take the stock out',
      ],
    ],
    [
      'vi',
      [
        'Nếu hủy Phiếu nhập kho mua hàng PREC-1003',
        'Giữ nguyên vì đã lập hóa đơn (SINV-1004).',
        'Nếu không còn hàng tồn, số tiền đó nằm lại',
        'Đừng sửa bằng bút toán',
      ],
    ],
    [
      'pl',
      [
        'PREC-1003 te dokumenty zachowają koszt',
        'Pozostaje, bo wystawiono do niego fakturę (SINV-1004).',
        'Jeśli towaru już nie ma, ta kwota pozostaje',
        'Nie poprawiaj tego zapisem księgowym',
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
      /It stays/.test(await said([{ why: none }])),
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
