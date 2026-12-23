/**
 * Issue 317: what an approval says about a refund before it posts, in
 * English, Vietnamese and Polish (lib/refunds.ts), and the status and the
 * refusal words of a refunded note. Synthetic only.
 */
import test from 'tape';
import { check, other, tieCheck } from '../gallery/refundChecks';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { refundLines, refundShort, toCheck } from '../src/lib/refunds';
import type { RefundCheck } from '../src/lib/refunds';
import { documentStatusKey } from '../src/lib/views';

const LANGS: Lang[] = ['en', 'vi', 'pl'];
const words = (lang: Lang) => ({
  t: (k: string, p?: Record<string, string | number>) => translate(lang, k, p),
  money: (v: string) => `$${v}`,
  day: (d: string | null) => d ?? '',
});
const lines = (c: RefundCheck, lang: Lang = 'en') =>
  refundLines(c, words(lang));
const said = (c: RefundCheck) => lines(c).map((l) => l.text);

const DEPOSIT = tieCheck({
  toCheck: true,
  tie: {
    schemaName: 'Payment',
    name: 'PAY-1007',
    date: '2026-06-12',
    unexplained: '200.00',
    heldTax: { amount: '20.00', date: '2026-07-02', insteadOf: '2026-06-12' },
  },
});
const ON_ACCOUNT = check({
  kind: 'onAccount',
  note: null,
  others: [],
  notes: [
    { name: 'SINV-1010', amount: '200.00' },
    { name: 'SINV-1012', amount: '45.00' },
  ],
});

test('refund checks: the English sentences', (t) => {
  t.deepEqual(
    said(check()),
    [
      'Blue Door Café may have been refunded already: PAY-1007 of 2026-06-12 paid them $200.00 and isn’t tied to a credit note. Unpaid invoices aside, Debtors shows $0.00 owed to Blue Door Café, less than the $200.00 their credit notes say.',
    ],
    'the account owes back less than the notes say'
  );
  t.deepEqual(
    said(check({ others: [other({}), other({ name: 'PAY-1008' })] })).map((l) =>
      l.includes('Unpaid invoices aside')
    ),
    [false, true],
    'two of them: what the account shows is said once, after the last'
  );
  t.deepEqual(
    said(check({ strong: false, others: [other({ left: '150.00' })] })),
    [
      'PAY-1007 of 2026-06-12 also paid Blue Door Café $200.00 and isn’t tied to a credit note. Check that it wasn’t this refund. $150.00 of it isn’t tied.',
    ],
    'the balance explains every note: weaker, no "may have been"'
  );
  t.deepEqual(
    said(check({ strong: false, others: [other({ note: 'SINV-1010' })] })),
    [
      'PAY-1007 of 2026-06-12 already refunded SINV-1010 with the same amount, $200.00. Check that this isn’t the same refund.',
    ],
    'the same amount, tied already'
  );
  t.deepEqual(
    said(
      check({
        others: [
          other({ state: 'approved' }),
          other({ state: 'waiting', tie: true }),
        ],
      })
    ),
    [
      'Another refund to Blue Door Café is approved and not posted yet: PAY-1007 of 2026-06-12, $200.00. Check that it isn’t the same one.',
      'Another entry that ties a refund to Blue Door Café is waiting for approval too: PAY-1007 of 2026-06-12, $200.00. Check that it isn’t for the same refund.',
    ],
    'not posted: said as such, never as money paid'
  );
  t.deepEqual(
    said(ON_ACCOUNT),
    [
      'This payment names no credit note. Still to refund to Blue Door Café: SINV-1010, $200.00; SINV-1012, $45.00.',
    ],
    'on account'
  );
  t.deepEqual(
    said(DEPOSIT),
    [
      'The account still shows $200.00 owed to Blue Door Café. Check that PAY-1007 wasn’t for something else, such as a deposit.',
      'No money moves. PAY-1007 of 2026-06-12 was the refund of SINV-1010.',
      'This moves $20.00 of tax held until payment on 2026-07-02, not on 2026-06-12, when it fell due. If the tax return for that period is already filed, ask your accountant.',
    ],
    'a tie: what to check first, then the facts'
  );
  t.end();
});

test('refund checks: a fact is no warning', (t) => {
  t.deepEqual(
    lines(DEPOSIT).map((l) => l.check),
    [true, false, false],
    'only the unexplained balance is to be checked'
  );
  t.deepEqual(toCheck([tieCheck()]), [], 'a plain tie has nothing to check');
  t.equal(
    refundShort([tieCheck()], words('en').t),
    null,
    'and nothing above the decision'
  );
  t.equal(refundShort(undefined, words('en').t), null, 'an older server: none');
  t.deepEqual(
    [check(), DEPOSIT, ON_ACCOUNT].map((c) => refundShort([c], words('en').t)),
    [
      'There may be another refund for Blue Door Café.',
      'PAY-1007 may have been for something else than a refund to or from Blue Door Café.',
      'This names no credit or debit note, and Blue Door Café has some still to refund.',
    ],
    'the short line for each'
  );
  t.end();
});

test('refund checks: whole in every language, and every document linked', (t) => {
  const states = [
    'posted',
    'drafted',
    'waiting',
    'approved',
    'inBatch',
  ] as const;
  const cases = [true, false].flatMap((sales) => {
    const side = {
      sales,
      noteType: sales ? 'SalesInvoice' : 'PurchaseInvoice',
    };
    return [
      ...states.flatMap((state) =>
        [true, false].map((tie) =>
          check({ ...side, others: [other({ state, tie, left: '1.00' })] })
        )
      ),
      check({ ...side, strong: false }),
      check({ ...side, others: [other({ note: 'SINV-1010' })] }),
      { ...ON_ACCOUNT, ...side },
      { ...ON_ACCOUNT, ...side, notes: [], toCheck: false },
      { ...DEPOSIT, ...side },
      check({
        ...side,
        others: [],
        restMayBeTax: '10.00',
        toCheck: false,
      }),
    ];
  });
  for (const lang of LANGS) {
    const wrong: string[] = [];
    for (const c of cases) {
      const all = lines(c, lang);
      if (!all.length) wrong.push(`nothing said: ${JSON.stringify(c)}`);
      for (const { text, documents } of all) {
        if (/[{}]|refundCheck\.|undefined|null/.test(text)) wrong.push(text);
        for (const d of documents)
          if (!text.includes(d.name)) wrong.push(`${d.name} not in: ${text}`);
      }
      const short = refundShort([c], words(lang).t);
      if (c.toCheck !== !!short) wrong.push(`short: ${String(short)}`);
      if (short && /[{}]|refundCheck\./.test(short)) wrong.push(short);
    }
    t.deepEqual(wrong, [], `${lang}: ${cases.length} cases`);
  }
  t.end();
});

test('a refunded note’s status: a debit note’s in its own words', (t) => {
  const status = (lang: Lang, s: string, schema?: string) =>
    translate(lang, documentStatusKey(s, schema) ?? '');
  t.deepEqual(
    LANGS.map((l) => [
      status(l, 'Refunded', 'SalesInvoice'),
      status(l, 'Refunded', 'PurchaseInvoice'),
      status(l, 'RefundDue', 'PurchaseInvoice'),
    ]),
    [
      [
        'Posted · refunded',
        'Posted · refund received',
        'Posted · refund to receive',
      ],
      [
        'Đã ghi sổ · đã hoàn tiền',
        'Đã ghi sổ · đã nhận lại tiền',
        'Đã ghi sổ · chờ nhận lại tiền',
      ],
      [
        'Zaksięgowany · zwrot wypłacony',
        'Zaksięgowany · zwrot otrzymany',
        'Zaksięgowany · oczekuje na zwrot',
      ],
    ]
  );
  t.equal(
    documentStatusKey('Paid', 'PurchaseInvoice'),
    'docStatus.Paid',
    'other states keep their words'
  );
  t.end();
});
