/**
 * Issue 310: Settings → People your agent may ask, the owner's menu and what
 * a person's own device shows, with the server mocked. All people are made up.
 */
import path from 'path';
import test from 'tape';
import { exampleMessage, FIELDS_OF } from '../../agent-tools/asking/message';
import type {
  AskingView,
  AskPerson,
  EnteredPerson,
} from '../../agent-tools/asking/viewTypes';
import {
  ANSWERS,
  BESIDE,
  ENTERED,
  ENTERED_COMPANY,
  MATCHED,
  NEW_ADDRESS,
  MESSAGES,
  PUT_ASIDE,
} from '../gallery/sample/asking';
import { ApiError } from '../src/lib/api';
import { askingRefusal, limitsWords, weekdaysWords } from '../src/lib/asking';
import { OWNER_PAGES, redirectFor } from '../src/lib/credentials';
import type { Lang } from '../src/lib/money';
import { passkeyWords, WAITS_FOR_PASSKEY } from '../src/lib/passkeyWords';
import { pack } from '../src/locales';
import { mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const src = path.resolve(__dirname, '../src');
const g = globalThis as Any;
const added: string[] = [];
const own: Record<string, unknown> = {};
const define = (name: string, value: unknown) => {
  own[name] = value;
  if (name in g) return;
  Object.defineProperty(g, name, { configurable: true, value });
  added.push(name);
};
const kept: Record<string, string> = {};
const storage = {
  getItem: (k: string) => kept[k] ?? null,
  setItem: (k: string, v: string) => void (kept[k] = v),
  removeItem: (k: string) => void delete kept[k],
};
define('navigator', { language: 'en' });
define('window', {
  addEventListener() {},
  removeEventListener() {},
  matchMedia: () => ({ matches: false }),
  sessionStorage: storage,
  localStorage: storage,
});
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ses =
  require('../src/lib/session') as typeof import('../src/lib/session');
const before = { ...ses.session, decider: { ...ses.session.decider } };

const PHONE = '0900 111 4567';
const lan: AskPerson = {
  ...{ id: 'ASK-1', person: 'Lan (sample)', party: 'Sample Supplies' },
  ...{ accounts: [], channel: 'zalo', address: PHONE, addressEnd: '4567' },
  ...{ language: 'vi', state: 'approved', replaces: null },
  ...{ approvedAt: '2026-12-01T00:00:00.000Z', approvedBy: 'Sample Owner' },
};
const LIMITS = {
  ...{ perDay: 5, perPerson: 1, from: '09:00', to: '17:00' },
  ...{ weekdays: [1, 2, 3, 4, 5], daysOff: [] as string[] },
};
const view = (more: Partial<AskingView> = {}): AskingView => ({
  ...{ stopped: 'switchedOff', limits: LIMITS, timeZone: 'Asia/Ho_Chi_Minh' },
  ...{
    people: [],
    messages: [],
    answers: [],
    bankAccounts: ['1121 - Bank', '1122 - Other bank'],
  },
  ...more,
});
const entered: EnteredPerson = {
  entered: { ...lan, id: 'ASK-9', state: 'entered', approvedAt: null },
  ...{ mark: 'mark-9', example: 'Hello, an example.' },
  fields: ['personName', 'amount'],
  ready: ['Khoản này là gì?'],
};
const WAITS = new ApiError(202, WAITS_FOR_PASSKEY, 'x', {
  ...{ change: 'CHG-000009', confirmOn: 'https://approve.example.test' },
});

type Answer = unknown | (() => unknown);
async function open(
  file: string,
  answers: Record<string, Answer>,
  {
    lang = 'en' as Lang,
    props = {},
    credential = 'owner',
    device = false,
    route = '/',
  } = {}
) {
  ses.signIn('synthetic-key', 'Sample Owner', 'approver', null, credential);
  Object.assign(ses.session, {
    ...{ lang, companyView: null, device },
    ...{ zoneLoading: false, companyLoading: false },
  });
  const calls: Any[][] = [];
  const api = Object.fromEntries(
    Object.entries(answers).map(([name, value]) => [
      name,
      (_token: string, ...args: Any[]) => {
        calls.push([name, ...args]);
        const out = typeof value === 'function' ? value(...args) : value;
        return out instanceof Error
          ? Promise.reject(out)
          : Promise.resolve(out);
      },
    ])
  );
  const page = await mountPage(path.join(src, file), {
    ...{ props, route },
    mocks: {
      'lib/build': { checkBuild: async () => undefined },
      'lib/useApi': {
        token: () => 'synthetic-key',
        handleError: (e: Any) => {
          const w = passkeyWords(e);
          const k = askingRefusal(e);
          return w ? ses.t(w.key, w.params) : k ? ses.t(k) : String(e.message);
        },
        api,
      },
    },
  } as Any);
  await settle();
  const fire = async (
    n: TestNode | null | undefined,
    on: string,
    arg: Any = { preventDefault() {} }
  ) => {
    for (const f of [n?.props[on]].flat() as Any[])
      if (typeof f === 'function') await f(arg);
    await settle();
  };
  return {
    page,
    calls,
    of: (name: string) => calls.filter((c) => c[0] === name),
    click: (id: string, n = 0) => fire(page.byTest(id)[n], 'onClick'),
    submit: (id: string) => fire(page.one(id), 'onSubmit'),
    type: (id: string, value: string) =>
      fire(page.one(id), 'onInput', { target: { value } }),
    pick: (id: string, value: string) =>
      fire(page.one(id), 'onChange', { target: { value } }),
    whole: () => textOf(page.root).replace(/\s+/g, ' '),
  };
}
const PAGE = 'pages/Asking.vue';

// Another spec's, there while this file loaded, goes when that one ends.
test('310 page: what stands in for the browser', (t) => {
  for (const [name, value] of Object.entries(own)) define(name, value);
  t.ok(g.window && g.navigator, 'a window and a navigator');
  t.end();
});

test('310 page: the owner’s only', (t) => {
  t.ok(OWNER_PAGES.has('asking'));
  t.equal(redirectFor('approver', true, 'asking'), 'home');
  t.equal(redirectFor('viewer', false, 'asking'), 'list');
  t.equal(redirectFor('approver', false, 'asking'), null);
  t.end();
});

test('310 page: never used, then the first person, then turned on', async (t) => {
  let now = view();
  const s = await open(PAGE, {
    asking: () => now,
    enterPerson: entered,
    approvePerson: () => {
      now = view({ people: [lan] });
      return { id: 'ASK-9' };
    },
    setAskLimits: () => {
      now = view({ stopped: null, people: [lan] });
      return { changed: true };
    },
  });
  t.match(s.whole(), /Questions are off/);
  t.notOk(s.page.one('asking-start'), 'nobody yet: nothing to turn on');
  t.match(
    s.whole(),
    /5 a day in all and 1 a day to one person, Mon–Fri, 09:00 to 17:00/
  );

  await s.click('asking-add');
  await s.submit('ask-form');
  t.equal(s.of('enterPerson').length, 0, 'nothing typed, nothing sent');
  t.match(s.whole(), /Enter the customer or supplier/);
  await s.type('ask-party', 'Sample Supplies');
  await s.type('ask-name', 'Lan (sample)');
  await s.type('ask-address-field', PHONE);
  await s.submit('ask-form');
  const [[, body]] = s.of('enterPerson');
  t.deepEqual(
    [body.party, body.person, body.address, body.accounts, body.replaces],
    ['Sample Supplies', 'Lan (sample)', PHONE, undefined, undefined]
  );
  t.ok(body.reason, 'with a reason');
  t.equal(textOf(s.page.one('ask-address')!), PHONE, 'the exact address');
  t.match(s.whole(), /stands for many customers/);
  t.match(s.whole(), /Hello, an example\./);
  t.match(
    s.whole(),
    /A message can name only: this person’s name, its amount\./
  );
  t.match(
    textOf(s.page.one('ask-ready')!),
    /Khoản này là gì\?/,
    'all that somebody outside can be asked'
  );
  t.notOk(s.page.one('ask-own-words'));
  const order = ['Khoản này là gì?', 'can name only', 'Hello, an example.'];
  const places = order.map((words) => s.whole().indexOf(words));
  t.deepEqual(
    places,
    [...places].sort((a, b) => a - b),
    'all that is allowed, before the example'
  );
  t.match(s.whole(), /Pacioli never sends anything/, 'where it is decided');
  t.match(s.whole(), /Approving doesn’t turn on questions/);
  t.equal(s.of('approvePerson').length, 0, 'only shown so far');

  await s.click('asking-approve-send');
  t.deepEqual(
    s.of('approvePerson').map(([, b]) => [b.contact, b.mark]),
    [['ASK-9', 'mark-9']]
  );
  t.match(textOf(s.page.one('asking-notice')!), /Questions are still off/);
  t.equal(s.of('setAskLimits').length, 0, 'approving turned nothing on');
  t.notOk(s.whole().includes(PHONE), 'the list has only the end of it');
  t.match(s.whole(), /·· 4567/);

  await s.click('asking-start');
  t.deepEqual(
    s.of('setAskLimits').map(([, b, on]) => [b.limits, on]),
    [[LIMITS, true]],
    'under the limits in view'
  );
  t.match(s.whole(), /Questions are on/);
  t.match(textOf(s.page.one('asking-old-agents')!), /BOOKS\.md/);
  t.ok(s.page.one('asking-stop'));
});

test('310 page: back keeps what was typed, a refusal too', async (t) => {
  let n = 0;
  const s = await open(PAGE, {
    asking: view(),
    enterPerson: () =>
      ++n === 1
        ? entered
        : n === 2
        ? new ApiError(400, 'VALIDATION_ERROR', 'x', { field: 'address' })
        : new ApiError(409, 'STANDS_FOR_MANY', 'x', { field: 'party' }),
    removePerson: { id: 'ASK-9' },
  });
  await s.click('asking-add');
  await s.type('ask-party', 'Sample Supplies');
  await s.type('ask-name', 'Lan (sample)');
  await s.type('ask-address-field', PHONE);
  await s.submit('ask-form');
  await s.click('asking-approve-back');
  t.equal(s.of('removePerson')[0][1].contact, 'ASK-9', 'what was entered goes');
  t.notOk(s.page.one('asking-approve'));
  await s.submit('ask-form');
  t.equal(s.of('enterPerson')[1][1].address, PHONE, 'still filled in');
  t.match(s.whole(), /Enter one person’s telephone number/, 'at its field');
  await s.submit('ask-form');
  t.match(textOf(s.page.one('ask-form-error')!), /till’s customer/);
  t.equal(s.of('approvePerson').length, 0);
});

test('310 page: somebody of this company, by bank account', async (t) => {
  const s = await open(PAGE, {
    asking: view({
      people: [
        {
          ...{ ...lan, id: 'ASK-2', party: null, state: 'earlierKey' },
          accounts: [{ account: '1121 - Bank', end: '1234' }],
        },
      ],
    }),
    enterPerson: entered,
  });
  t.match(s.whole(), /This company: 1121 - Bank \(·· 1234\)/);
  t.match(s.whole(), /earlier owner’s key, so not asked/);
  t.equal(textOf(s.page.one('asking-change')!), 'Approve again');
  await s.click('asking-change');
  await s.submit('ask-form');
  const [[, body]] = s.of('enterPerson');
  t.deepEqual(
    [body.accounts, body.party, body.replaces],
    [[{ account: '1121 - Bank', end: '1234' }], undefined, 'ASK-2'],
    'in the place of the one before'
  );
});

test('310 page: it waits for the passkey', async (t) => {
  const s = await open(PAGE, {
    asking: view({ people: [{ ...lan, state: 'entered' }] }),
    enteredPerson: entered,
    approvePerson: WAITS,
  });
  t.notOk(s.page.one('asking-start'), 'entered isn’t approved');
  await s.click('asking-read');
  await s.click('asking-approve-send');
  t.equal(s.page.one('asking-error')!.props['data-tone'] ?? 'info', 'info');
  t.match(textOf(s.page.one('asking-error')!), /CHG-000009 waits/);
  t.notOk(s.page.one('asking-notice'), 'and isn’t said to be done');
});

test('310 page: an older file is looked through first; a copy asks nobody', async (t) => {
  const s = await open(PAGE, {
    asking: view({ stopped: 'restored', people: [lan] }),
    goOnAsking: { changed: true },
    removePerson: { id: 'ASK-1' },
  });
  for (const id of ['asking-add', 'asking-change', 'asking-start'])
    t.notOk(s.page.one(id), `${id}: not before that`);
  t.ok(s.page.one('asking-remove'), 'but somebody can go');
  t.ok(s.page.one('asking-limits-change'), 'and a limit can go down');
  const at = (words: string) => s.whole().indexOf(words);
  t.ok(
    at('may be older') < at(lan.person) &&
      at(lan.person) < at('at most 5') &&
      at('at most 5') < at('I have looked through the people and the limits'),
    'the warning first, the button after what it says was looked through'
  );
  await s.click('asking-go-on');
  t.deepEqual(s.of('goOnAsking')[0][1].people, ['ASK-1'], 'whom they saw');

  const clock = await open(PAGE, {
    asking: view({ stopped: 'clock', people: [lan] }),
  });
  t.match(clock.whole(), /computer’s clock/);
  t.ok(clock.page.one('asking-go-on'), 'the owner can go on there too');

  const copy = await open(PAGE, {
    asking: view({ stopped: 'copy', people: [lan] }),
  });
  t.match(copy.whole(), /copy of your books, so nobody is asked/);
  for (const id of ['asking-add', 'asking-start', 'asking-limits-change'])
    t.notOk(copy.page.one(id), `${id}: not in a copy`);
});

test('310 page: the limits', async (t) => {
  const s = await open(PAGE, {
    asking: view(),
    setAskLimits: { changed: true },
  });
  await s.click('asking-limits-change');
  await s.type('ask-per-person', '9');
  await s.submit('ask-limits-form');
  t.equal(s.of('setAskLimits').length, 0);
  t.match(s.whole(), /Enter a number from 1 to 5/);
  await s.type('ask-per-person', '2');
  await s.type('ask-to', '12:30');
  await s.submit('ask-limits-form');
  const [[, body, on]] = s.of('setAskLimits');
  t.deepEqual(body.limits, { ...LIMITS, perPerson: 2, to: '12:30' });
  t.notOk(on, 'saving them turns nothing on');
  const words = limitsWords(LIMITS, 'Asia/Omsk', ses.t, 'en');
  t.ok(words.includes('Asia/Omsk'));
  t.equal(weekdaysWords([1, 3, 7], 'en'), 'Mon, Wed, Sun');
});

test('310 menu: stop at once, never turn on', async (t) => {
  const props = { open: true };
  const s = await open(
    'components/StopQuestions.vue',
    {
      askingSwitch: { stopped: null, unsettled: 0 },
      stopAsking: { changed: true },
    },
    { props }
  );
  await s.click('stop-questions-do');
  t.equal(s.of('stopAsking').length, 1, 'one click');
  t.match(s.whole(), /Questions stopped/);
  t.notOk(s.page.one('stop-questions-do'), 'no way back on from here');
  const failed = await open(
    'components/StopQuestions.vue',
    {
      askingSwitch: { stopped: null },
      stopAsking: new ApiError(500, 'EXECUTION_ERROR', 'The disk is full.'),
    },
    { props }
  );
  await failed.click('stop-questions-do');
  t.match(failed.whole(), /The disk is full/);
  t.ok(failed.page.one('stop-questions-do'), 'and it can be tried again');
  for (const [why, answer, o] of [
    ['off', { stopped: 'switchedOff' }, {}],
    ['not known', new Error('x'), {}],
    ['a named approver', { stopped: null }, { credential: 'APC-1' }],
    ['their own device', { stopped: null }, { device: true }],
  ] as [string, unknown, object][]) {
    const no = await open(
      'components/StopQuestions.vue',
      { askingSwitch: answer },
      { props, ...o }
    );
    t.notOk(no.page.one('stop-questions'), `${why}: not there`);
  }
});

test('310 page: what became of a message is the owner’s to say', async (t) => {
  let now = view({ people: [lan], messages: MESSAGES });
  const s = await open(PAGE, {
    asking: () => now,
    settleAskMessage: () => {
      now = view({
        ...{ people: [lan] },
        messages: MESSAGES.map((m) => ({ ...m, outcome: 'failed' })),
      });
      return { number: 2 };
    },
  });
  t.match(s.whole(), /sending unconfirmed/, 'also while questions are off');
  t.equal(
    textOf(s.page.byTest('asking-message-text')[0]).trim(),
    MESSAGES[0].text,
    'word for word'
  );
  t.equal(s.page.byTest('asking-without-number').length, 1);
  t.match(s.whole(), /The message leaves out the number of PINV-1002/);
  t.equal(s.page.byTest('asking-was-sent').length, 1, 'only that one');
  await s.click('asking-not-sent');
  t.deepEqual(
    s.of('settleAskMessage').map(([, b]) => [b.number, b.outcome]),
    [[2, 'failed']]
  );
  t.match(textOf(s.page.one('asking-notice')!), /wasn’t sent/);
  t.notOk(s.page.one('asking-not-sent'), 'settled once');
  const menu = await open(
    'components/StopQuestions.vue',
    { askingSwitch: { stopped: 'switchedOff', unsettled: 1 } },
    { props: { open: true } }
  );
  t.match(menu.whole(), /may still go out/, 'the menu says it after a stop');
  t.notOk(menu.page.one('stop-questions-do'));
});

test('310 device: the whole address beside what is signed', async (t) => {
  const s = await open(
    'components/WaitingChange.vue',
    {
      startChange: {
        ...{ ceremony: 'c', options: {}, person: entered },
        statement: {
          does: [
            {
              action: 'approve_ask_person',
              detail: { person: lan.person, addressEnd: '4567' },
            },
          ],
          new: {},
        },
      },
    },
    {
      props: {
        change: {
          ...{ change: 'CHG-9', route: 'POST /api/asking/approve' },
          ...{ member: '', proposedBy: 'owner', reason: 'x' },
          proposedAt: '2026-12-12T09:14:00.000Z',
          expiresAt: '2026-12-13T09:14:00.000Z',
        },
        ...{ by: 'PK-1', mine: true },
      },
      device: true,
    }
  );
  t.match(s.whole(), /A person your agent may ask/);
  await s.click('change-look');
  t.equal(textOf(s.page.one('ask-address')!), PHONE);
  t.match(s.whole(), /Your agent may ask: Lan \(sample\)/);
});

test('310 page: what waits for the owner, and where an answer belongs', async (t) => {
  let now = view({ stopped: null, messages: MESSAGES, answers: ANSWERS });
  const s = await open(PAGE, {
    asking: () => now,
    answerAct: () => {
      now = view({ stopped: null, messages: MESSAGES, answers: PUT_ASIDE });
      return { number: 2, changed: true };
    },
    removeAnswer: { number: 2, changed: true },
    noReminder: { number: 1, changed: true },
  });
  const rows = () =>
    s.page
      .byTest('asking-answer')
      .map((n) => [n.props['data-number'], n.props['data-state']]);
  t.deepEqual(
    rows(),
    [
      [3, 'tied'],
      [2, 'unmatched'],
      [1, 'tied'],
    ],
    'after the posting and without a message first, the others last'
  );
  t.match(s.whole(), /Answers that wait for you/);
  t.match(s.whole(), /It didn’t come from the address you approved/);
  t.match(s.whole(), /0900 000 777/, 'whole, so that the owner can judge');
  t.equal(s.page.byTest('asking-answer-careful').length, 1);
  t.match(s.whole(), /From an address you haven’t approved/);
  t.match(s.whole(), /It came after the document was posted/);
  t.notOk(s.page.one('asking-answer-remove'), 'first it is put aside');
  t.equal(s.page.byTest('asking-answer-read').length, 1);
  t.equal(s.page.byTest('asking-no-reminder').length, 0, 'answered already');

  t.equal(s.page.one('asking-answer-to')!.props.value, '', 'none chosen');
  t.ok(s.page.one('asking-answer-tie')!.props.disabled);
  t.notOk(s.page.one('asking-answer-check-sender'));
  await s.pick('asking-answer-to', '1');
  t.match(
    textOf(s.page.one('asking-answer-check-sender')!),
    /ask Lan \(sample\) another way whether they wrote it/
  );
  await s.click('asking-answer-tie');
  await s.click('asking-answer-aside');
  t.deepEqual(
    s.of('answerAct').map(([, b]) => [b.number, b.act, b.message]),
    [[2, 'tie', 1]],
    'to the message the owner chose'
  );
  t.match(textOf(s.page.one('asking-notice')!), /Noted/);

  // Now one is put aside, one has no text any more, one is the owner's.
  t.match(s.whole(), /Its text and files were removed/);
  t.match(s.whole(), /Only you can read it/);
  t.notOk(s.page.one('asking-answer-aside'));
  t.equal(s.page.byTest('asking-answer-remove').length, 1, 'only where any is');
  await s.click('asking-answer-remove');
  t.equal(s.of('removeAnswer').length, 0, 'asked once more');
  t.match(s.whole(), /Backups made before still have them/);
  await s.click('asking-answer-remove-yes');
  t.deepEqual(
    s.of('removeAnswer').map(([, b]) => b.number),
    [2]
  );
  await s.click('asking-answer-only-me');
  t.equal(s.of('answerAct')[1][1].act, 'everyone', 'undone');
});

test('310 page: no second message, if the owner says so', async (t) => {
  const sent = MESSAGES.map((m) => ({ ...m, outcome: 'sent' as const }));
  const s = await open(PAGE, {
    asking: view({
      stopped: null,
      messages: [
        { ...sent[0], settledBy: 3 },
        sent[1],
        { ...sent[1], number: 5, noReminder: true },
      ],
      answers: [ANSWERS[0]],
    }),
    noReminder: { number: 1, changed: true },
  });
  t.match(s.whole(), /Answer 3 came to it, so it was sent/);
  t.match(s.whole(), /won’t ask a second time/);
  t.equal(s.page.byTest('asking-no-reminder').length, 1);
  await s.click('asking-no-reminder');
  t.deepEqual(
    s.of('noReminder').map(([, b]) => b.number),
    [1]
  );
});

test('310 approval: every answer stands open beside it', async (t) => {
  const [document] = BESIDE.documents;
  const many = Array.from({ length: 5 }, (_, i) => ({
    ...document.answers[0],
    ...{ number: i + 1, text: `<b>words ${i + 1}</b> http://mau.example` },
  }));
  const s = await open(
    'components/AnswersBeside.vue',
    { sourceFile: new ApiError(404, 'NOT_FOUND', 'gone') },
    {
      props: {
        beside: { ...BESIDE, documents: [{ ...document, answers: many }] },
      },
    }
  );
  t.match(s.whole(), /Not part of what you approve/);
  t.equal(s.page.byTest('answer-text').length, 5);
  for (const { text } of many)
    t.ok(s.whole().includes(text), 'as text, whatever stands in it');
  const all: TestNode[] = [];
  const walk = (n: TestNode) => {
    all.push(n);
    n.children?.forEach(walk);
  };
  walk(s.page.root);
  t.notOk(
    all.some((n) => ['a', 'img', 'details', 'b'].includes(String(n.tag))),
    'no link, no picture, nothing folded'
  );
  t.equal(
    s.page.byTest('answer-recorded').length,
    1,
    'who recorded it: once for a person'
  );
  t.equal(s.page.byTest('answer-careful').length, 5);
  t.match(s.whole(), /Question 1 of 2 in message 1/);
  t.match(s.whole(), /isn’t tied to a question yet: only the owner/);
  t.equal(s.of('sourceFile').length, 0, 'no file is asked for by itself');
  await s.click('answer-file');
  t.equal(s.of('sourceFile').length, 1, 'only by a click');

  const other = await open(
    'components/AnswersBeside.vue',
    {},
    { props: { beside: BESIDE, documents: 12 } }
  );
  t.match(other.whole(), /1 of these 12 documents have an answer, 1 wait/);
  t.match(
    textOf(other.page.one('answer-only-owner')!),
    /Mai \(sample\) answered on .*Only the owner can read it/
  );
  t.match(textOf(other.page.one('answer-open')!), /isn’t confirmed/);
});

test('310 approval: the decision says which answers its page showed', async (t) => {
  const props = {
    ...{ id: 'APR-0001', status: 'pending', blockers: [] },
    confirm: { kind: 'single', schemaName: 'PurchaseInvoice', name: 'PINV-1' },
  };
  const FILE = 'components/DecidePanel.vue';
  const go = async (s: Awaited<ReturnType<typeof open>>) => {
    await s.type('reason', 'Seen with the invoice');
    await s.click('approve');
    await s.click('confirm-send');
  };
  const s = await open(
    FILE,
    { decide: { replayed: false } },
    { props: { ...props, answersShown: [1, 4] } }
  );
  await go(s);
  t.deepEqual(s.of('decide')[0]?.[2].answersShown, [1, 4]);

  const plain = await open(FILE, { decide: { replayed: false } }, { props });
  await go(plain);
  t.ok(plain.of('decide')[0]);
  t.notOk('answersShown' in plain.of('decide')[0][2], 'nobody was asked');

  let came = 0;
  const late = await open(
    FILE,
    {
      decide: new ApiError(409, 'CONFLICT', 'x', {
        ...{ reason: 'ANSWERS_NOT_SHOWN', answers: [5] },
      }),
    },
    { props: { ...props, answersShown: [1], onAnswersCame: () => came++ } }
  );
  await go(late);
  t.equal(came, 1, 'the page reads them again');
});

test('310 words: every state, refusal and field, in three languages', (t) => {
  const keys = [
    ...[
      ...['entered', 'earlierKey', 'changed', 'partyChanged'],
      ...['standsForMany', 'accountChanged'],
    ].map((s) => `asking.state.${s}`),
    ...[
      ...['copy', 'restored', 'noteUnreadable', 'clock'],
      ...['earlierKey', 'changed'],
    ].map((s) => `asking.stopped.${s}`),
    'asking.refused.madeUpNumber',
    ...[
      ...['restored', 'noNumber', 'noSuchMessage', 'notThisPerson'],
      ...['personRemoved', 'notApproved', 'otherAddress', 'messageFailed'],
    ].map((s) => `asking.answers.why.${s}`),
  ];
  for (const lang of ['en', 'vi', 'pl'] as const) {
    const { messages } = pack(lang);
    for (const k of keys) t.ok((messages as Any)[k], `${lang} ${k}`);
    for (const reason of ['NOBODY', 'NOT_AS_SHOWN', 'ACCOUNT', 'PARTY'])
      t.ok(
        (messages as Any)[
          askingRefusal(new ApiError(409, 'CONFLICT', 'x', { reason }))!
        ],
        `${lang} ${reason}`
      );
  }
  t.equal(askingRefusal(new ApiError(409, 'CONFLICT', 'x', {})), null);
  t.end();
});

test('310 page: the gallery shows the message as it is', (t) => {
  for (const [{ entered, example }, of, ends] of [
    [ENTERED, 'party', []],
    [ENTERED_COMPANY, 'company', ['1234']],
  ] as [EnteredPerson, 'party' | 'company', string[]][])
    t.equal(
      example,
      exampleMessage(entered.language, {
        ...{ personName: entered.person, companyName: 'Sample Company' },
        ...{ of, ends, currency: 'VND', day: '2026-12-12' },
      }),
      of
    );
  t.deepEqual(ENTERED.fields, FIELDS_OF.party);
  t.deepEqual(ENTERED_COMPANY.fields, FIELDS_OF.company);
  t.end();
});

test('310 page: matched only after the posting: no word of when it came', async (t) => {
  const [first] = ANSWERS;
  const late = async (matchedLate: boolean) => {
    const answers = [{ ...first, day: '2026-12-16', matchedLate }];
    const own = await open('components/AskAnswers.vue', {}, {
      props: { answers, messages: MESSAGES, waiting: true, busy: null },
    } as Any);
    const [document] = BESIDE.documents;
    const [a] = document.answers;
    const shown = [{ ...a, afterPosting: true, matchedLate }];
    const beside = await open('components/AnswersBeside.vue', {}, {
      props: {
        beside: { ...BESIDE, documents: [{ ...document, answers: shown }] },
        decided: true,
      },
    } as Any);
    const out = [own.whole(), textOf(beside.page.one('answer-late')!)];
    own.page.unmount();
    beside.page.unmount();
    return out;
  };
  for (const text of await late(true)) {
    t.match(text, /only matched after it was posted/);
    t.notOk(/It came after|Answered on .*, after/.test(text));
  }
  const [own, beside] = await late(false);
  t.match(own, /It came after the document was posted\. If it shows/);
  t.match(beside, /Answered on .*, after it was posted/);
  t.end();
});

test('310 page: matched by the owner, from another address', async (t) => {
  let now = view({ stopped: null, messages: MESSAGES, answers: [MATCHED] });
  const s = await open(PAGE, {
    asking: () => now,
    answerAct: () => {
      const back = { ...MATCHED, state: 'unmatched' as const, why: 'untied' };
      now = view({
        ...{ stopped: null, messages: MESSAGES },
        answers: [{ ...back, to: null, fromOther: false }],
      });
      return { number: 2, changed: true };
    },
  });
  t.match(
    textOf(s.page.one('asking-answer-from-other')!),
    /You matched it to Lan \(sample\)’s message\. It came from another address/
  );
  t.match(s.whole(), /From an address you haven’t approved/);
  await s.click('asking-answer-untie');
  t.equal(s.of('answerAct').length, 0, 'asked once more');
  t.match(
    s.whole(),
    /your agent has to ask you before it posts\. What has posted already stays/
  );
  await s.click('asking-answer-untie-yes');
  t.deepEqual(
    s.of('answerAct').map(([, b]) => [b.number, b.act]),
    [[2, 'untie']]
  );
  t.match(s.whole(), /You took back which message it belongs to/);
  t.match(s.whole(), /·· 0777/);
  t.notOk(s.page.one('asking-answer-from-other'));

  // Pacioli compared this one itself; that one had been shown; one was named
  // a message that is noted as not sent, but came from the right address.
  const [, , own] = ANSWERS;
  const others = async (answers: Any[]) =>
    open('components/AskAnswers.vue', {}, {
      props: { answers, messages: MESSAGES, waiting: false, busy: null },
    } as Any);
  const tied = await others([own]);
  t.ok(tied.page.one('asking-answer-untie'), 'the agent may name a wrong one');
  t.notOk(tied.page.one('asking-answer-new-address'));
  tied.page.unmount();
  const later = await others([NEW_ADDRESS]);
  t.match(
    later.whole(),
    /You have approved this new address for Lan \(sample\)/
  );
  t.notOk(later.page.one('asking-answer-from-other'));
  later.page.unmount();
  const aside = { ...PUT_ASIDE[0], shown: true };
  const shown = await others([aside]);
  t.notOk(shown.page.one('asking-answer-remove'));
  t.match(shown.whole(), /An approval’s page showed it, so its text stays/);
  shown.page.unmount();
  const failed = { ...aside, why: 'messageFailed', fits: [1] };
  const right = await others([failed]);
  t.equal(right.page.one('asking-answer-to')!.props.value, '1');
  t.notOk(right.page.one('asking-answer-check-sender'));
  right.page.unmount();

  const [document] = BESIDE.documents;
  const [a] = document.answers;
  const beside = await open('components/AnswersBeside.vue', {}, {
    props: {
      beside: {
        ...BESIDE,
        documents: [{ ...document, answers: [{ ...a, fromOther: true }, a] }],
      },
    },
  } as Any);
  const [other, same] = beside.page.byTest('answer').map((n) => textOf(n));
  t.match(other, /The owner matched this answer to Lan \(sample\)’s message/);
  t.match(other, /From an address that isn’t approved for Lan \(sample\)/);
  t.notOk(/recorded this as/.test(other), 'not as Lan’s own');
  t.match(same, /recorded this as Lan \(sample\)’s answer/);
  t.notOk(same.includes('another address'));
  t.end();
});

test('310 month end: who hasn’t answered, or too late; it holds nothing up', async (t) => {
  const check = {
    ...{ fromDate: '2026-12-01', toDate: '2026-12-31', currency: 'VND' },
    ...{ ready: true, drafts: { count: 0, documents: [] }, yearEnd: null },
    openApprovals: { count: 0, approvals: [], batches: [] },
    unreconciledBankLines: { count: 0, lines: [] },
    trialBalance: { balanced: true, totals: {} },
    lock: { lockDate: '2026-11-30', lastChange: null, periodLocked: false },
  };
  const monthEnd = async (more: Any, credential = 'owner') => {
    const p = await open(
      'pages/MonthEnd.vue',
      {
        view: { periodClose: { ...check, ...more } },
        periodLock: {
          periodLock: { lockDate: '2026-11-30', lastChange: null, history: [] },
        },
      },
      { credential, route: '/month-end?from=2026-12-01&to=2026-12-31' }
    );
    await settle(8);
    const lines = p.page
      .byTest('check-asking')
      .map((n) => textOf(n).replace(/\s+/g, ' ').trim());
    p.page.unmount();
    return lines;
  };
  t.deepEqual(await monthEnd({}), [], 'nobody was asked');
  const both = {
    questionsWithoutAnswer: { count: 3, onPosted: 2, notSentYet: 1 },
    answeredAfterPosting: { count: 1, answers: [4] },
  };
  const [late, open_] = await monthEnd(both);
  t.match(late, /hasn’t read: 1\. The entry may be wrong\./);
  t.match(late, /People your agent may ask$/, 'the owner’s way to them');
  t.match(open_, /answer: 3, .* posted: 2\. .* sent yet: 1\./);
  const [named] = await monthEnd(both, 'APC-0009');
  t.match(named, /may be wrong\.$/, 'no link to a page that isn’t theirs');
  t.end();
});

test('teardown', (t) => {
  Object.assign(ses.session, before);
  Object.assign(ses.session.decider, before.decider);
  for (const name of added) delete g[name];
  t.end();
});
