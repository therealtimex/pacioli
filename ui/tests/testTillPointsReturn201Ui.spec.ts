/**
 * Task lp1 (Refs issue 201 part 2): the till's return screen for a sale paid
 * with loyalty points. The cashier first asks for the figures (what to pay
 * back, how many points go back), sees them, and records the return on
 * them; changed since, they are shown again to check. While another till
 * session holds an unposted return of the sale, none here. The receipt
 * and the session's summary say the points given back. Synthetic data.
 */
import path from 'path';
import test from 'tape';
import type { ReturnPreview, ReturnSource } from '../src/lib/till';
import { amt } from '../src/lib/format';
import { translate } from '../src/lib/i18n';
import { session } from '../src/lib/session';
import * as focusHeading from '../src/lib/focusHeading';
import { allNodes, mountPage, renderSfc, settle, textOf, waitFor } from './sfc';

const root = path.resolve(__dirname, '../..');
const form = path.resolve(__dirname, '../src/components/till/ReturnForm.vue');
const SOURCE: ReturnSource = {
  invoice: 'SINV-1002',
  customer: 'Sample member',
  sameSession: false,
  posted: true,
  pointsSale: true,
  lines: [
    {
      line: 1,
      item: 'Cup',
      itemName: 'Cup',
      unit: null,
      sold: 2,
      returnable: 2,
      rate: '100.00',
    },
  ],
};
const FIGURES: ReturnPreview = {
  returnAgainst: 'SINV-1002',
  total: '105.00',
  refund: { method: 'Cash', amount: '105.00' },
  creditedToAccount: '0.00',
  pointsBack: { points: 5, value: '5.00' },
};

type Emitted = { check: unknown[]; submit: unknown[]; edit: number };

async function screen(
  extra: Partial<ReturnSource>,
  props: Record<string, unknown> = {}
) {
  const emitted: Emitted = { check: [], submit: [], edit: 0 };
  const page = await mountPage(form, {
    props: {
      session: 'TILL-0002',
      currency: 'USD',
      methods: [{ name: 'Cash', type: 'Cash', account: 'Cash' }],
      sending: false,
      onCheck: (b: unknown) => emitted.check.push(b),
      onSubmit: (b: unknown) => emitted.submit.push(b),
      onEdit: () => emitted.edit++,
      ...props,
    },
    mocks: {
      'lib/useApi': {
        api: {
          view: () => Promise.resolve({ source: { ...SOURCE, ...extra } }),
        },
        token: () => 'synthetic',
        handleError: String,
      },
    },
  });
  const input = page.where('id', 'till-return-invoice')[0];
  for (const h of [input?.props['onUpdate:modelValue'], input?.props.onInput])
    if (typeof h === 'function')
      (h as (v: unknown) => unknown)({ target: { value: 'SINV-1002' } });
  await settle(2);
  const forms = () =>
    allNodes(page.byTest('till-return')[0]).filter((n) => n.tag === 'form');
  (forms()[0].props.onSubmit as (e: unknown) => unknown)({
    preventDefault() {},
  });
  await settle(4);
  const typeQty = async (v: string) => {
    const q = page.byTest('till-return-qty')[0];
    (q.props['onUpdate:modelValue'] as (v: unknown) => unknown)(v);
    await settle(2);
  };
  const send = async () => {
    (forms()[1].props.onSubmit as (e: unknown) => unknown)({
      preventDefault() {},
    });
    await settle(2);
  };
  const button = () => textOf(page.byTest('till-return-send')[0]).trim();
  return { page, emitted, typeQty, send, button };
}

test('issue 201: a sale paid with points: the figures are asked first, nothing is sent', async (t) => {
  const s = await screen({});
  t.equal(
    textOf(s.page.byTest('till-return-points-sale')[0]).trim(),
    translate('en', 'till.return.pointsSale', { invoice: 'SINV-1002' }),
    'it says the figures come first'
  );
  await s.typeQty('1');
  t.equal(
    s.button(),
    translate('en', 'till.return.check'),
    'the button asks for them'
  );
  await s.send();
  t.deepEqual(
    [s.emitted.check, s.emitted.submit.length],
    [
      [
        {
          returnAgainst: 'SINV-1002',
          lines: [{ item: 'Cup', line: 1, quantity: '1' }],
          refundMethod: 'Cash',
        },
      ],
      0,
    ],
    'asked for these quantities and method; no return sent'
  );
  t.ok(s.emitted.edit > 0, 'a quantity typed drops figures shown before');
  s.page.unmount?.();
});

for (const changed of [false, true])
  test(`issue 201: its figures shown${
    changed ? ', changed since' : ''
  }: in words, then recorded on them`, async (t) => {
    const s = await screen({}, { figures: FIGURES, figuresChanged: changed });
    await s.typeQty('1');
    const box = s.page.byTest('till-return-figures')[0];
    t.equal(
      textOf(s.page.byTest('till-return-figures-text')[0]).trim(),
      translate('en', 'till.return.figures', {
        amount: amt('105.00', 'USD'),
        method: 'Cash',
        points: '5 points',
      }),
      'pay back 105.00 in cash, give back 5 points'
    );
    t.equal(
      textOf(box).includes(translate('en', 'till.return.figuresChanged')),
      changed,
      changed ? 'and that they changed' : 'nothing said of a change'
    );
    t.equal(
      s.button(),
      translate('en', 'till.return.confirm'),
      'the button records on them'
    );
    await s.send();
    t.deepEqual(
      [s.emitted.submit, s.emitted.check.length],
      [
        [
          {
            returnAgainst: 'SINV-1002',
            lines: [{ item: 'Cup', line: 1, quantity: '1' }],
            refundMethod: 'Cash',
            expected: FIGURES,
          },
        ],
        0,
      ],
      'sent with the figures shown as expected'
    );
    s.page.unmount?.();
  });

test('issue 201: paid wholly in points: pay back nothing, give back the points', async (t) => {
  const s = await screen(
    {},
    {
      figures: {
        ...FIGURES,
        total: '0.00',
        refund: null,
        pointsBack: { points: 100, value: '100.00' },
      },
    }
  );
  t.equal(
    textOf(s.page.byTest('till-return-figures-text')[0]).trim(),
    translate('en', 'till.return.figuresNothing', { points: '100 points' }),
    'in words'
  );
  // Product/UX S4-1: nothing to pay back, so no way to pay it back to pick;
  // the return is still recorded on these figures.
  await s.typeQty('1');
  t.deepEqual(
    [
      s.page.byTest('till-return-method').length,
      s.page.byTest('till-return-send').length,
    ],
    [0, 1],
    'no "Refund by" to change; the button to record it'
  );
  s.page.unmount?.();
  const paid = await screen({}, { figures: FIGURES });
  t.equal(
    paid.page.byTest('till-return-method').length,
    1,
    'money paid back: "Refund by" stays'
  );
  paid.page.unmount?.();
});

test("issue 201: the points in words: one point, and grouped the language's way", async (t) => {
  const one = await screen(
    {},
    { figures: { ...FIGURES, pointsBack: { points: 1, value: '1.00' } } }
  );
  t.equal(
    textOf(one.page.byTest('till-return-figures-text')[0]).trim(),
    `Pay back ${amt('105.00', 'USD')} (Cash), and give back 1 point.`,
    'one point, not "1 points"'
  );
  one.page.unmount?.();
  const lang = session.lang;
  session.lang = 'vi';
  try {
    const vi = await screen(
      {},
      {
        currency: 'VND',
        figures: {
          ...FIGURES,
          total: '0',
          refund: null,
          pointsBack: { points: 200000, value: '200000' },
        },
      }
    );
    t.equal(
      textOf(vi.page.byTest('till-return-figures-text')[0]).trim(),
      'Không trả tiền, và hoàn 200.000 điểm.',
      'Vietnamese: 200.000 điểm, as its money is grouped'
    );
    vi.page.unmount?.();
  } finally {
    session.lang = lang;
  }
});

test('issue 201: another till session has a return of it: none here until that session posts', async (t) => {
  const s = await screen({
    pointsReturnInOtherSession: { invoice: 'SINV-1011', session: 'TILL-0007' },
  });
  t.equal(
    textOf(s.page.byTest('till-return-points-in-other-session')[0]).trim(),
    'SINV-1002 was paid with loyalty points, and till session TILL-0007 has a return of it (SINV-1011) that isn’t posted yet. Return the rest here once that session is posted.',
    'names the session and the return, and says what to do'
  );
  t.deepEqual(
    [
      s.page.byTest('till-return-qty').length,
      s.page.byTest('till-return-send').length,
    ],
    [0, 0],
    'no quantity to fill, nothing to send'
  );
  s.page.unmount?.();
});

test('issue 201 (Product/UX S3-3): the other till session is a link for an approver, words only for a cashier', async (t) => {
  const before = { ...session };
  const words =
    'SINV-1002 was paid with loyalty points, and till session TILL-0007 has a return of it (SINV-1011) that isn’t posted yet. Return the rest here once that session is posted.';
  try {
    const shown: Record<string, [string, unknown]> = {};
    for (const role of ['cashier', 'approver'] as const) {
      Object.assign(session, { role, lang: 'en' });
      const s = await screen({
        pointsReturnInOtherSession: {
          invoice: 'SINV-1011',
          session: 'TILL-0007',
        },
      });
      const link = s.page.byTest('till-return-other-session-link')[0];
      shown[role] = [
        textOf(s.page.byTest('till-return-points-in-other-session')[0])
          .replace(/\s+/g, ' ')
          .trim(),
        link
          ? [
              textOf(link).trim(),
              String(link.props.href ?? '').replace(/^#/, ''),
            ]
          : null,
      ];
      s.page.unmount?.();
    }
    t.deepEqual(
      shown,
      {
        cashier: [words, null],
        approver: [words, ['TILL-0007', '/till/sessions/TILL-0007']],
      },
      'the same words; the session a link to its page for an approver only'
    );
  } finally {
    Object.assign(session, before);
  }
});

test('issue 201 (Product/UX S2): a loyalty row keeps its amount whole (pl, 200 points)', async (t) => {
  const before = session.lang;
  session.lang = 'pl';
  try {
    const receiptOf = (extra: Record<string, unknown>) =>
      renderSfc(path.join(root, 'ui/src/components/till/TillReceipt.vue'), {
        receipt: {
          pdf: '/api/view/till-receipt/SINV-1010',
          number: 'SINV-1010',
          session: 'TILL-0002',
          till: null,
          at: '2026-12-18T03:15:00Z',
          customer: 'Sample member',
          currency: 'PLN',
          lines: [],
          netTotal: '0.00',
          discountTotal: '0.00',
          taxTotal: '0.00',
          grandTotal: '0.00',
          payments: [],
          change: '0',
          coupon: null,
          loyaltyRedeemed: null,
          loyaltyReturned: null,
          vatInvoiceFollows: false,
          ...extra,
        },
      });
    const back = await receiptOf({
      isReturn: true,
      loyaltyReturned: { points: '200', amount: '200.00', worth: '200.00' },
    });
    const sale = await receiptOf({
      isReturn: false,
      loyaltyRedeemed: { points: '200', amount: '200.00' },
    });
    const ddOf = (html: string, test: string) =>
      new RegExp(`<dd[^>]*data-test="${test}"[^>]*>`).exec(html)?.[0] ??
      new RegExp(`<dd[^>]*class="[^"]*"[^>]*data-test="${test}"`).exec(
        html
      )?.[0] ??
      '';
    for (const [html, test] of [
      [back, 'till-receipt-points-back-amount'],
      [sale, 'till-receipt-loyalty-amount'],
    ] as const) {
      const dd = ddOf(html, test);
      t.ok(
        /class="[^"]*\bwhitespace-nowrap\b/.test(dd) && /200,00/.test(html),
        `${test}: kept on one line: ${dd}`
      );
    }
  } finally {
    session.lang = before;
  }
});

test('issue 201: the receipt and the session summary say the points given back', async (t) => {
  const before = session.lang;
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      session.lang = lang;
      const receipt = await renderSfc(
        path.join(root, 'ui/src/components/till/TillReceipt.vue'),
        {
          receipt: {
            pdf: '/api/view/till-receipt/SINV-1003',
            number: 'SINV-1003',
            session: 'TILL-0002',
            till: null,
            at: '2026-12-18T03:15:00Z',
            customer: 'Sample member',
            currency: 'USD',
            lines: [
              {
                itemName: 'Cup',
                quantity: '-1',
                unit: 'Unit',
                rate: '100.00',
                discount: '0.00',
                amount: '-100.00',
              },
            ],
            netTotal: '-100.00',
            discountTotal: '0.00',
            taxTotal: '-9.55',
            grandTotal: '-105.00',
            payments: [{ method: 'Cash', amount: '-105.00' }],
            change: '0',
            coupon: null,
            loyaltyRedeemed: null,
            loyaltyReturned: { points: '5', amount: '4.55', worth: '5.00' },
            isReturn: true,
            vatInvoiceFollows: false,
          },
        }
      );
      const row = /data-test="till-receipt-points-back"[\s\S]*?<\/div>/.exec(
        receipt
      )?.[0];
      const text = (row ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      // Product/UX S4-2: worth 5.00 with tax, given back at 4.55: the row
      // says both, as the paper does.
      t.ok(
        text.includes(
          translate(lang, 'till.receipt.loyaltyBackWorth', {
            points: '5',
            worth: amt('5.00', 'USD'),
          })
        ) && /4[.,]55/.test(text),
        `${lang}: the receipt's row: ${text.trim()}`
      );
    }
    // The sale's row the same way; without a worth of their own, the points
    // only.
    session.lang = 'en';
    const saleRow = async (redeemed: Record<string, string>) => {
      const html = await renderSfc(
        path.join(root, 'ui/src/components/till/TillReceipt.vue'),
        {
          receipt: {
            pdf: '/api/view/till-receipt/SINV-1004',
            number: 'SINV-1004',
            session: 'TILL-0002',
            till: null,
            at: '2026-12-18T03:15:00Z',
            customer: 'Sample member',
            currency: 'USD',
            lines: [],
            netTotal: '100.00',
            discountTotal: '0.00',
            taxTotal: '9.55',
            grandTotal: '105.00',
            payments: [{ method: 'Cash', amount: '105.00' }],
            change: '0',
            coupon: null,
            loyaltyRedeemed: redeemed,
            loyaltyReturned: null,
            isReturn: false,
            vatInvoiceFollows: false,
          },
        }
      );
      return (
        /<dt[^>]*>(?:(?!<\/dt>)[\s\S])*Loyalty points(?:(?!<\/dt>)[\s\S])*<\/dt>/.exec(
          html
        )?.[0] ?? ''
      )
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    };
    t.deepEqual(
      [
        await saleRow({ points: '10', amount: '9.10', worth: '10.00' }),
        await saleRow({ points: '10', amount: '10.00' }),
      ],
      [
        translate('en', 'till.receipt.loyaltyWorth', {
          points: '10',
          worth: amt('10.00', 'USD'),
        }),
        translate('en', 'till.receipt.loyalty', { points: '10' }),
      ],
      "the sale's row: with its worth with tax where it differs; else the points"
    );
  } finally {
    session.lang = before;
  }
  const card = await renderSfc(
    path.join(root, 'ui/src/components/till/TillSectionCard.vue'),
    {
      section: {
        session: 'TILL-0002',
        till: null,
        cashier: 'Sample cashier',
        openedAt: '2026-12-18T01:00:00Z',
        closedAt: '2026-12-18T11:00:00Z',
        currency: 'USD',
        sales: { count: 0, total: '0.00' },
        returns: { count: 1, total: '105.00' },
        discounts: '0.00',
        taxes: '-9.55',
        loyaltyRedeemed: { points: 0, amount: '0.00' },
        loyaltyReturned: { points: 5, amount: '4.55' },
        byMethod: [
          {
            method: 'Cash',
            type: 'Cash',
            account: 'Cash',
            taken: '0.00',
            refunded: '105.00',
          },
        ],
        openingCount: [{ denomination: '1', count: 310 }],
        openingTotal: '310.00',
        expectedCash: '205.00',
        closingCount: [{ denomination: '1', count: 205 }],
        closingTotal: '205.00',
        difference: '0.00',
        overShort: null,
        cashOut: null,
      },
      source: 'stored',
    }
  );
  const row = /data-test="till-section-points-back"[\s\S]*?<\/div>/.exec(
    card
  )?.[0];
  const text = (row ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  t.ok(
    text.includes(translate('en', 'till.section.loyaltyBack')) &&
      /5 points · \$?4\.55/.test(text),
    `the summary's row: ${text.trim()}`
  );
  // Product/UX S3-2: the two loyalty rows in one list, both in the first
  // column (at 1280 the grid no longer splits them around the tax rows),
  // and "Loyalty redeemed" in points too.
  const loyalty =
    /<dl[^>]*data-test="till-section-loyalty"[\s\S]*?<\/dl>/.exec(card)?.[0] ??
    '';
  const rowTag = (test: string) =>
    new RegExp(`<div[^>]*data-test="${test}"[^>]*>`).exec(loyalty)?.[0] ?? '';
  const redeemed = (
    /data-test="till-section-points-redeemed"[\s\S]*?<\/div>/.exec(
      loyalty
    )?.[0] ?? ''
  )
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
  t.ok(
    ['till-section-points-redeemed', 'till-section-points-back'].every((x) =>
      /\bsm:col-start-1\b/.test(rowTag(x))
    ) && /0 points · \$?0\.00/.test(redeemed),
    `together in the first column; redeemed in points: ${redeemed.trim()}`
  );
});

test("issue 201 (verdict v21 S2): the session page says when a return's points moved", async (t) => {
  const before = { ...session };
  Object.assign(session, { role: 'approver', name: 'Dee', lang: 'en' });
  const page = await mountPage(
    path.join(root, 'ui/src/pages/TillSession.vue'),
    {
      props: { name: 'TILL-0004' },
      route: '/till/sessions/TILL-0004',
      mocks: {
        'lib/focusHeading': { ...focusHeading },
        'lib/useApi': {
          token: () => 'synthetic-token',
          handleError: String,
          api: {
            view: async () => ({
              session: {
                name: 'TILL-0004',
                status: 'open',
                cashier: 'Dee',
                cashierLogin: null,
                openedAt: '2026-12-18T03:00:00Z',
                currency: 'USD',
                sales: [],
                batch: null,
                expected: null,
                section: null,
                tie: null,
                changedReturns: [
                  {
                    invoice: 'SINV-1028',
                    returnAgainst: 'SINV-1026',
                    paid: '10.03',
                    now: '10.03',
                    points: { saved: 25, now: 26 },
                  },
                  {
                    invoice: 'SINV-1030',
                    returnAgainst: 'SINV-1027',
                    paid: '10.03',
                    now: '10.02',
                    short: '0.01',
                    points: { saved: 1, now: 2 },
                  },
                ],
              },
            }),
          },
        },
      },
    }
  );
  try {
    await waitFor(() => page.byTest('till-changed-return').length === 2);
    const [only, both] = page.byTest('till-changed-return');
    const text = (n: unknown) =>
      textOf(n as Parameters<typeof textOf>[0])
        .replace(/\s+/g, ' ')
        .trim();
    t.ok(
      text(only).includes(
        'SINV-1028, a return of SINV-1026, gives back 26 points now, not the 25 points on its receipt'
      ) &&
        text(only).includes(
          `Its money, ${amt('10.03', 'USD')}, is the same.`
        ) &&
        text(only).includes(
          'so its receipt and the customer’s points agree. Hand over nothing.'
        ),
      `only its points moved: ${text(only)}`
    );
    t.ok(
      text(both).includes(
        'Its loyalty points change too: 2 points now, not the 1 point on its receipt.'
      ),
      `money and points: the points said too, "1 point": ${text(both)}`
    );
  } finally {
    page.unmount?.();
    Object.assign(session, before);
  }
});
