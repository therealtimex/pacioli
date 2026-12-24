/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 293, part 2: under a bill of the lists beside the returns, a person
 * says how it was paid or when it was due. The server is mocked: this holds
 * what the page asks, shows before saving, and sends. Synthetic bills.
 */
import path from 'path';
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { h, nextTick, provide, ref } from 'vue';
import { session } from '../src/lib/session';
import {
  ANSWER_PURCHASE,
  answeredWords,
  asks,
  undatedOf,
  wholeDays,
} from '../src/lib/purchaseAnswers';
import { translate } from '../src/lib/i18n';
import { rowWords } from '../src/lib/notByBank';
import type { NotByBank, NotByBankRow } from '../src/lib/view';
import { LANGUAGES } from '../src/locales';
import { allNodes, loadSfc, mountSfc, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

pinClock('2026-12-23T10:00:00+07:00');
type Any = any;
// No DOM in Node; focus is tried on the real page.
(globalThis as Any).document ??= { querySelector: () => null };
(globalThis as Any).CSS ??= { escape: (x: string) => x };
const NOTICE = path.resolve(__dirname, '../src/components/NotByBankNotice.vue');
const row = (more: Partial<NotByBankRow>): NotByBankRow => ({
  bill: 'PINV-1',
  party: 'Mẫu An Bình',
  taxId: null,
  invoiceNumber: null,
  day: '2026-12-01',
  dueDate: null,
  total: '5500000',
  amount: '5500000',
  vat: '500000',
  reason: 'noDueDate',
  on: '2026-12-01',
  paidBy: [],
  ...more,
});
const view = (more: Partial<NotByBank>): NotByBank => ({
  from: '2026-12-01',
  to: '2026-12-31',
  off: { rows: [], total: '0' },
  back: { rows: [], total: '0' },
  toCheck: [],
  note: '',
  ...more,
});
const UNCLEAR = row({
  bill: 'PINV-9',
  reason: 'otherAccount',
  account: '3388',
  on: '2026-12-05',
  paidBy: [{ schemaName: 'JournalEntry', name: 'JV-9' }],
});
const UNDATED = [
  row({}),
  row({ bill: 'PINV-2', day: '2026-12-10', total: '11000000' }),
  row({ bill: 'PINV-3', party: 'Mẫu Khác' }),
];

/** The page's part: it sends the answer, and says why when it can't. */
const Page = {
  props: ['views', 'send'],
  setup(p: Any) {
    provide(ANSWER_PURCHASE, p.send);
    return () =>
      h(loadSfc(NOTICE) as Any, {
        views: p.views.value,
        of: 'vat',
        opened: true,
      });
  },
};
function open(v: NotByBank, role: 'approver' | 'viewer' = 'approver') {
  const sent: Any[] = [];
  let fails = false;
  session.role = role;
  session.lang = 'en';
  const views = ref([v]);
  const page = mountSfc(Page as Any, {
    views,
    send: async (body: Any) => {
      sent.push(body);
      return fails ? 'busy' : null;
    },
  });
  const nodes = () => allNodes(page.root);
  const text = () => textOf(page.root).replace(/\s+/g, ' ');
  const press = async (n: TestNode | undefined) => {
    if (!n) throw new Error('nothing to press');
    (n.props.onClick as Any)({});
    await nextTick();
  };
  const ask = (bill: string) =>
    nodes().find((n) => String(n.props['data-ask'] ?? '').includes(bill));
  const pick = async (answer: string) => {
    const n = nodes().find((x) => x.props['data-answer'] === answer)!;
    (n.props['onUpdate:modelValue'] as Any)(answer);
    await nextTick();
  };
  const fill = async (id: string, value: unknown) => {
    const n = page.byTest(id)!;
    const set = n.props['onUpdate:modelValue'] as Any;
    if (set) set(value);
    else {
      (n as Any).value = value;
      (n.props.onInput as Any)({ target: { value } });
    }
    await nextTick();
  };
  const save = async () => {
    (page.byTest('purchase-answer')!.props.onSubmit as Any)({
      preventDefault() {},
      stopPropagation() {},
    });
    await settle(4);
  };
  return {
    views,
    page,
    nodes,
    text,
    press,
    ask,
    pick,
    fill,
    save,
    sent,
    fail: (on: boolean) => (fails = on),
  };
}

test('293: what a row asks', (t) => {
  const loose = row({ bill: 'PINV-4', reason: 'paymentNamesNoBill' });
  t.ok(
    /no due date; a payment/.test(
      rowWords(loose, (key, p) => translate('en', key, p))
    ),
    'a bill without a due date isn’t said to be due on its own day'
  );
  t.same(
    undatedOf(
      [
        ...UNDATED,
        loose,
        row({ bill: 'PINV-5', reason: 'pastDue', dueDate: '2026-12-20' }),
      ],
      UNDATED[0]
    ).map((b) => b.invoice),
    ['PINV-1', 'PINV-2', 'PINV-4'],
    'and the rule can be for it too'
  );
  const cash = { ...UNCLEAR, withCash: true as const };
  t.ok(
    asks(cash, 'vat') === null &&
      rowWords(cash, (key, p) => translate('en', key, p)).includes(
        'partly in cash'
      ),
    'an entry partly in cash isn’t asked about, and says so'
  );
  const due = row({ reason: 'pastDue' });
  t.same(
    [
      asks(UNCLEAR, 'vat'),
      asks(UNCLEAR, 'cost'),
      asks(due, 'vat'),
      asks(due, 'cost'),
      asks(row({ reason: 'paidInCash' }), 'vat'),
      asks(row({ reason: 'writtenOff' }), 'vat'),
      asks(row({ reason: 'olderRule' }), 'vat'),
    ],
    ['payment', 'payment', 'dueDate', null, null, null, null],
    'a due date only for the VAT; nothing the books say already'
  );
  t.same(
    undatedOf(UNDATED, UNDATED[1]).map((b) => b.invoice),
    ['PINV-2', 'PINV-1'],
    'this bill first, then that supplier’s others'
  );
  t.same(['30', ' 0 ', '', '1.5', '-1', '4000', 'x'].map(wholeDays), [
    30,
    0,
    null,
    null,
    null,
    null,
    null,
  ]);
  t.end();
});

test('293: how a bill was paid', async (t) => {
  const v = view({ toCheck: [UNCLEAR] });
  const viewer = open(v, 'viewer');
  t.notOk(viewer.ask('PINV-9'), 'a viewer reads only');
  viewer.page.unmount();

  const p = open(v);
  await p.press(p.ask('PINV-9'));
  t.ok(p.text().includes('How did JV-9 pay PINV-9?'), 'the question');
  await p.save();
  t.same(
    [p.sent.length, p.text().includes('Choose an answer.')],
    [0, true],
    'nothing chosen: nothing sent'
  );
  await p.pick('setOffGoods');
  t.ok(
    p.text().includes('both sides signed a reconciliation') &&
      p.text().includes('If one of these points is missing, don’t answer'),
    'what the law wants, before saving'
  );
  await p.save();
  t.same(p.sent, [], 'its day and its papers first');
  await p.fill('purchase-answer-date', '2026-12-24');
  await p.fill('purchase-answer-papers', 'Biên bản 7');
  await p.save();
  t.same(
    [p.sent.length, p.text().includes('can’t be after today')],
    [0, true],
    'a day to come isn’t one'
  );
  await p.pick('cash');
  await p.save();
  t.same(
    p.sent.pop(),
    {
      about: 'payment',
      answer: 'cash',
      bills: [{ invoice: 'PINV-9', day: '2026-12-01' }],
      payment: { schemaName: 'JournalEntry', name: 'JV-9' },
    },
    'cash needs neither'
  );
  t.notOk(p.page.byTest('purchase-answer'), 'the form is closed');
  t.ok(p.text().includes('Answer saved for PINV-9.'), 'and it says so');

  p.fail(true);
  await p.press(p.ask('PINV-9'));
  await p.pick('bank');
  await p.save();
  t.ok(p.text().includes('Nothing was saved. busy'), 'a failure is said');
  t.ok(p.page.byTest('purchase-answer'), 'and the form stays');
  p.page.unmount();
  t.end();
});

test('293: due so many days after the invoice, for several bills', async (t) => {
  const p = open(view({ toCheck: UNDATED }));
  await p.press(p.ask('PINV-1'));
  await p.pick('after');
  await p.fill('purchase-answer-days', '30');
  const text = p.text();
  t.ok(text.includes('Bills of Mẫu An Bình this is for: 2'), 'how many');
  t.ok(
    /PINV-1 of 2026-12-01, 5,500,000.*: due on 2026-12-31/.test(text) &&
      /PINV-2 of 2026-12-10, 11,000,000.*: due on 2027-01-09/.test(text),
    'every bill with its date, its amount and the date it gets'
  );
  await p.save();
  t.same(
    [p.sent.length, p.text().includes('Only a day in a written contract')],
    [0, true],
    'only what a contract says, and why'
  );
  const writing = p.page.byTest('purchase-answer-writing')!;
  (writing.props['onUpdate:modelValue'] as Any)(true);
  await p.save();
  t.ok(p.text().includes('Say which contract or papers'), 'which contract');
  await p.fill('purchase-answer-papers', ' HĐ 12/2026 ');
  await p.save();
  const body = p.sent.pop();
  t.same(
    body,
    {
      about: 'dueDate',
      answer: 'agreed',
      bills: [
        { invoice: 'PINV-1', day: '2026-12-01', dueDate: '2026-12-31' },
        { invoice: 'PINV-2', day: '2026-12-10', dueDate: '2027-01-09' },
      ],
      daysAfter: 30,
      inWriting: true,
      papers: 'HĐ 12/2026',
    },
    'what was shown is what is sent'
  );
  await p.press(p.ask('PINV-1'));
  await p.pick('after');
  await p.fill('purchase-answer-days', '30');
  const box = p.nodes().find((n) => n.props['data-bill'] === 'PINV-2')!;
  (box.props.onChange as Any)({});
  await nextTick();
  t.ok(p.text().includes('this is for: 1'), 'one can be left out');
  (
    p.page.byTest('purchase-answer-writing')!.props[
      'onUpdate:modelValue'
    ] as Any
  )(true);
  await p.fill('purchase-answer-papers', 'HĐ 12/2026');
  await p.save();
  t.same(
    p.sent.pop().bills.map((b: Any) => b.invoice),
    ['PINV-1'],
    'and isn’t sent'
  );
  p.page.unmount();
  t.end();
});

test('293: more bills than one answer takes', async (t) => {
  const many = Array.from({ length: 102 }, (_, n) =>
    row({ bill: `PINV-${2000 + n}` })
  );
  const p = open(view({ toCheck: many }));
  await p.press(p.ask('PINV-2000'));
  await p.pick('after');
  t.ok(
    p.text().includes('At most 100 bills at a time') &&
      p.text().includes('this is for: 100'),
    'the first hundred, and it says so'
  );
  await p.fill('purchase-answer-days', '30');
  const box = p.nodes().find((n) => n.props['data-bill'] === 'PINV-2101')!;
  (box.props.onChange as Any)({});
  await nextTick();
  await p.save();
  t.same(
    [p.sent.length, p.text().includes('Choose at most 100 bills.')],
    [0, true],
    'one more isn’t sent'
  );
  p.page.unmount();
  const few = open(view({ toCheck: UNDATED }));
  await few.press(few.ask('PINV-1'));
  await few.pick('after');
  t.notOk(few.page.byTest('purchase-answer-most'), 'said only then');
  few.page.unmount();
});

test('293: a bill that has a due date', async (t) => {
  const dated = row({ reason: 'pastDue', dueDate: '2026-12-05' });
  const p = open(view({ toCheck: [dated] }));
  await p.press(p.ask('PINV-1'));
  t.same(
    p.nodes().flatMap((n) => (n.props['data-answer'] as string) ?? []),
    ['date', 'after'],
    '“none was agreed” isn’t offered'
  );
  await p.pick('date');
  await p.fill('purchase-answer-date', '2026-11-30');
  await p.save();
  t.same(
    [p.sent, p.text().includes('The due date can’t be before the invoice')],
    [[], true],
    'due before the bill: not sent, and why'
  );
  p.page.unmount();
});

test('293: the bills that go by an answer', async (t) => {
  const said = {
    bill: 'PINV-9',
    party: 'Mẫu An Bình',
    invoiceNumber: null,
    day: '2026-12-01',
    total: '5500000',
    about: 'payment' as const,
    answer: 'setOffGoods' as const,
    countsFrom: '2026-12-08',
    papers: 'Biên bản 7',
    payment: { schemaName: 'JournalEntry', name: 'JV-9' },
    amount: '5500000',
    by: 'Lan Mẫu',
    kind: 'human' as const,
    at: null,
  };
  const p = open(view({ answered: [said] }));
  const text = p.text();
  t.ok(
    text.includes('Bills that go by an answer: 1') &&
      text.includes('set off against goods or services on 2026-12-08, JV-9.') &&
      text.includes('Answered by Lan Mẫu.') &&
      text.includes('Papers: Biên bản 7'),
    'shown also when nothing else is left to name'
  );
  t.ok(!/\S(Papers:|Take back)/.test(text), 'each word apart');
  p.page.click('purchase-answer-undo');
  await settle(4);
  t.same(
    p.sent,
    [
      {
        about: 'payment',
        answer: 'undone',
        bills: [{ invoice: 'PINV-9', day: '2026-12-01' }],
        payment: { schemaName: 'JournalEntry', name: 'JV-9' },
      },
    ],
    'taken back, for that payment'
  );
  t.ok(p.text().includes('The answer for PINV-9 was taken back.'), 'said');
  const asked: string[] = [];
  const real = document.querySelector;
  document.querySelector = ((at: string) => {
    asked.push(at);
    return null;
  }) as Any;
  p.views.value = [view({ toCheck: [UNCLEAR] })];
  await settle(4);
  document.querySelector = real;
  t.equal(
    asked[0],
    '[data-ask-bill="PINV-9"]',
    'read again: on to the bill’s own link'
  );
  t.ok(p.ask('PINV-9'), 'which is there again');
  p.page.unmount();
  const due = {
    ...said,
    bill: 'PINV-1',
    about: 'dueDate' as const,
    payment: undefined,
  };
  const noneAgreed = open(
    view({ toCheck: UNDATED, answered: [{ ...due, answer: 'noneAgreed' }] })
  );
  t.notOk(noneAgreed.ask('PINV-1'), 'an answered bill isn’t asked again');
  await noneAgreed.press(noneAgreed.ask('PINV-2'));
  await noneAgreed.pick('after');
  t.ok(
    noneAgreed.text().includes('this is for: 1'),
    'nor taken into the rule of another'
  );
  noneAgreed.page.unmount();
  const rest = {
    ...said,
    bill: 'PINV-8',
    about: 'restInCash' as const,
    countsFrom: undefined,
    papers: undefined,
    paidOn: '2026-12-03',
    settled: ['PINV-9'],
    payment: { schemaName: 'Payment', name: 'PAY-8' },
    amount: '3300000',
  };
  const both = open(view({ answered: [said, rest] }));
  t.ok(
    /PINV-8 .*3,300,000.* paid in cash on 2026-12-03 with PAY-8 isn’t in these lists.*for PINV-9, less than 5 million/.test(
      both.text()
    ),
    'cash that an answer allows: how much, and why'
  );
  t.equal(
    both.nodes().filter((n) => n.props['data-test'] === 'purchase-answer-undo')
      .length,
    1,
    'taken back at the answer itself only'
  );
  both.page.unmount();
  const folded = mountSfc(
    {
      setup: () => () =>
        h(loadSfc(NOTICE) as Any, {
          views: [view({ answered: [rest] })],
          of: 'vat',
        }),
    } as Any,
    {}
  );
  t.ok(
    textOf(folded.root).includes('Bills that go by an answer: 1') &&
      !textOf(folded.root).includes('PAY-8'),
    'folded: how many'
  );
  folded.unmount();
  const years = view({ answered: [said] });
  const twice = open(years);
  twice.views.value = [years, view({ answered: [said] })];
  await settle(4);
  t.ok(twice.text().includes('go by an answer: 1'), 'in two years: once');
  twice.fail(true);
  twice.page.click('purchase-answer-undo');
  await settle(4);
  t.ok(
    twice.text().includes('Nothing was saved. busy') &&
      !twice.text().includes('was taken back'),
    'not taken back: said, with why'
  );
  twice.page.unmount();
  const viewer = open(view({ answered: [said] }), 'viewer');
  t.notOk(viewer.page.byTest('purchase-answer-undo'), 'a viewer reads only');
  viewer.page.unmount();
  for (const { code } of LANGUAGES) {
    const words = answeredWords(rest, (key, params) =>
      translate(code, key, params)
    );
    t.ok(
      ['PINV-8', 'PINV-9', 'PAY-8', '2026'].every((x) => words.includes(x)) &&
        !/purchaseAnswer\.|[{}]/.test(words),
      `${code}: ${words}`
    );
  }
  for (const { code } of LANGUAGES)
    for (const answer of [
      'agreed',
      'noneAgreed',
      'bank',
      'cash',
      'setOffGoods',
      'setOffDebt',
      'thirdParty',
      'employee',
    ] as const) {
      const words = answeredWords(
        { ...said, answer, dueDate: '2026-12-31', kind: 'delegate' },
        (key, params) => translate(code, key, params)
      );
      t.ok(
        words.includes('PINV-9') &&
          words.includes('Delegate') &&
          !/purchaseAnswer\.|[{}]/.test(words),
        `${code} ${answer}: ${words}`
      );
    }
  t.end();
});
