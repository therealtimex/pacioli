/**
 * Issue 416: the owner's page of open amounts from Frappe Books, its notice on
 * Home and the one beside a balance, with the server mocked.
 */
import path from 'path';
import test from 'tape';
import type { OpenAmountOnList } from '../../agent-tools/viewTypes';
import type { Lang } from '../src/lib/money';
import { mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const src = path.resolve(__dirname, '../src');
const g = globalThis as Any;
const added: string[] = [];
const define = (name: string, value: unknown) => {
  if (name in g) return;
  Object.defineProperty(g, name, { configurable: true, value });
  added.push(name);
};
const storage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};
/**
 * While this file loads, another one of the shard can have its own window up,
 * which is gone before these tests: so each opening asks again (isolate.ts).
 */
function browser() {
  define('navigator', { language: 'en' });
  define('window', {
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false }),
    sessionStorage: storage,
    localStorage: storage,
  });
}
browser();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ses =
  require('../src/lib/session') as typeof import('../src/lib/session');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const lib =
  require('../src/lib/openAmounts') as typeof import('../src/lib/openAmounts');
const before = { ...ses.session, decider: { ...ses.session.decider } };

const invoice = (
  n: number,
  more: Partial<OpenAmountOnList> = {}
): OpenAmountOnList => ({
  schemaName: 'SalesInvoice',
  name: `SINV-${1000 + n}`,
  party: `Buyer ${n}`,
  date: '2025-12-01',
  currency: 'INR',
  state: 'paidTooMuch',
  shown: '0.00',
  open: '0.00',
  over: '17.50',
  owed: null,
  asks: { payment: `PAY-${n}`, recorded: '256.64', other: '239.14' },
  settledBy: [
    {
      schemaName: 'Payment',
      name: `PAY-${n}`,
      date: '2025-12-02',
      amount: '256.64',
    },
  ],
  waiting: [],
  onAccount: null,
  withoutParty: [],
  toDo: null,
  words: 'for the agent',
  ...more,
});
const tooLittle = (n: number, more: Partial<OpenAmountOnList> = {}) =>
  invoice(n, {
    state: 'paidTooLittle',
    open: '23.33',
    over: null,
    asks: { payment: `PAY-${n}`, recorded: '233.31', other: '256.64' },
    ...more,
  });
const putRight = (n: number) =>
  invoice(n, {
    state: 'putRight',
    shown: '195.37',
    open: '177.87',
    over: null,
    asks: null,
  });
const said = (answer: string) => ({
  answer,
  by: 'Sample Owner',
  reason: 'the bank says so',
  on: '2026-12-28T08:00:00.000Z',
});

async function open(
  file: string,
  list: OpenAmountOnList[],
  {
    lang = 'en' as Lang,
    props = {},
    credential = 'owner',
    refused = false,
  } = {}
) {
  browser();
  ses.signIn('synthetic-key', 'Sample Owner', 'approver', null, credential);
  Object.assign(ses.session, {
    ...{ lang, companyView: null, zoneLoading: false, companyLoading: false },
    company: { currency: 'INR' },
  });
  const sent: Any[] = [];
  const page = await mountPage(path.join(src, file), {
    props,
    mocks: {
      'lib/useApi': {
        token: () => 'synthetic-key',
        handleError: (e: Any) => String(e.message),
        api: {
          openAmounts: () =>
            Promise.resolve({ invoices: refused && sent.length ? [] : list }),
          answerOpenAmounts: (_: string, body: Any) => {
            sent.push(body);
            return refused
              ? Promise.reject(new Error('VALIDATION_ERROR'))
              : Promise.resolve({ invoices: [] });
          },
        },
      },
    },
  } as Any);
  await settle();
  const fire = async (n: TestNode | null | undefined, on: string, arg: Any) => {
    for (const f of [n?.props[on]].flat() as Any[])
      if (typeof f === 'function') await f(arg);
    await settle();
  };
  return {
    page,
    sent,
    click: (id: string, n = 0) =>
      fire(page.byTest(id)[n], 'onClick', { preventDefault() {} }),
    type: (id: string, value: string) =>
      fire(page.one(id), 'onInput', { target: { value } }),
    whole: () => textOf(page.root).replace(/\s+/g, ' '),
  };
}
const PAGE = 'pages/OpenAmounts.vue';
const classOf = (n?: TestNode | null) => JSON.stringify(n?.props.class ?? '');

test('416 page: the payment comes before the buttons, one at a time', async (t) => {
  const s = await open(
    PAGE,
    [1, 2, 3, 4, 5, 6, 7]
      .map((n) => invoice(n))
      .concat(putRight(8), putRight(9))
  );
  t.ok(s.page.text('open-amounts-counts').includes('7'), 'seven to settle');
  t.equal(s.page.byTest('open-amount-settled').length, 5, 'five stand open');
  const card = textOf(s.page.byTest('open-amount')[0]).replace(/\s+/g, ' ');
  t.ok(
    card.indexOf('PAY-1') < card.indexOf('256.64 INR came in') ||
      card.indexOf('PAY-1') < card.indexOf('Less came in'),
    'the payment, then the buttons'
  );
  t.notOk(
    s.page.byTest('open-amounts-all-open')[1],
    'no button for all of them'
  );
  const onPhone = () =>
    s.page
      .byTest('open-amount')
      .slice(0, 7)
      .map((n) => !classOf(n.parent).includes('hidden sm:block'));
  t.deepEqual(
    onPhone().slice(0, 5),
    [true, true, true, false, false],
    'three on a phone'
  );
  await s.click('open-amounts-all-open');
  t.equal(s.page.byTest('open-amount-settled').length, 7, 'now all');
  t.ok(onPhone().every(Boolean), 'on a phone too');

  await s.click('open-amount-lessCameIn');
  t.ok(
    s.page
      .text('open-amounts-dialog')
      .includes('give nothing back before that'),
    'what the answer means, before it is saved'
  );
  await s.click('open-amounts-send');
  t.equal(s.sent.length, 0, 'an answer needs a reason');
  await s.type('open-amounts-reason', 'the bank says 239.14');
  await s.click('open-amounts-send');
  t.deepEqual(s.sent[0].invoices, [
    { schemaName: 'SalesInvoice', name: 'SINV-1001', state: 'paidTooMuch' },
  ]);
  t.equal(s.sent[0].answer, 'lessCameIn');
});

test('416 page: four stand open, but on a phone there is a button', async (t) => {
  const button = async (count: number) => {
    const s = await open(
      PAGE,
      Array.from({ length: count }, (_, n) => invoice(n + 1))
    );
    const its = s.page.byTest('open-amounts-all-open')[0];
    return its ? classOf(its).includes('sm:hidden') : null;
  };
  t.equal(await button(3), null, 'three: none');
  t.equal(await button(4), true, 'four: on a phone only');
  t.equal(await button(5), true, 'five: on a phone only');
  t.equal(await button(6), false, 'six: everywhere');
});

test('416 page: those put right can be marked as seen together', async (t) => {
  const s = await open(PAGE, [putRight(1), putRight(2)]);
  t.notOk(s.page.one('open-amounts-open'), 'nothing to settle');
  await s.click('open-amounts-seen');
  await s.type('open-amounts-reason', 'looked');
  await s.click('open-amounts-send');
  t.equal(s.sent[0].invoices.length, 2);
  t.equal(s.sent[0].answer, 'seen');
});

test('416 page: an answer that leaves something to do stays, others go', async (t) => {
  const s = await open(PAGE, [
    tooLittle(1, { answer: said('cameIn'), toDo: 'for the agent' }),
    invoice(2, { answer: said('cameIn') }),
  ]);
  const card = textOf(s.page.byTest('open-amount')[0]).replace(/\s+/g, ' ');
  t.ok(card.includes('Still to do'), 'what is left to do');
  t.notOk(s.page.one('open-amount-letGo'), 'no second answer');
  t.ok(s.page.one('open-amount-back'), 'but it can be taken back');
  t.equal(s.page.byTest('open-amount-answered').length, 1, 'the other one');
  t.ok(
    s.page.text('open-amount-answered').includes('17.50'),
    'with what the customer is owed'
  );
  await s.click('open-amount-back');
  await s.type('open-amounts-reason', 'wrong one');
  await s.click('open-amounts-send');
  t.equal(s.sent[0].answer, 'open');
});

test('416 page: refused, as the list has changed', async (t) => {
  const s = await open(PAGE, [invoice(1)], { refused: true });
  await s.click('open-amount-cameIn');
  await s.type('open-amounts-reason', 'compared');
  await s.click('open-amounts-send');
  t.ok(s.page.text('open-amounts-changed').includes('nothing was saved'));
});

test('416: Home and the balance say it, to the right person', async (t) => {
  const HOME = 'components/OpenAmountsNotice.vue';
  const asking = await open(HOME, [invoice(1), putRight(2)]);
  t.ok(asking.whole().includes('to settle: 1'));
  const right = await open(HOME, [putRight(1), putRight(2)]);
  t.ok(right.whole().includes('put right: 2'));
  const none = await open(HOME, [invoice(1, { answer: said('cameIn') })]);
  t.equal(none.whole().trim(), '', 'nothing once answered');

  const doubt = {
    invoices: [
      { ...invoice(1), name: 'SINV-1', party: 'Buyer' },
      { ...invoice(2), name: 'SINV-2', party: 'Other' },
    ],
    note: 'for the agent',
  };
  const BESIDE = 'components/OpenAmountsInDoubtNotice.vue';
  const list = await open(BESIDE, [], { props: { doubt, list: true } });
  t.ok(list.whole().includes('SINV-1 (Buyer), SINV-2 (Other)'));
  t.ok(list.whole().includes('Look at the invoices'), 'the owner has the way');
  const other = await open(BESIDE, [], {
    props: { doubt },
    credential: 'named',
  });
  t.notOk(other.whole().includes('Look at the invoices'), 'others do not');
  const nothing = await open(BESIDE, [], { props: { doubt: null } });
  t.equal(nothing.whole().trim(), '');
});

test('416 page: paid in Pacioli, the rest on account: only the entry', async (t) => {
  const here = { postedHere: true, shown: '172.04' };
  const entry = { name: 'JV-1', date: '2025-12-03' };
  const onAccount = { amount: '23.33', entry };
  const s = await open(PAGE, [
    tooLittle(1, { ...here, onAccount }),
    tooLittle(2, here),
    tooLittle(3, { onAccount }),
  ]);
  const cards = s.page
    .byTest('open-amount')
    .map((n) => textOf(n).replace(/\s+/g, ' '));
  t.ok(/showed 172\.04 open.*After PAY-1, posted in Pacioli/.test(cards[0]));
  t.ok(/JV-1.*Is it for this invoice\?/.test(cards[0]), 'the entry');
  const [question, folded] = cards[0].split('It isn’t for this invoice');
  t.notOk(/Did|Compare|compare/.test(question), 'nothing to compare');
  t.ok(/Did only 233\.31.*came in too/.test(folded), 'only if it isn’t for it');
  t.deepEqual(
    s.page.byTest('open-amount-ask').map((n) => n.tag),
    ['details', 'div', 'div'],
    'folded there'
  );
  t.ok(/Did only 233\.31 come in with PAY-2, or 256\.64/.test(cards[1]));
  t.ok(cards[1].includes('Look at the payment first'), 'compare this one');
  t.ok(
    /counted as paid in Frappe Books.*Did 233\.31.*JV-1/.test(cards[2]),
    'a payment of Frappe Books: as before'
  );
  const bill = tooLittle(4, {
    ...{ ...here, onAccount },
    schemaName: 'PurchaseInvoice',
  });
  t.ok(
    /Is it for this bill\? .*pay no more\.$/.test(
      lib.openAmountWords(bill).join(' ')
    ),
    'of a bill nobody asks for money'
  );
});

test('416 page: a draft that settles it is named, without a question', async (t) => {
  const settling = [
    { schemaName: 'JournalEntry', name: 'JV-2', amount: '23.33' },
  ];
  const s = await open(PAGE, [
    tooLittle(1, { postedHere: true, settling }),
    tooLittle(2, { settling }),
    tooLittle(3, { settling, answer: said('cameIn'), toDo: 'for the agent' }),
  ]);
  for (const n of s.page.byTest('open-amount')) {
    const card = textOf(n).replace(/\s+/g, ' ');
    t.ok(
      /JV-2 waits with 23\.33.*Don’t enter that money again/.test(card),
      card
    );
    t.notOk(
      /Did |Compare|compare|missing|Still to do/.test(card),
      'no question'
    );
  }
  t.notOk(s.page.one('open-amount-ask'), 'and no buttons');
  t.notOk(s.page.one('open-amount-cameIn') || s.page.one('open-amount-back'));
});

test('416 page: a draft against the answer keeps the answer and its button', async (t) => {
  const draft = { schemaName: 'Payment', name: 'PAY-9', amount: '23.33' };
  const s = await open(PAGE, [
    tooLittle(1, {
      ...{ answer: said('letGo'), toDo: 'for the agent' },
      otherDrafts: [{ ...draft, why: 'answer' }],
    }),
    tooLittle(2, { otherDrafts: [{ ...draft, why: 'writeOff' }] }),
  ]);
  const [one, two] = s.page
    .byTest('open-amount')
    .map((n) => textOf(n).replace(/\s+/g, ' '));
  t.ok(/PAY-9 waits.*doesn’t fit your answer.*Still to do/.test(one), one);
  t.ok(s.page.one('open-amount-back'), 'it can be taken back');
  t.ok(/PAY-9 waits and lets.*Answer here first/.test(two), two);
  t.ok(s.page.one('open-amount-cameIn'), 'and can be answered');
});

test('416: every sentence is whole in three languages', (t) => {
  const entry = { name: 'JV-1', date: '2025-12-03' };
  const states: Partial<OpenAmountOnList>[] = [
    {},
    { asks: null },
    { ...putRight(1) },
    { ...tooLittle(1), onAccount: { amount: '23.33', entry } },
    { ...tooLittle(1), onAccount: { amount: '40.00', entry: null } },
    { ...tooLittle(1), withoutParty: [{ ...entry, account: 'Debtors' }] },
    { postedHere: true },
    { ...tooLittle(1), postedHere: true },
    {
      ...{ ...tooLittle(1), postedHere: true },
      onAccount: { amount: '23.33', entry },
    },
    { waiting: [{ schemaName: 'Payment', name: 'PAY-9', amount: '172.04' }] },
    { settling: [{ schemaName: 'Payment', name: 'PAY-9', amount: '23.33' }] },
    {
      ...tooLittle(1),
      otherDrafts: (['rejected', 'answer', 'writeOff', 'second'] as const).map(
        (why) => ({
          schemaName: 'Payment',
          name: 'PAY-9',
          amount: '23.33',
          why,
        })
      ),
    },
    {
      state: 'unclear',
      asks: null,
      owed: '5.83',
      settledBy: [{ schemaName: 'JournalEntry', amount: '172.04', ...entry }],
    },
    { state: 'unclear', atNextStart: true, asks: null, owed: '239.14' },
  ];
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    ses.session.lang = lang;
    for (const schemaName of ['SalesInvoice', 'PurchaseInvoice'] as const)
      for (const more of states) {
        const its = invoice(1, { ...more, schemaName });
        const twice = lib.meansWords(its, 'cameIn');
        if (its.onAccount?.entry || its.withoutParty.length)
          t.ok(twice.includes('JV-1'), `${lang}: in the books already`);
        const answers = [...lib.OPEN_AMOUNT_ANSWERS[its.state], 'open'];
        const words = [
          ...lib.openAmountWords(its),
          ...answers.map((a) => lib.meansWords(its, a)),
          ...answers.slice(0, -1).map((a) => lib.answerWords(its, a)),
        ];
        const bad = words.filter((w) =>
          /openAmounts\.|[{}]|undefined|null/.test(w)
        );
        if (bad.length) t.fail(`${lang} ${schemaName} ${its.state}: ${bad[0]}`);
      }
    t.pass(lang);
  }
  t.end();
});

test('416: a later payment, and an amount that the next start puts right', (t) => {
  ses.session.lang = 'en';
  const say = (its: OpenAmountOnList) => lib.openAmountWords(its).join(' ');
  const paid = (name: string, amount: string) => ({
    ...{ schemaName: 'Payment', date: '2025-12-02' },
    ...{ name, amount },
  });
  const part = say(
    tooLittle(1, { settledBy: [paid('PAY-1', '233.31'), paid('PAY-7', '10')] })
  );
  t.ok(part.includes('PAY-1') && !part.includes('PAY-7'), part);
  const soon = say(
    invoice(1, {
      ...{ state: 'unclear', atNextStart: true, asks: null, over: null },
      ...{ open: '256.64', owed: '239.14', settledBy: [] },
    })
  );
  t.ok(
    /256\.64.*239\.14.* is right.*next time it starts.*enter no payment/.test(
      soon
    ),
    soon
  );
  t.notOk(soon.includes('can’t tell why'), 'nothing unknown about it');
  t.end();
});

test('put back', async () => {
  Object.assign(ses.session, before);
  for (const name of added) delete g[name];
});
