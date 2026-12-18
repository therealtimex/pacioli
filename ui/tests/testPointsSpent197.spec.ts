/**
 * Issue 197: the card that says which later sales used the points a cancelled
 * or returned sale gave, in each state and language. Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { entryState } from '../src/lib/lists';
import type { LoyaltyEntry } from '../src/lib/lists';
import { pointsWords } from '../src/lib/points';
import { session } from '../src/lib/session';
import type { PointsSpent } from '../src/lib/view';
import { renderSfc } from './sfc';

const file = path.resolve(__dirname, '../src/components/PointsSpentCard.vue');
const SPENT: PointsSpent = {
  sale: 'SINV-1001',
  done: false,
  usedOn: [
    { sale: 'SINV-1003', points: 90, value: '0.90' },
    { sale: 'SINV-1004', points: 1, value: null },
  ],
};
const said = async (done: boolean, props: Record<string, unknown> = {}) => {
  const html = await renderSfc(file, {
    spent: { ...SPENT, done },
    currency: 'USD',
    ...props,
  });
  return {
    html,
    text: html
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .replace(/ ([.,:])/g, '$1')
      .trim(),
  };
};

test('issue 197: what the card says', async (t) => {
  const was = session.lang;
  try {
    for (const [lang, words] of [
      [
        'en',
        [
          'Once it is cancelled, no sale gives these points:',
          'before it was cancelled.',
          'Once these goods are back, no sale gives these points:',
          'before these goods came back.',
          '90 points used on SINV-1003, worth 0.90.',
          '1 point used on SINV-1004.',
          'aren’t taken off what the customer earns later.',
        ],
      ],
      [
        'vi',
        [
          'Khi hủy hóa đơn này,',
          'trước khi hóa đơn này bị hủy.',
          'Khi hàng này được trả lại,',
          'trước khi hàng này được trả lại.',
          '90 điểm đã dùng cho SINV-1003, trị giá 0,90.',
          '1 điểm đã dùng cho SINV-1004.',
          'không bị trừ vào điểm khách hàng được tặng sau này.',
        ],
      ],
      [
        'pl',
        [
          'Po jej anulowaniu',
          'zanim ją anulowano.',
          'Po zwrocie tych towarów',
          'zanim zwrócono te towary.',
          '90 punktów: wykorzystane na SINV-1003, o wartości 0,90.',
          '1 punkt: wykorzystane na SINV-1004.',
          'nie odejmuje się od punktów przyznanych później.',
        ],
      ],
    ] as [typeof session.lang, string[]][]) {
      session.lang = lang;
      const cards = [
        await said(false, { cancels: true }),
        await said(true, { cancels: true, page: true }),
        await said(false),
        await said(true, { page: true }),
      ];
      cards.forEach(({ text }, i) =>
        t.ok(
          [words[i], ...words.slice(4)].every((w) =>
            text.replace(/\u00a0/g, ' ').includes(w)
          ),
          `${lang} ${i}: ${text}`
        )
      );
      t.notOk(
        cards.some(({ text }) => /pointsSpent\.|\{/.test(text)),
        `${lang}: every word is there`
      );
      t.deepEqual(
        cards.map(({ html }) => /attention|warning/.test(html)),
        [true, false, true, false],
        `${lang}: a warning only while it can be decided`
      );
    }
  } finally {
    session.lang = was;
  }
});

test('issue 197: in a batch, the card says the order it is judged in', async (t) => {
  const was = session.lang;
  try {
    for (const [lang, words] of [
      ['en', 'The batch is judged in the order it posts, top to bottom'],
      ['vi', 'Lô được xét theo thứ tự ghi sổ, từ trên xuống'],
      ['pl', 'Pakiet ocenia się w kolejności księgowania, od góry'],
    ] as [typeof session.lang, string][]) {
      session.lang = lang;
      t.ok(
        (await said(false, { batch: true })).text.includes(words),
        `${lang}: said in a batch`
      );
      const { html } = await said(false, { batch: true });
      t.ok(
        html.slice(html.lastIndexOf('<p')).includes('points-spent-batch-order'),
        `${lang}: last, after the list and what stays (Product/UX S4)`
      );
      t.notOk(
        (await said(false)).html.includes('points-spent-batch-order'),
        `${lang}: not on one approval`
      );
      t.notOk(
        (await said(true, { batch: true })).html.includes(
          'points-spent-batch-order'
        ),
        `${lang}: not once posted`
      );
    }
  } finally {
    session.lang = was;
  }
  t.end();
});

test('issue 197: a large number of points, as the figures beside it', (t) => {
  const was = session.lang;
  try {
    for (const [lang, says] of [
      ['en', '38,000 points'],
      ['vi', '38.000 điểm'],
      ['pl', '38 000 punktów'],
    ] as [typeof session.lang, string][]) {
      session.lang = lang;
      t.equal(pointsWords(38000).replace(/\s/g, ' '), says, lang);
    }
  } finally {
    session.lang = was;
  }
  t.end();
});

test('issue 197: an entry by its last day', (t) => {
  const e = (lastDay: string | null) =>
    ({
      invoice: 'SINV-1001',
      date: '2026-03-01',
      points: 100,
      expiryDate: lastDay ? '2026-03-31' : '2026-03-01',
      lastDay,
    } as LoyaltyEntry);
  t.deepEqual(
    [
      entryState(e('2026-03-30'), '2026-03-30'),
      entryState(e('2026-03-30'), '2026-03-31'),
      entryState(e(null), '2036-01-01'),
    ],
    ['active', 'expired', 'active'],
    'on the last day, after it, and without an expiry'
  );
  t.deepEqual(
    [{ takenBack: true }, {}].map((x) =>
      entryState({ ...e(null), points: -20, ...x }, '2026-03-02')
    ),
    ['takenBack', 'redeemed'],
    'points a cancelled sale had earned are taken back, not redeemed'
  );
  t.deepEqual(
    [
      { redeemable: true },
      { redeemable: false },
      { redeemable: false, takenBack: true },
    ].map((x) => entryState({ ...e('2026-03-30'), ...x }, '2026-03-02')),
    ['active', 'notRedeemable', 'takenBack'],
    'only points still there are redeemable'
  );
  t.end();
});
