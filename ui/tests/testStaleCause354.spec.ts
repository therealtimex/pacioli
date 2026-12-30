/**
 * Issue 354: a request that no longer covers its document says why when the
 * server knows (staleCause), and an entry in another currency posting would
 * refuse doesn't say that it will post. Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { translate } from '../src/lib/i18n';
import { session } from '../src/lib/session';
import { shownStatus } from '../src/lib/statusShown';
import {
  approvalOutOfDate,
  batchApproveBlockers,
  batchRow,
  cantPostWarning,
  cantPostBill,
  cantPostWhy,
  foreignLinesState,
  staleCauseKey,
} from '../src/lib/view';
import type { CantPost, StaleCause } from '../src/lib/view';
import { renderSfc } from './sfc';

const LANGS = ['en', 'vi', 'pl'] as const;
const CAUSES: StaleCause[] = [
  'ASKED_BEFORE_NUMBERS',
  'NUMBERS_NOT_COVERED',
  'ACCOUNT_RATE_MOVED',
  'RETURN_COST_NEW',
  'RETURN_VALUE_NEW',
  'RETURN_GOODS_MOVED',
];
const entry: CantPost = {
  schemaName: 'JournalEntry',
  name: 'JV-1002',
  message: 'the line is for 60.00 USD, more than SERVER WORDS',
  code: 'EXCHANGE_RATE_REQUIRED',
};
const said = async (file: string, props: Record<string, unknown>) =>
  (await renderSfc(path.resolve(__dirname, '../src/components', file), props))
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

test('253: a bill’s discount and its goods receipt, in each language', async (t) => {
  for (const [why, currency] of [
    ['severalPricesPart', 'VND'],
    ['severalPricesCurrency', 'USD'],
  ]) {
    const item: CantPost = {
      schemaName: 'PurchaseInvoice',
      name: 'PINV-1003',
      message: 'SERVER WORDS',
      code: 'INVOICE_SOURCE_GONE',
      facts: { why, receipt: 'PREC-1001', item: 'Trà xanh', currency },
    };
    for (const lang of LANGS) {
      const parts = cantPostBill(item, lang)!;
      const words = parts.join(' ');
      t.equal(parts.length, why === 'severalPricesPart' ? 4 : 3);
      for (const x of ['PREC-1001', 'Trà xanh'])
        t.ok(words.includes(x), `${lang}, ${why}: ${x}`);
      t.equal(words.includes('USD'), why === 'severalPricesCurrency');
      t.notOk(/[{}]|cantPost/.test(words), 'nothing left to fill in');
      t.ok(
        words.endsWith(translate(lang, 'cantPost.billWhy.together')),
        'compare them'
      );
    }
    const page = await said('CantPostNow.vue', {
      record: { status: 'pending' },
      items: [item],
    });
    const at = [
      page.indexOf(translate('en', 'cantPost.invoice.pendingSingle')),
      ...cantPostBill(item, 'en')!.map((p) => page.indexOf(p)),
    ];
    t.ok(at[0] > 0, 'what to do now');
    t.deepEqual(
      at,
      [...at].sort((a, b) => a - b),
      'comes first, then the reason in its order'
    );
    t.equal(
      page.lastIndexOf(translate('en', 'cantPost.invoice.pendingSingle')),
      at[0],
      'and once'
    );
    t.notOk(page.includes('SERVER WORDS'));
  }
});

test('354: an entry has its own way out, not an invoice’s', (t) => {
  for (const [status, state] of [
    ['pending', 'pending'],
    ['approved', 'approved'],
  ])
    for (const [kind, key] of [
      ['Single', 'Single'],
      ['Batch', 'Batch'],
      ['Till', 'Batch'],
    ] as const) {
      const w = cantPostWarning({ status }, [entry], kind)!;
      t.same(w.keys, [`cantPost.entry.${state}${key}`], `${status}, ${kind}`);
      t.equal(
        w.title,
        status === 'pending' ? 'cantPost.titlePending' : 'cantPost.titleAny',
        'and a title that names no goods'
      );
      for (const lang of LANGS)
        t.notEqual(translate(lang, w.keys[0]), w.keys[0], `${lang}: worded`);
    }
  const both = cantPostWarning(
    { status: 'approved' },
    [entry, { schemaName: 'Shipment', name: 'SHPM-1', message: 'gone' }],
    'Batch'
  )!;
  t.same(
    both.keys,
    ['cantPost.approvedBatch', 'cantPost.entry.approvedBatch'],
    'beside goods: both ways out'
  );
  t.equal(both.title, 'cantPost.titleAny', 'under the general title');
  t.end();
});

test('354: why an entry can’t post, in the reader’s language', async (t) => {
  const facts = {
    why: 'moreThanBalance',
    account: '1121-1 USD thử',
    currency: 'USD',
    amount: '1260.5',
    available: '20',
  };
  const all: [CantPost['facts'], string[]][] = [
    [facts, ['1121-1 USD thử', 'USD']],
    [
      {
        why: 'laterEntries',
        account: '1121-1 USD thử',
        currency: 'USD',
        date: '2026-07-05',
        latest: '2026-07-10',
        entries: [{ name: 'JV-9', date: '2026-07-10' }],
      },
      ['1121-1 USD thử', 'JV-9'],
    ],
    [
      {
        why: 'laterEntries',
        account: '1121-1 USD thử',
        entries: ['JV-9', 'JV-8', 'JV-7', 'JV-6', 'JV-5'].map((name) => ({
          ...{ name, date: '2026-07-10' },
        })),
      },
      ['1121-1 USD thử', 'JV-9', 'JV-7', ' 2'],
    ],
    ...(['closed', 'bank', 'other', 'note'] as const).map(
      (by): [CantPost['facts'], string[]] => [
        {
          ...{ why: 'laterEntries', account: '1121-1 USD thử' },
          stop: { name: 'JV-9', date: '2026-07-10', by },
        },
        ['1121-1 USD thử', 'JV-9'],
      ]
    ),
    [
      { why: 'laterEntries', account: '1121-1 USD thử', moreThan: 10 },
      ['1121-1 USD thử', ' 10 '],
    ],
    [{ why: 'noGainAccount' }, []],
    [{ why: 'noLossAccount' }, []],
  ];
  const was = session.lang;
  for (const lang of LANGS) {
    session.lang = lang;
    for (const [f, has] of all) {
      const why = cantPostWhy({ facts: f }, lang)!;
      t.notOk(/[{}]|cantPost\.|exchangeRate|undefined/.test(why), why);
      for (const x of has) t.ok(why.includes(x), `${lang}: ${x}`);
      if (lang !== 'en')
        t.notEqual(why, cantPostWhy({ facts: f }, 'en'), `${lang}: its own`);
      const page = await said('CantPostNow.vue', {
        record: { status: 'pending' },
        items: [{ ...entry, facts: f }],
      });
      t.ok(page.includes(why.replace(/\s+/g, ' ')), `${lang}: on the page`);
      t.notOk(page.includes('SERVER WORDS'), 'and not the server’s');
    }
  }
  // Each stop has its own words, not another's.
  t.same(
    (['closed', 'bank', 'note'] as const).map((by) =>
      ['closed', 'bank statement', 'a credit or debit note'].findIndex((x) =>
        cantPostWhy(
          {
            facts: {
              ...{ why: 'laterEntries', account: '1121-1' },
              stop: { name: 'JV-9', date: '2026-07-10', by },
            },
          },
          'en'
        )!.includes(x)
      )
    ),
    [0, 1, 2],
    'why there is no list'
  );
  t.same(
    LANGS.map((lang) =>
      ['1,260.50', '1.260,50', '1260,50'].findIndex((n) =>
        cantPostWhy({ facts }, lang)!.includes(`${n} USD`)
      )
    ),
    [0, 1, 2],
    'amounts as each language writes them'
  );
  t.ok(cantPostWhy({ facts: all[1][0] }, 'pl')!.includes('10.07.2026'));
  for (const f of [undefined, { why: 'another' }]) {
    t.equal(cantPostWhy({ facts: f }, 'vi'), null);
    const page = await said('CantPostNow.vue', {
      record: { status: 'pending' },
      items: [{ ...entry, facts: f }],
    });
    t.ok(page.includes('SERVER WORDS'), 'a reason without words of its own');
  }
  session.lang = was;
  t.end();
});

test('354: "It will post at" only for a request that can post', (t) => {
  t.equal(foreignLinesState('approved', false), 'will', 'one that can');
  t.equal(
    foreignLinesState('approved', false, true),
    'would',
    'one that can’t'
  );
  t.equal(foreignLinesState('pending', false, true), 'would', 'waiting: too');
  t.equal(foreignLinesState('approved', true, true), 'posted', 'posted: did');
  t.end();
});

test('354: the badge says "Out of date" only when nobody edited it', (t) => {
  const a = { effectiveStatus: 'stale', current: false } as never as Parameters<
    typeof approvalOutOfDate
  >[0];
  t.same(
    [undefined, ...CAUSES].map((staleCause) =>
      approvalOutOfDate({ ...a, staleCause })
    ),
    [false, true, false, true, true, true, true],
    'not without a cause, nor when it may have been entered since'
  );
  t.notOk(
    approvalOutOfDate({
      ...a,
      effectiveStatus: 'lapsed',
      staleCause: CAUSES[0],
    }),
    'nor in another state'
  );
  t.end();
});

test('354: a batch in the list: what changed, and what nobody edited', (t) => {
  const item = (name: string, more = {}) => ({
    schemaName: 'JournalEntry',
    name,
    status: 'changed',
    ...more,
  });
  const why = (name: string, cause: string) => ({
    schemaName: 'JournalEntry',
    name,
    cause,
  });
  const row = (notCurrent: unknown[], staleCauses?: unknown[]) => {
    const r = batchRow({
      id: 'APB-1',
      status: 'pending',
      effectiveStatus: 'stale',
      integrity: { ok: true },
      summary: { totals: { debit: '1', credit: '1' } },
      notCurrent,
      staleCauses,
    } as never);
    return [r.notCurrent, r.notCovered, r.hasRefused, shownStatus(r)];
  };
  const refused = { afterRefused: true };
  t.same(row([item('A')]), [1, 0, false, 'stale'], 'edited');
  t.same(
    row([item('A')], [why('A', CAUSES[2])]),
    [0, 1, false, 'outOfDate'],
    'moved'
  );
  t.same(
    row([item('A')], [why('A', CAUSES[1])]),
    [0, 1, false, 'stale'],
    'its number may have been entered since'
  );
  t.same(
    row([item('A'), item('B')], [why('A', CAUSES[2])]),
    [1, 1, false, 'stale'],
    'one of each'
  );
  t.same(row([item('A', refused)]), [0, 0, true, 'cantPost'], 'all covered');
  t.same(
    row([item('A', refused), item('B')], [why('B', CAUSES[2])]),
    [0, 1, true, 'outOfDate'],
    'one that isn’t covered goes first'
  );
  t.same(
    row([item('A', refused), item('B')]),
    [1, 0, true, 'stale'],
    'and an edit before that'
  );
  t.same(
    batchApproveBlockers({
      status: 'pending',
      integrity: { ok: true },
      summary: { totals: { debit: '1', credit: '1' } },
      notCurrent: [item('A', refused)],
      cantPost: [{ schemaName: 'JournalEntry', name: 'B', message: 'no' }],
    } as never),
    ['block.cantPost'],
    'the refused one alone holds Approve back'
  );
  for (const lang of LANGS)
    for (const key of [
      'batch.notCovered',
      'batch.hasRefused',
      'status.cantPost',
    ])
      t.notEqual(translate(lang, key, { count: 2 }), key, `${lang}: ${key}`);
  t.end();
});

test('458: shipments since show that 8% VAT had ended: nobody edited it', async (t) => {
  const was = session.lang;
  const cause: StaleCause = 'SHIPPED_AFTER_CUT';
  const items = [{ schemaName: 'SalesInvoice', name: 'SINV-1', cause }];
  for (const lang of LANGS) {
    session.lang = lang;
    for (const [props, next] of [
      [{ cause }, 'staleCause.askAgain'],
      [{ items }, 'staleCause.askAgainBatch'],
    ] as const) {
      const words = await said('StaleCauseNote.vue', props);
      t.notOk(/[{}]|staleCause\.|undefined/.test(words), words);
      t.ok(/8( |\u00a0)?%/.test(words), 'the rate');
      t.ok(words.endsWith(translate(lang, next)), 'what next');
    }
    t.ok(
      approvalOutOfDate({
        effectiveStatus: 'stale',
        current: false,
        staleCause: cause,
      } as never),
      'out of date: nobody edited it'
    );
  }
  session.lang = was;
  t.end();
});

test('432: less is left than was approved: both figures, and why', async (t) => {
  const was = session.lang;
  const of = {
    schemaName: 'PurchaseInvoice',
    name: 'PINV-1003',
    currency: 'USD',
    before: '256.64',
    now: '204.64',
    pays: '256.64',
    by: ['PAY-1006'],
  };
  const causes: StaleCause[] = [
    'LESS_LEFT_COUNTED',
    'LESS_LEFT_POSTED',
    'LEFT_COUNTED_ANEW',
  ];
  for (const lang of LANGS) {
    session.lang = lang;
    for (const cause of causes) {
      const { before, ...rest } = of;
      const left = cause === 'LEFT_COUNTED_ANEW' ? rest : { ...rest, before };
      const items = [{ schemaName: 'JournalEntry', name: 'JV-1', cause, left }];
      for (const [props, next] of [
        [{ cause, left }, 'staleCause.askAgain'],
        [{ items }, 'staleCause.askAgainBatch'],
        [{ items, approved: true }, 'staleCause.askAloneBatch'],
      ] as const) {
        const words = await said('StaleCauseNote.vue', props);
        t.notOk(/[{}]|staleCause\.|undefined/.test(words), words);
        t.ok(words.includes('PINV-1003') && words.includes('PAY-1006'));
        t.ok(words.endsWith(translate(lang, next)), 'what next');
        if (cause !== 'LEFT_COUNTED_ANEW')
          t.equal(words.match(/(256|204)[.,]64.USD/g)?.length, 3, 'figures');
      }
      t.ok(
        approvalOutOfDate({
          effectiveStatus: 'stale',
          current: false,
          staleCause: cause,
        } as never),
        'out of date: nobody edited it'
      );
    }
  }
  session.lang = was;
  t.end();
});

test('425: a bill whose rest is counted anew: why, what comes, the version', async (t) => {
  const was = session.lang;
  const rest = {
    by: ['PREC-1004'],
    goods: [{ item: 'Tea box', units: 9 }],
    needs: '0.4.90',
    isSame: true,
  };
  for (const lang of LANGS) {
    session.lang = lang;
    for (const [cause, by] of [
      ['REST_COUNTED_SINCE', ['PREC-1004']],
      ['REST_COUNTED_UPDATED', []],
      ['REST_COUNTED_MOVED', []],
    ] as [StaleCause, string[]][]) {
      const its = { cause, rest: { ...rest, by } };
      const items = [{ schemaName: 'PurchaseInvoice', name: 'PINV-1', ...its }];
      for (const [props, next] of [
        [its, 'staleCause.askAgain'],
        [{ items, approved: true }, 'staleCause.askAloneBatch'],
      ] as const) {
        const words = await said('StaleCauseNote.vue', props);
        t.notOk(/[{}]|staleCause\.|undefined/.test(words), words);
        t.ok(words.includes('9 × Tea box') && words.includes('0.4.90'));
        t.equal(words.includes('PREC-1004'), !!by.length);
        t.ok(words.endsWith(translate(lang, next)), 'what next');
        const same = translate(lang, 'staleCause.restSame');
        t.ok(words.includes(`${same}.`), 'the same amounts');
        const { isSame, ...bare } = its.rest;
        const old = await said('StaleCauseNote.vue', { cause, rest: bare });
        t.ok(isSame && !old.includes(same), 'not where that is not known');
      }
    }
  }
  session.lang = was;
  t.end();
});

test('354: the note, for one document and for a batch', async (t) => {
  const was = session.lang;
  for (const lang of LANGS) {
    session.lang = lang;
    const say = (k: string, p?: Record<string, string | number>) =>
      translate(lang, k, p);
    for (const cause of CAUSES) {
      const one = await said('StaleCauseNote.vue', { cause });
      t.equal(
        one.toLowerCase(),
        `${say('staleCause.title')} ${say(staleCauseKey(cause))} ${say(
          'staleCause.askAgain'
        )}`.toLowerCase(),
        `${lang}, ${cause}: what, why, what next`
      );
    }
    const items = Array.from({ length: 21 }, (_, i) => ({
      schemaName: 'JournalEntry',
      name: `JV-${i + 1}`,
      cause: 'ACCOUNT_RATE_MOVED',
    }));
    const batch = await said('StaleCauseNote.vue', { items });
    t.ok(batch.includes(say('staleCause.titleBatch', { count: 21 })), 'counts');
    t.ok(batch.includes('JV-20') && !batch.includes('JV-21'), 'names 20');
    t.ok(batch.endsWith(say('staleCause.askAgainBatch')), 'what next');
    // Issue 407: approved, so the others keep their approval.
    const dates = { signed: null, now: '2026-12-29' };
    const exemption = { signed: null, now: { certificate: 'EX-1' } };
    for (const [extra, key] of [
      [{}, 'staleCause.askAloneBatch'],
      [{ dates }, 'staleCause.askAloneBatchDate'],
      [{ exemption }, 'staleCause.askAloneBatchExemption'],
    ] as const) {
      const go = await said('StaleCauseNote.vue', {
        items: [{ ...items[0], ...extra }],
        approved: true,
      });
      t.ok(go.endsWith(say(key)) && say(key) !== key, `${lang}: ${key}`);
    }
  }
  session.lang = was;
  t.end();
});
