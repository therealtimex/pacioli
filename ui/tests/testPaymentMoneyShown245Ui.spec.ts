/**
 * Task ac1 (#245; Product/UX's v0.4.38 check, P1): a payment with a
 * write-off is named by the money that moved, then what was written off and
 * the debt settled, wherever its amount alone would say more was received:
 * the words in every language, a batch's line, a cancel's cards, linked
 * records, the link picker and the party statement. (The approvals list,
 * the approval's header, a batch page and Home are in testInbox,
 * testApprovalReview and testHomePage, beside their rigs.)
 *
 * Synthetic data only (rule 9): made-up parties, numbers and figures.
 */
import path from 'path';
import test from 'tape';
import { translate, translateCount } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { inboxWhat } from '../src/lib/inbox';
import { paymentText } from '../src/lib/paymentMoney';
import { readRelated, relatedRows } from '../src/lib/related';
import { session } from '../src/lib/session';
import type { PaymentMoney } from '../src/lib/view';
import { mountPage, settle, textOf, waitFor } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const src = path.resolve(__dirname, '../src');
const component = (n: string) => path.join(src, 'components', n);
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const tr = (lang: Lang) => (key: string, p?: Record<string, string | number>) =>
  translate(lang, key, p);

const IN: PaymentMoney = {
  paymentType: 'Receive',
  moved: '971.00',
  writtenOff: '29.00',
  settled: '1000.00',
};
const OUT: PaymentMoney = { ...IN, paymentType: 'Pay' };
const SAID = '971.00 USD received · 29.00 written off · 1,000.00 settled';

/** The session as the page finds it, put back after. */
async function withSession(run: () => Promise<void>) {
  const before = { ...session };
  Object.assign(session, {
    lang: 'en',
    role: 'approver',
    company: { id: 'sample', name: 'Sample Shop (synthetic)', currency: 'USD' },
  });
  try {
    await run();
  } finally {
    Object.assign(session, before);
  }
}

test('ac1: the words: the movement first, in and out, in every language', (t) => {
  const said = (lang: Lang, p: PaymentMoney) =>
    paymentText(
      tr(lang),
      p,
      (a) => `${a} USD`,
      (a) => a
    );
  t.deepEqual(
    [
      said('en', IN),
      said('en', OUT),
      said('vi', IN),
      said('vi', OUT),
      said('pl', IN),
      said('pl', OUT),
    ],
    [
      '971.00 USD received · 29.00 written off · 1000.00 settled',
      '971.00 USD paid · 29.00 written off · 1000.00 settled',
      'thực thu 971.00 USD · xóa nợ 29.00 · thanh toán nợ 1000.00',
      'thực chi 971.00 USD · xóa nợ 29.00 · thanh toán nợ 1000.00',
      'faktycznie otrzymano 971.00 USD · odpisano 29.00 · rozliczono 1000.00',
      'faktycznie zapłacono 971.00 USD · odpisano 29.00 · rozliczono 1000.00',
    ]
  );
  t.end();
});

test('ac1: a mixed batch’s row: each type’s own total, a written-off one by its figures', (t) => {
  const type = (o: Record<string, unknown>) => ({
    schemaName: 'Payment',
    isReturn: false,
    count: 1,
    currency: 'USD',
    ...o,
  });
  const row = {
    kind: 'batch',
    what: [],
    overview: {
      kind: 'batch',
      total: null,
      byType: [
        type({ paymentType: 'Receive', total: '1000.00', payment: IN }),
        type({ paymentType: 'Pay', total: '50.00' }),
      ],
    },
  } as Any;
  t.equal(
    inboxWhat(
      tr('en'),
      (k, n, p) => translateCount('en', k, n, p),
      row,
      (a, c) => `${a} ${c}`,
      (a) => a
    ),
    '1 payment received (971.00 USD received · 29.00 written off · 1000.00 settled), 1 payment made (50.00 USD)'
  );
  t.end();
});

test('ac1: a batch’s line and a cancel’s cards: the figures; without a write-off, the amount as before', async (t) => {
  await withSession(async () => {
    const line = {
      date: '2026-06-03',
      what: 'Green Fig (sample)',
      total: '1000.00',
      currency: 'USD',
      tag: null,
      cancel: false,
      needsReason: false,
    };
    for (const [payment, want] of [
      [IN, SAID],
      [undefined, '1,000.00 USD'],
    ] as const) {
      const m = await mountPage(component('DocumentLine.vue'), {
        props: { line: { ...line, ...(payment ? { payment } : {}) } },
      });
      t.equal(flat(m.one('doc-amount')), want, `the line: ${want}`);
      if (payment)
        t.match(
          String(m.one('payment-money')?.props.class),
          /\bwhitespace-normal\b/,
          'breaks between its figures: at 390 px the page doesn’t scroll sideways'
        );
      m.unmount();
    }
    const doc = (o: Record<string, unknown>) => ({
      schemaName: 'Payment',
      name: 'PAY-2001',
      isReturn: false,
      date: '2026-06-03',
      party: 'Green Fig (sample)',
      total: '1000.00',
      currency: 'USD',
      ...o,
    });
    const c = await mountPage(component('CancelCompare.vue'), {
      props: {
        cancels: doc({ payment: IN }),
        replacement: doc({ name: 'PAY-2002', status: 'Draft' }),
        state: 'toCancel',
        waiting: true,
      },
    });
    t.deepEqual(
      [
        flat(c.one('compare-cancelled-total')),
        flat(c.one('compare-replacement-total')),
      ],
      [SAID, '1,000.00 USD'],
      'each card its own'
    );
    c.unmount();
  });
  t.end();
});

const record = (o: Record<string, unknown>) => ({
  how: 'linked',
  schemaName: 'Payment',
  name: 'PAY-2001',
  status: 'posted',
  date: '2026-06-03',
  party: 'Green Fig (sample)',
  total: '1000.00',
  currency: 'USD',
  kind: 'Receive',
  ...o,
});
const NUM = '971.00 received · 29.00 written off · 1,000.00 settled';

test('ac1: linked records and the picker: a payment by its figures, never by the debt alone', async (t) => {
  t.deepEqual(
    readRelated([
      record({ payment: IN }),
      record({ payment: { ...IN, moved: null } }),
      record({ payment: { ...IN, paymentType: 'Other' } }),
      record({}),
    ]).map((r) => r.payment),
    [IN, undefined, undefined, undefined],
    'read whole or not at all'
  );
  await withSession(async () => {
    const rows = relatedRows(
      readRelated([
        record({ payment: IN }),
        record({ name: 'PAY-2002' }),
        record({ how: 'settles', line: 1, settled: '400.00', payment: IN }),
      ]),
      { companyCurrency: 'USD' }
    );
    const card = await mountPage(component('RelatedRecords.vue'), {
      props: { rows },
    });
    t.deepEqual(
      card.byTest('related-amount').map(flat),
      ['400.00', NUM, `${tr('en')('linkedRecords.totalWord')} 1,000.00`],
      'a settling row keeps what it settles; a plain payment its total'
    );
    t.ok(
      flat(card.byTest('related-meta')[1]).endsWith(NUM),
      'the narrow screen’s second line too'
    );
    card.unmount();

    const picker = await mountPage(component('LinkPicker.vue'), {
      props: { modelValue: [] },
      mocks: {
        'lib/useApi': {
          api: { view: async () => ({ records: [record({ payment: IN })] }) },
          token: () => 'tk',
          handleError: String,
        },
      },
    });
    await (picker.byTest('link-search')[0].props.onFocus as () => unknown)();
    await waitFor(() => picker.byTest('link-result').length > 0);
    t.ok(flat(picker.byTest('link-result')[0]).includes(NUM), 'the picker');
    picker.unmount();
  });
  t.end();
});

test('ac1: the party statement: a payment’s line says what moved; its amount and balance stay', async (t) => {
  await withSession(async () => {
    const line = (o: Record<string, unknown>) => ({
      date: '2026-06-03',
      schemaName: 'Payment',
      name: 'PAY-2001',
      kind: 'Receive',
      against: null,
      amount: '-1000.00',
      balance: '0.00',
      foreign: null,
      ...o,
    });
    const zero = '0.00';
    const st = {
      party: 'Green Fig (sample)',
      side: 'receivable',
      currency: 'USD',
      fromDate: '2026-06-01',
      toDate: '2026-06-30',
      opening: '2000.00',
      lines: [
        line({ payment: IN, balance: '1000.00' }),
        line({ name: 'PAY-2002' }),
      ],
      closing: zero,
      ageing: {
        asOf: '2026-06-30',
        buckets: {
          notDue: zero,
          '1-30': zero,
          '31-60': zero,
          '61-90': zero,
          over90: zero,
        },
        onAccount: zero,
        total: zero,
        difference: zero,
        items: [],
      },
    };
    const m = await mountPage(path.join(src, 'pages/PartyStatement.vue'), {
      route: '/statement?party=Green%20Fig&from=2026-06-01&to=2026-06-30',
      mocks: {
        'lib/useApi': {
          api: {
            view: async (_tk: string, v: string) =>
              v === 'contacts'
                ? { contacts: { party: { role: 'Customer' } } }
                : v === 'party-statement'
                ? { partyStatement: st }
                : {},
          },
          token: () => 'tk',
          handleError: String,
        },
      },
    });
    await settle(14);
    t.deepEqual(m.byTest('statement-payment').map(flat), [NUM], 'one line');
    t.ok(/[-\u2212]1,000\.00/.test(flat(m.root)), 'the amount is as before');
    m.unmount();
  });
  t.end();
});
