/**
 * Issue 201: the card of a return that gives loyalty points back, in each
 * state and language, and the ledger line its signed content gives.
 * Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { session } from '../src/lib/session';
import { documentView, type PointsBack } from '../src/lib/view';
import { entryState, type LoyaltyEntry } from '../src/lib/lists';
import { renderSfc } from './sfc';

const file = path.resolve(__dirname, '../src/components/PointsBackCard.vue');
const BACK: PointsBack = {
  sale: 'SINV-1002',
  money: '105.00',
  program: 'Club',
  points: 5,
  value: '5.00',
  lastDay: '2026-04-18',
  today: { program: 'Club', use: 'ok', worth: null },
};
const said = async (
  extra: Partial<PointsBack>,
  props: Record<string, unknown> = {}
) =>
  (
    await renderSfc(file, {
      back: { ...BACK, ...extra },
      total: '-105.00',
      currency: 'USD',
      ...props,
    })
  )
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
const inLanguage = async (
  lang: typeof session.lang,
  run: () => Promise<void>
) => {
  const was = session.lang;
  session.lang = lang;
  try {
    await run();
  } finally {
    session.lang = was;
  }
};
const use = (
  state: NonNullable<PointsBack['today']>['use'],
  worth: string | null = null
) => ({ today: { program: 'Club', use: state, worth } });

test('issue 201: what the card says', async (t) => {
  await inLanguage('en', async () => {
    const plain = await said({});
    t.ok(
      /Pays back 105\.00.*The other 5\.00.* gives back 5 points\./.test(plain),
      plain
    );
    t.ok(/The last day to use them: .*2026/.test(plain), 'the last day');
    t.notOk(/program today|can’t use/.test(plain), 'nothing else to say');
    t.ok((await said({ points: 1 })).includes('1 point.'), 'one point');
    const stays = { stays: { points: 2, value: '2.50' } };
    t.ok(
      /to use them: .*2026.*All the goods of SINV-1002 are back, but 2\.50 .*isn’t given back \(2 points\)/.test(
        await said(stays)
      ),
      'what stays, after the last day of those given back'
    );
    t.notOk(
      /are back, but/.test(await said(stays, { cancels: true })),
      'not on a cancel'
    );
    t.ok(
      (await said({ lastDay: null })).includes('They don’t expire.'),
      'no last day'
    );

    const none = await said(
      { points: 0, value: '0.33', lastDay: null, today: null },
      { total: '-109.67' }
    );
    t.ok(
      none.includes('0.33') &&
        none.includes('no points') &&
        none.includes('return it all together'),
      none
    );
    t.notOk(/expire|until/.test(none), 'no last day for no points');
    t.equal(
      await said({ points: 0, value: '0.00', lastDay: null, today: null }),
      '',
      'no card where points paid for none of it'
    );
    const only = await said({ points: 110, value: '110.00' }, { total: '0' });
    t.ok(only.includes('110 points and no money'), only);

    const worth = await said(use('ok', '10.00'));
    t.ok(
      worth.includes('worth 5.00') && worth.includes('worth 10.00'),
      'both figures'
    );
    for (const [state, words] of [
      ['ended', 'has ended'],
      ['off', 'is switched off'],
      ['usedUp', 'has reached its use limit'],
      ['none', 'is in no loyalty program now'],
    ] as const) {
      const text = await said(use(state));
      t.ok(text.includes(words), text);
      t.notOk(
        (await said(use(state), { settled: true })).includes(words),
        `${state}: not once decided`
      );
    }
    // Their last day has passed: a warning while it waits, else only said.
    const html = async (props: Record<string, unknown>) =>
      await renderSfc(file, {
        back: { ...BACK, ...use('expired', '10.00') },
        total: '-105.00',
        currency: 'USD',
        ...props,
      });
    for (const [what, props, warns] of [
      ['waiting', {}, true],
      ['decided', { settled: true }, false],
      ['posted', { posted: true, page: true }, false],
    ] as const) {
      const card = await html(props);
      t.ok(/They have expired\. The last day/.test(card), `${what}: expired`);
      t.notOk(/worth 10|until they join/.test(card), `${what}: only that`);
      t.equal(/ui-notice/.test(card), warns, `${what}: a warning? ${warns}`);
      t.equal(/ui-card/.test(card), 'page' in props, `${what}: the page’s card?`);
      t.ok(
        /whitespace-nowrap[^>]*>[^<]*2026/.test(card),
        `${what}: the date stays on one line`
      );
    }

    const cancel = await said(use('ended'), { cancels: true });
    t.ok(cancel.includes('takes back the 5 points'), cancel);
    t.notOk(/Pays back|has ended/.test(cancel), 'a cancel says only that');
    t.equal(
      await said({ points: 0, value: '0.33' }, { cancels: true }),
      '',
      'no points: nothing to take back'
    );
  });
  t.end();
});

test('issue 201: in Vietnamese and Polish', async (t) => {
  await inLanguage('vi', async () => {
    t.ok((await said({})).includes('hoàn lại 5 điểm'), 'vi');
  });
  await inLanguage('pl', async () => {
    for (const [points, words] of [
      [1, '1 punkt.'],
      [2, '2 punkty.'],
      [5, '5 punktów.'],
    ] as const)
      t.ok((await said({ points })).includes(words), `pl: ${words}`);
  });
  t.end();
});

test('issue 201: the ledger line, from what is signed', (t) => {
  const content = (isReturn: boolean) => {
    const sign = isReturn ? '-' : '';
    return documentView(
      {
        schemaName: 'SalesInvoice',
        name: 'X',
        isReturn,
        account: 'Debtors',
        party: 'A Customer',
        grandTotal: `${sign}105.00`,
        baseGrandTotal: `${sign}105.00`,
        netTotal: `${sign}100.00`,
        exchangeRate: 1,
        items: [{ item: 'A', account: 'Sales', amount: `${sign}100.00` }],
        taxes: [{ account: 'Tax', rate: 10, amount: `${sign}10.00` }],
        redeemLoyaltyPoints: true,
        loyaltyPoints: '5',
        loyaltyExpenseAccount: 'Points given',
      } as never,
      'USD'
    ).lines.find((l) => l.account === 'Points given');
  };
  const sale = content(false);
  const back = content(true);
  t.equal(sale?.note, 'line.loyaltyPoints', 'a sale redeems them');
  t.equal(back?.note, 'line.loyaltyPointsBack', 'a return gives them back');
  t.ok(sale?.debit && !Number(sale.credit ?? 0), 'a debit');
  t.deepEqual(
    [Number(back?.credit), Number(back?.debit ?? 0)],
    [Number(sale?.debit), 0],
    'the same amount, a credit'
  );
  t.end();
});

test('issue 201: on the loyalty page', (t) => {
  const state = (points: number, returnOf?: string) =>
    entryState(
      {
        invoice: 'X',
        date: '2026-03-20',
        points,
        expiryDate: '2026-04-19',
        lastDay: '2026-04-18',
        returnOf,
      } as LoyaltyEntry,
      '2026-03-25'
    );
  t.deepEqual(
    [state(5, 'SINV-1002'), state(-5, 'SINV-1002'), state(-5)],
    ['active', 'takenBack', 'redeemed'],
    'given back, taken back by a cancel, and redeemed'
  );
  t.end();
});

test('issue 273: what it gives back changed with the sale’s other returns', async (t) => {
  const was = { money: '7.10', points: 1, value: '0.67' };
  const [drafted, now] = [{ drafted: was }, { now: was }];
  const each: [
    typeof session.lang,
    { drafted: RegExp; batch: RegExp; now: RegExp; page: RegExp }
  ][] = [
    [
      'en',
      {
        drafted:
          /When it was drafted, it paid back 7\.10.* and gave back 1 point\..* of SINV-1002 ?as they stand now\./,
        batch: /1 point\..* returns of SINV-1002 before it, those in this batch/,
        now: /it would now pay back 7\.10.* and give back 1 point\. It can’t post until/,
        page: /These are the draft’s figures\. They are worked out again/,
      },
    ],
    [
      'vi',
      {
        drafted: /Lúc lập nháp, phiếu này hoàn lại 7,10.* và 1 điểm\..*SINV-1002 tính đến nay\./,
        batch: /1 điểm\..*SINV-1002 trước phiếu này, kể cả trong lô này\./,
        now: /nay phiếu này sẽ hoàn lại 7,10.* và 1 điểm\. Phải yêu cầu duyệt lại/,
        page: /Đây là số liệu của bản nháp\./,
      },
    ],
    [
      'pl',
      {
        drafted: /zwrot obejmował 7,10.* i 1 punkt\..*zwrotów do SINV-1002 ?\./,
        batch: /1 punkt\..*wcześniejszych zwrotów do SINV-1002 ?, także/,
        now: /teraz zwrot obejmowałby 7,10.* i 1 punkt\. Nie można go/,
        page: /To dane z wersji roboczej\./,
      },
    ],
  ];
  for (const [lang, words] of each)
    await inLanguage(lang, async () => {
      const asked = await said(drafted);
      t.ok(words.drafted.test(asked), `${lang}: ${asked}`);
      const batch = await said(drafted, { batch: true });
      t.ok(words.batch.test(batch), `${lang}, in a batch: ${batch}`);
      const moved = await said(now, { settled: true });
      t.ok(words.now.test(moved), `${lang}, also once decided: ${moved}`);
      t.ok(words.page.test(await said({}, { page: true })), `${lang}: a draft`);
      for (const [what, text] of [
        ['nothing changed', await said({})],
        ['posted', await said({}, { page: true, posted: true })],
        ['a cancel', await said(now, { cancels: true })],
      ])
        t.notOk(
          Object.values(words).some((w) => w.test(text)),
          `${lang}: ${what}, none of it`
        );
    });
  t.end();
});
