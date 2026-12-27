/**
 * Issue 413: the owner's page of notes from Frappe Books with a wrong total,
 * its notice on Home and the one at a balance, with the server mocked.
 */
import path from 'path';
import test from 'tape';
import type { NoteOnList } from '../../agent-tools/viewTypes';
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
// eslint-disable-next-line @typescript-eslint/no-var-requires
const lib =
  require('../src/lib/noteTotals') as typeof import('../src/lib/noteTotals');
const before = { ...ses.session, decider: { ...ses.session.decider } };

const note = (n: number, more: Partial<NoteOnList> = {}): NoteOnList => ({
  schemaName: 'SalesInvoice',
  note: `SINV-${1000 + n}`,
  invoice: `SINV-${n}`,
  party: `Buyer ${n}`,
  date: '2025-12-01',
  currency: 'INR',
  state: 'toCorrect',
  paper: '100.00',
  right: '118.00',
  difference: '18.00',
  change: null,
  invoiceShort: null,
  account: 'Rounded Off',
  balanceOff: '218.00',
  raisesBalance: true,
  words: 'for the agent',
  left: null,
  clearedBefore: [],
  entry: null,
  ...more,
});
const mended = (n: number) =>
  note(n, { state: 'mended', change: 'more', balanceOff: null });
const tooMuch = (n: number, more: Partial<NoteOnList> = {}) =>
  note(n, { state: 'gaveTooMuch', raisesBalance: false, ...more });

async function open(
  file: string,
  list: NoteOnList[],
  {
    lang = 'en' as Lang,
    props = {},
    credential = 'owner',
    /** The server refuses the answer, and gives this list from then on. */
    refusedWith = undefined as NoteOnList[] | undefined,
  } = {}
) {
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
          noteTotals: () =>
            Promise.resolve({
              notes: refusedWith && sent.length ? refusedWith : list,
            }),
          answerNoteTotals: (_: string, body: Any) => {
            sent.push(body);
            if (refusedWith)
              return Promise.reject(
                new Error('VALIDATION_ERROR: program words')
              );
            return Promise.resolve({ notes: [] });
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
const PAGE = 'pages/NoteTotals.vue';

test('413 page: the first five stand open, and an answer needs a reason', async (t) => {
  const list = [1, 2, 3, 4, 5, 6, 7].map((n) => note(n));
  const s = await open(PAGE, [
    ...list,
    tooMuch(8, {
      clearedBefore: [
        { schemaName: 'JournalEntry', name: 'JV-12', date: '2025-12-05' },
      ],
    }),
  ]);
  t.equal(s.page.byTest('note-total').length, 5, 'five of eight');
  t.notOk(s.whole().includes('for the agent'), "not the agent's words");
  t.ok(s.whole().includes('Balance 218.00 too high'), 'by how much');
  await s.click('note-totals-all-open');
  t.equal(s.page.byTest('note-total').length, 8, 'then all of them');
  t.ok(s.whole().includes('JV-12'), 'an entry that may have been for it');
  t.equal(s.page.byTest('note-total-kept').length, 1, 'the customer keeps it');
  t.equal(s.page.byTest('note-total-corrected').length, 8, 'each: corrected');

  await s.click('note-total-kept');
  await s.click('note-totals-send');
  t.equal(s.sent.length, 0, 'nothing goes without a reason');
  await s.type('note-totals-reason', 'agreed by phone');
  await s.click('note-totals-send');
  t.deepEqual(
    s.sent,
    [
      {
        notes: [
          {
            schemaName: 'SalesInvoice',
            note: 'SINV-1008',
            state: 'gaveTooMuch',
          },
        ],
        answer: 'kept',
        approverId: 'Sample Owner',
        approverKind: 'human',
        reason: 'agreed by phone',
      },
    ],
    'the note as the owner saw it'
  );
  t.end();
});

test('413 page: all that were put right are seen at once, apart from the others', async (t) => {
  const s = await open(PAGE, [note(1), ...[2, 3, 4, 5, 6, 7].map(mended)]);
  t.ok(s.page.one('note-totals-open'), 'one group to settle');
  t.equal(s.page.byTest('note-total').length, 6, 'one and five');
  await s.click('note-totals-seen');
  t.ok(
    s.page.text('note-totals-dialog').includes('doesn’t record that anybody'),
    'and nothing more is said to be known'
  );
  await s.type('note-totals-reason', 'looked');
  await s.click('note-totals-send');
  t.deepEqual(
    [s.sent[0].answer, s.sent[0].notes.length],
    ['seen', 6],
    'all six, also the one not shown, and not the open one'
  );
  t.end();
});

test('413 page: an answer can be taken back', async (t) => {
  const answer = { answer: 'kept', by: 'Sample Owner', reason: 'ok', on: '' };
  const s = await open(PAGE, [tooMuch(1, { answer })]);
  t.notOk(s.page.byTest('note-total').length, 'not among the open ones');
  await s.click('note-total-back');
  await s.type('note-totals-reason', 'wrong one');
  await s.click('note-totals-send');
  t.equal(s.sent[0].answer, 'open', 'it goes back on the list');
  t.end();
});

test('413 page: a note settled in another window meanwhile', async (t) => {
  const answer = { answer: 'kept', by: 'x', reason: 'agreed', on: '' };
  const send = async (list: NoteOnList[], refusedWith: NoteOnList[]) => {
    const s = await open(PAGE, list, { refusedWith });
    await s.click('note-total-corrected');
    await s.type('note-totals-reason', 'done');
    await s.click('note-totals-send');
    return s;
  };
  for (const [what, now] of [
    ['answered', [tooMuch(1, { answer }), note(2)]],
    ['gone from the list', [note(2)]],
    ['of another state', [note(1), note(2)]],
    ['the last one, gone', []],
  ] as [string, NoteOnList[]][]) {
    const s = await send([tooMuch(1), note(2)], now);
    t.ok(
      s.page.text('note-totals-changed').includes('nothing was saved'),
      `${what}: said in the page's own words`
    );
    t.notOk(s.whole().includes('VALIDATION'), 'not in the program’s');
    t.equal(
      s.page.byTest('note-total').length,
      now.filter((n) => !n.answer).length,
      'with the list as it is now'
    );
  }
  const s = await send([tooMuch(1)], [tooMuch(1)]);
  t.notOk(s.page.byTest('note-totals-changed').length, 'nothing has changed');
  t.ok(s.page.text('note-totals-error').includes('VALIDATION'), 'the error');
  t.end();
});

test('413: Home says it only while a note waits', async (t) => {
  const HOME = 'components/NoteTotalsNotice.vue';
  const answer = { answer: 'seen', by: 'x', reason: 'x', on: '' };
  t.ok(
    (await open(HOME, [note(1), mended(2)])).whole().includes('wrong total: 1'),
    'one to settle, first'
  );
  t.ok(
    (await open(HOME, [mended(2)])).whole().includes('put right: 1'),
    'then those that were put right'
  );
  for (const list of [[], [{ ...mended(2), answer }]])
    t.equal((await open(HOME, list)).whole().trim(), '', 'else nothing');
  t.end();
});

test('413: a balance says it to everybody, and leads only the owner to it', async (t) => {
  const file = 'components/NotesInDoubtNotice.vue';
  const doubt = { notes: [note(1)], note: 'for the agent' };
  const owner = await open(file, [], { props: { doubt } });
  t.ok(owner.whole().includes('SINV-1001'), 'which note');
  t.ok(owner.whole().includes('Look at the notes'), 'the owner goes there');
  const other = await open(file, [], { props: { doubt }, credential: 'A-1' });
  t.ok(other.whole().includes('may be wrong'), 'another person reads it');
  t.notOk(other.whole().includes('Look at the notes'), 'without the way');
  t.equal((await open(file, [])).whole().trim(), '', 'nothing in doubt');
  t.end();
});

test('413: a balance from before the correction says only that', async (t) => {
  const file = 'components/NotesInDoubtNotice.vue';
  const later = { ...note(1), correctedOn: '2026-05-10' };
  const one = await open(file, [], {
    props: { doubt: { notes: [later], note: '' } },
  });
  t.ok(
    one.page.text('notes-corrected-later').includes('SINV-1001'),
    'names the note'
  );
  t.notOk(/under review|Look at the notes/.test(one.whole()), 'it is settled');
  const both = await open(file, [], {
    props: { doubt: { notes: [later, note(2)], note: '' }, list: true },
  });
  t.ok(both.whole().includes('told: SINV-1002 (Buyer 2).'), 'the open one');
  t.ok(
    both.page.text('notes-corrected-later').includes('SINV-1001 (Buyer 1)'),
    'and the corrected one, apart'
  );
  t.end();
});

test('413: the dialog says when an answer stops the warning', async (t) => {
  const list = [
    note(1, { state: 'discountsCancel', right: null, invoiceShort: '16.00' }),
    note(2, { state: 'unproven' }),
  ];
  const s = await open(PAGE, list);
  await s.click('note-total-seen');
  t.ok(
    s.page.text('note-totals-dialog').includes('stops warning'),
    'seen, for one that stands in a balance'
  );
  await s.click('note-totals-cancel');
  await s.click('note-total-right');
  t.ok(
    /18\.00.*stays on Rounded Off/.test(s.page.text('note-totals-dialog')),
    'where the difference stays'
  );
  t.end();
});

test('413: every note has its words in every language', async (t) => {
  await open(PAGE, []);
  const left = { given: '100.00', right: '118.00', left: '18.00', words: '' };
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    ses.session.lang = lang;
    for (const schemaName of ['SalesInvoice', 'PurchaseInvoice'] as const)
      for (const more of [
        { state: 'mended', change: 'more' },
        { state: 'mended', change: 'less' },
        { state: 'mended', change: 'same' },
        { state: 'toCorrect', left },
        { state: 'gaveTooMuch' },
        { state: 'unproven', account: null },
        { state: 'discountsCancel', invoiceShort: '16.00', right: null },
      ] as Partial<NoteOnList>[]) {
        const its = note(1, { schemaName, ...more });
        const words = [
          ...lib.noteWords(its, 'INR'),
          ...lib.NOTE_ANSWERS[its.state].map((answer) =>
            lib.meansWords(its, answer, 'INR')
          ),
        ];
        const text = words.join(' ');
        t.notOk(
          /noteTotals\.|[{}]|undefined/.test(text),
          `${lang} ${schemaName} ${more.state!} ${more.change ?? ''}`
        );
        t.ok(text.includes('SINV-1001'), 'names the note');
      }
  }
  t.end();
});

test('put back', async () => {
  Object.assign(ses.session, before);
  for (const name of added) delete g[name];
});
