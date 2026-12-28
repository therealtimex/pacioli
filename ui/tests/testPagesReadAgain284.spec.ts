/**
 * Issue 284: every page with figures is read again when the person comes back
 * to its tab or window (lib/pageLook.ts): 15 seconds after its last read at
 * the earliest, only the tab in front, never while they have something open on
 * it, and never an older answer over a newer one.
 * The API is mocked; synthetic figures only.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import {
  FOUNDATION_DISTRIBUTION,
  FOUNDATION_GRANTS,
  FOUNDATION_VALUES,
} from '../gallery/sample/foundation';
import { NUMBERS_GIVEN, NUMBERS_PREVIEW } from '../gallery/sample/vatNumbers';
import { VAT_RETURN_OCTOBER } from '../gallery/sample/vatReturn';
import { ApiError, createApi } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import { mountPage, settle, textOf } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const g = globalThis as Any;
const src = path.resolve(__dirname, '../src');
const page = (name: string) => path.join(src, 'pages', `${name}.vue`);

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function signedIn(country = 'Vietnam', organizationType = 'company') {
  if (!shared) {
    before = globalsNow();
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    g.window ??= {
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false }),
    };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  shared.signIn('synthetic-key', 'Sample Owner', 'approver', null, 'owner');
  Object.assign(shared.session, {
    lang: 'en',
    company: { id: 'sample', name: 'Sample Co (sample)', currency: 'VND' },
    companyView: {
      companyName: 'Sample Co (sample)',
      currency: 'VND',
      country,
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType,
    },
  });
}

/** What pageLook asks of an element. */
interface El {
  matches: (sel: string) => boolean;
  closest: (sel: string) => El | null;
  contains: (x: El | null) => boolean;
  parentElement: El | null;
  getAttribute: (name: string) => string | null;
  isConnected: boolean;
  value: string;
  expanded?: string;
  form?: El;
  /** In a question (a dialog). */
  asks?: boolean;
}
function element(kind: 'text' | 'select' | 'fold' | 'button', value = ''): El {
  const el: El = {
    matches: (sel) => kind === 'text' && sel.startsWith('textarea'),
    closest: (sel) =>
      kind === 'fold' && sel.includes('aria-expanded')
        ? el
        : sel === 'form'
        ? el.form ?? null
        : sel.includes('dialog') && el.asks
        ? el
        : sel === 'button' && kind === 'button' && el.form !== el
        ? el
        : null,
    // Of a form, or of what is around it (its parents).
    contains: (x) => {
      for (let at = x; at; at = at.parentElement) if (at === el) return true;
      return !!x && x.form === el;
    },
    parentElement: null,
    getAttribute: (name) =>
      name === 'aria-expanded' ? el.expanded ?? null : null,
    isConnected: true,
    value,
  };
  return el;
}

/** Mounts a page; `back` comes back to it some seconds after the last time. */
async function open(
  name: string,
  route: string,
  api: Any,
  see: (x: {
    p: Awaited<ReturnType<typeof mountPage>>;
    back: (seconds?: number, event?: string) => Promise<void>;
    fire: (type: string, target: El) => void;
    doc: Any;
    fields: El[];
    listening: () => number;
    /** How often the focus was sent to the title. */
    focused: () => number;
    /** The page is made anew, as App.vue does it. */
    anew: () => Promise<Awaited<ReturnType<typeof mountPage>>>;
  }) => Promise<void>
) {
  let focused = 0;
  // Counted at the title itself: an earlier spec's page keeps lib/oldFigures
  // loaded, bound to the real lib/focusHeading or to that spec's mock of it.
  // The real functions, also through the mock, reach the title either way.
  const title = {
    tagName: 'H1',
    focus: () => void focused++,
    hasAttribute: () => true,
    setAttribute: () => undefined,
  };
  const mocks = {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': {
      api,
      token: () => 'synthetic-key',
      handleError: (e: unknown) =>
        e instanceof ApiError ? e.message : String(e),
    },
  };
  // The stub of the document is there once a page was mounted.
  (await mountPage(page('Reports'), { route: '/reports', mocks })).unmount();
  const [document, window, realNow] = [g.document, g.window, Date.now];
  const on = new Map<string, Set<Any>>();
  const target = {
    addEventListener: (type: string, f: Any) =>
      on.set(type, (on.get(type) ?? new Set()).add(f)),
    removeEventListener: (type: string, f: Any) => on.get(type)?.delete(f),
  };
  const fields: El[] = [];
  const doc = Object.assign(Object.create(document), target, {
    visibilityState: 'visible',
    activeElement: null,
    querySelector: (sel: string) => (sel === 'main h1' ? title : null),
    querySelectorAll: (sel: string) => (sel.startsWith('input') ? fields : []),
  });
  g.document = doc;
  g.window = Object.assign(Object.create(window), target);
  let ahead = 0;
  Date.now = () => realNow.call(Date) + ahead;
  let p = await mountPage(page(name), { route, mocks });
  try {
    await settle(12);
    await see({
      p,
      doc,
      fields,
      back: async (seconds = 60, event = 'visibilitychange') => {
        ahead += seconds * 1000;
        [...(on.get(event) ?? [])].forEach((f) => f());
        await settle(12);
      },
      fire: (type, el) =>
        [...(on.get(type) ?? [])].forEach((f) => f({ target: el })),
      listening: () => on.get('visibilitychange')?.size ?? 0,
      focused: () => focused,
      anew: async () => {
        p.unmount();
        p = await mountPage(page(name), { route, mocks });
        await settle(12);
        return p;
      },
    });
  } finally {
    p.unmount();
    Date.now = realNow;
    g.document = document;
    g.window = window;
  }
}

/** A trial balance of one account, whose figure the test moves. */
function trialBalance() {
  const x = {
    figure: '100.00',
    reads: 0,
    hold: null as Promise<unknown> | null,
    fails: 0,
  };
  const api = {
    view: async (_: string, name: string) => {
      if (name !== 'trial-balance') return {};
      x.reads++;
      const amounts = {
        openingDebit: '0.00',
        openingCredit: '0.00',
        debit: x.figure,
        credit: '0.00',
        closingDebit: x.figure,
        closingCredit: '0.00',
      };
      const wait = x.hold;
      x.hold = null;
      await wait;
      if (x.fails) throw new ApiError(x.fails, 'SAMPLE', 'the answer is no');
      return {
        trialBalance: {
          balanced: true,
          accounts: [
            { account: 'Cash (sample)', rootType: 'Asset', ...amounts },
          ],
          totals: amounts,
        },
      };
    },
    booksChanged: async () => ({ booksCheck: null }),
  };
  return { x, api };
}

test('a page with loads is on one of the two lists, and only such a page', async (t) => {
  signedIn();
  const { READ_AGAIN, STAYS } = await import('../src/lib/pageLook');
  const router = fs.readFileSync(path.join(src, 'router.ts'), 'utf8');
  const till = ['till', 'till-close'];
  const loads = new Set<string>();
  for (const [, name, file, lazy] of router.matchAll(
    /name:\s*'([\w-]+)',\s*component:\s*(?:(\w+)|\(\) => tillPages\(\)\.then\(\(m\) => m\.(\w+)\))/g
  )) {
    const text = fs.readFileSync(page(file ?? lazy), 'utf8');
    if (/= useLoad|usePageLook\(/.test(text)) loads.add(name);
  }
  t.ok(loads.size > 70, `${loads.size} pages`);
  t.deepEqual(
    [...loads].filter((n) => READ_AGAIN.has(n) === STAYS.has(n)),
    [],
    'each is read again, or stays: say which in lib/pageLook.ts'
  );
  t.deepEqual(
    [...READ_AGAIN, ...STAYS].filter((n) => !loads.has(n) || till.includes(n)),
    [],
    'and no other name'
  );
  t.end();
});

test('a page left open shows what was posted meanwhile, on the return', async (t) => {
  signedIn();
  const { x, api } = trialBalance();
  let listening = () => 0;
  await open('TrialBalance', '/tb', api, async (o) => {
    listening = o.listening;
    const shown = () => textOf(o.p.root);
    t.match(shown(), /100/);
    x.figure = '170.00';
    t.equal(x.reads, 1);
    await o.back(10);
    t.equal(x.reads, 1, 'not 10 seconds after it was read');
    await o.back(6);
    t.equal(x.reads, 2, 'after 16 it is');
    t.match(shown(), /170/);
    t.doesNotMatch(shown(), /100/);
    await o.back(5, 'focus');
    t.equal(x.reads, 2, 'and not at once again');
    await o.back(20, 'focus');
    t.equal(x.reads, 3, 'its window, used again, counts too');
    o.doc.visibilityState = 'hidden';
    await o.back(600);
    t.equal(x.reads, 3, 'a tab that nobody looks at reads nothing');
    o.doc.visibilityState = 'visible';
    x.fails = 500;
    await o.back();
    t.equal(x.reads, 4);
    t.match(shown(), /170/, 'a failed read takes nothing away');
    t.notOk(o.p.one('state-retry'), 'and says nothing');
  });
  t.equal(listening(), 0, 'gone with the page');
  t.end();
});

test('a late answer never replaces a newer one', async (t) => {
  signedIn();
  const { x, api } = trialBalance();
  await open('TrialBalance', '/tb', api, async (o) => {
    let give!: (v: unknown) => void;
    x.figure = '111.00';
    x.hold = new Promise((done) => (give = done));
    await o.back();
    t.equal(x.reads, 2, 'one is on its way');
    await o.back();
    t.equal(x.reads, 2, 'no second one beside it');
    x.figure = '222.00';
    await o.p.push('/tb?from=2026-01-01&to=2026-06-30');
    await settle(12);
    t.match(textOf(o.p.root), /222/, 'the period chosen since');
    give(null);
    await settle(12);
    t.match(textOf(o.p.root), /222/);
    t.doesNotMatch(textOf(o.p.root), /111/, 'the late one is dropped');
  });
  t.end();
});

test('a page left behind, with a read that never ends, doesn’t stop the next one', async (t) => {
  signedIn();
  const old = trialBalance();
  await open('TrialBalance', '/tb', old.api, async (one) => {
    old.x.hold = new Promise(() => undefined);
    await one.back();
    t.equal(old.x.reads, 2, 'one that never ends');
    const { x, api } = trialBalance();
    await open('TrialBalance', '/tb', api, async (o) => {
      await o.back();
      t.equal(x.reads, 2, 'the next page reads');
      t.equal(old.x.reads, 2, 'and the one left behind doesn’t');
      t.equal(o.listening(), 1);
    });
  });
  t.end();
});

test('never while the person has something open on the page', async (t) => {
  signedIn();
  const { x, api } = trialBalance();
  await open('TrialBalance', '/tb', api, async (o) => {
    const reads = async () => {
      const n = x.reads;
      await o.back();
      return x.reads - n;
    };
    t.equal(await reads(), 1, 'nothing open: it reads');

    o.doc.querySelector = (sel: string) => (sel.includes('dialog') ? {} : null);
    t.equal(await reads(), 0, 'a question');
    o.doc.querySelector = () => null;

    const fold = element('fold');
    fold.expanded = 'false';
    o.fire('click', fold);
    fold.expanded = 'true';
    t.equal(await reads(), 0, 'lines they unfolded');
    fold.expanded = 'false';
    t.equal(await reads(), 1, 'folded again: it reads');

    const field = element('text');
    o.fire('click', element('button'));
    o.fields.push(field);
    t.equal(await reads(), 0, 'a form they opened, with nothing in it yet');
    o.fields.pop();
    field.isConnected = false;
    t.equal(await reads(), 1, 'and closed');

    const typed = element('text', 'half a na');
    o.fire('input', typed);
    t.equal(await reads(), 0, 'a field half filled in');
    typed.isConnected = false;
    t.equal(await reads(), 1);

    const at = element('text');
    o.doc.activeElement = at;
    t.equal(await reads(), 0, 'the field that they are in');
    o.doc.activeElement = null;
    t.equal(await reads(), 1);

    // Opened while the answer was on its way.
    x.figure = '333.00';
    let give!: (v: unknown) => void;
    x.hold = new Promise((done) => (give = done));
    await o.back();
    o.fire('input', element('text', '1'));
    give(null);
    await settle(12);
    t.doesNotMatch(textOf(o.p.root), /333/, 'then it isn’t shown either');
  });
  t.end();
});

test('what was chosen and asked for isn’t open any more; other typed words are', async (t) => {
  signedIn();
  const { x, api } = trialBalance();
  await open('TrialBalance', '/tb', api, async (o) => {
    const reads = async () => {
      const n = x.reads;
      await o.back();
      return x.reads - n;
    };
    const [year, from] = [
      element('select', 'last-year'),
      element('text', '2026-02-01'),
    ];
    o.fire('click', year);
    o.fire('input', year);
    o.fire('change', year);
    o.fire('input', from);
    o.doc.activeElement = from;
    t.equal(await reads(), 0, 'not asked yet');
    await o.p.push('/tb?from=2026-02-01&to=2026-06-30');
    t.equal(await reads(), 1, 'asked: the cursor may still be in the field');
    // What a browser says on Enter, or as the field is left.
    o.fire('change', from);
    t.equal(await reads(), 1, 'also once it says so again');
    o.fire('input', from);
    t.equal(await reads(), 0, 'typed in again');

    const note = element('text', 'words for something else');
    o.fire('input', note);
    o.doc.activeElement = null;
    await o.p.push('/tb?from=2026-02-01&to=2026-07-31');
    t.equal(await reads(), 0, 'words that nothing asked for yet');
    note.isConnected = false;
    t.equal(await reads(), 1);
  });
  t.end();
});

test('Home: its cards too, all together; one that fails stays as it is', async (t) => {
  signedIn('United States');
  const x = { owed: '250.00', waiting: 1, fails: '', lock: '2026-01-31' };
  let hold: Promise<unknown> | null = null;
  const asked: Any[] = [];
  const api = {
    view: async (_: string, name: string, q: Any) => {
      asked.push([name, q?.from]);
      if (x.fails === name) throw new ApiError(500, 'INTERNAL', 'no answer');
      if (name === 'company')
        return {
          company: {
            ...shared!.session.companyView,
            lockDate: x.lock,
            booksStart: '2026-01-02',
          },
        };
      if (name === 'overdue') await hold;
      if (name === 'overdue')
        return {
          overdue: {
            asOf: '2026-06-01',
            side: 'receivable',
            minDaysOverdue: 1,
            count: 1,
            parties: [
              {
                party: 'Acme (sample)',
                total: x.owed,
                items: [{ name: 'SINV-1001', daysOverdue: 40 }],
              },
            ],
          },
        };
      if (name === 'period-close')
        return {
          periodClose: {
            fromDate: q.from,
            toDate: q.to,
            drafts: { count: 2 },
            openApprovals: { count: 0 },
            unreconciledBankLines: { count: 1 },
            trialBalance: { balanced: true },
          },
        };
      if (name === 'recurring-open')
        return { recurringOpen: { templates: [] } };
      if (name === 'agent-actions') return { actions: [] };
      if (name === 'bank') return { count: 0, accounts: [] };
      return {};
    },
    listBatches: async () => ({ batches: [] }),
    listApprovals: async () => ({
      approvals: Array.from({ length: x.waiting }, (_, i) => ({
        name: `APR-${i}`,
        effectiveStatus: 'pending',
      })),
    }),
    listInbox: async () => ({ requests: [], waitingCount: x.waiting }),
    agentAccess: async () => ({
      owner: false,
      company: {
        id: 'sample',
        open: false,
        count: 0,
        byReason: [],
        recent: [],
      },
    }),
    askingSwitch: async () => ({ stopped: null, unsettled: 0, answers: 0 }),
    credentials: async () => ({ credentials: [] }),
    cashiers: async () => ({ cashiers: [], oldUntil: null }),
    booksChanged: async () => ({ booksCheck: null }),
  };
  await open('Home', '/', api, async (o) => {
    const cards = () => o.p.text('needs-you-card');
    t.match(cards(), /250/);
    const one = cards();
    x.owed = '900.00';
    x.waiting = 3;
    x.fails = 'overdue';
    await o.back();
    t.match(cards(), /250/, 'this one had no answer: as it was');
    t.notEqual(cards(), one, 'what waits for approval is new');
    t.notOk(o.p.one('home-unchecked-retry'), 'and nothing is said of it');
    x.fails = '';
    await o.back();
    t.match(cards(), /900/);

    const all = cards();
    let give!: (v: unknown) => void;
    hold = new Promise((done) => (give = done));
    x.waiting = 5;
    await o.back();
    t.equal(cards(), all, 'one answer is still on its way: none is shown');
    give(null);
    await settle(12);
    t.notEqual(cards(), all, 'then all are, together');

    asked.length = 0;
    x.lock = '2026-02-28';
    await o.back();
    const months = asked.filter((a) => a[0] === 'period-close');
    t.equal(
      months[months.length - 1][1],
      '2026-03-01',
      'a month closed in another tab: the check of the next one'
    );
  });
  t.end();
});

test('a foundation’s page: its three parts', async (t) => {
  signedIn('United States', 'private-foundation');
  let values: Any = FOUNDATION_VALUES;
  let fails = false;
  const asked: string[] = [];
  const api = {
    view: async (_: string, name: string) => {
      asked.push(name);
      if (fails) throw new ApiError(500, 'INTERNAL', 'no answer');
      if (name === 'form-990pf-distribution')
        return { distribution: FOUNDATION_DISTRIBUTION };
      if (name === 'investment-values') return { investmentValues: values };
      return { grants: FOUNDATION_GRANTS };
    },
  };
  await open('Foundation', '/foundation', api, async (o) => {
    const one = textOf(o.p.root);
    fails = true;
    await o.back();
    t.equal(asked.length, 6, 'read again');
    t.equal(textOf(o.p.root), one, 'no answer: as it was');
    fails = false;
    values = JSON.parse(
      JSON.stringify(values).replace(/"(\d+)\.(\d\d)"/g, '"7$1.$2"')
    );
    await o.back();
    t.notEqual(textOf(o.p.root), one, 'the values of now');
  });
  t.end();
});

/** What the server answers to a change, and who is told of one it took. */
const changeOf = async (status: number, body: Any) => {
  const { formSaved } = await import('../src/lib/pageLook');
  let told = 0;
  const api = createApi(
    '',
    (async () => ({ ok: status < 400, status, json: async () => body })) as Any,
    () => {
      told++;
      formSaved();
    }
  );
  await api.setApprovalSettings('synthetic-key', {} as Any).catch(() => null);
  return told;
};

test('a form that was saved isn’t open any more; one that was refused is', async (t) => {
  signedIn();
  const { x, api } = trialBalance();
  await open('TrialBalance', '/tb', api, async (o) => {
    const reads = async () => {
      const n = x.reads;
      await o.back();
      return x.reads - n;
    };
    const [form, other] = [element('button'), element('button')];
    form.form = form;
    other.form = other;
    const [rate, box, name] = [
      element('text', '17'),
      element('select', 'a tick'),
      element('text', 'half a na'),
    ];
    rate.form = box.form = form;
    name.form = other;
    o.fields.push(rate, box, name);
    const button = (of: El) => Object.assign(element('button'), { form: of });
    const type = (el: El) => {
      el.value += '1';
      o.fire('input', el);
    };
    const send = () => {
      o.fire('click', button(form));
      o.fire('submit', form);
    };
    type(rate);
    type(box);
    o.doc.activeElement = rate;
    t.equal(await reads(), 0, 'typed');
    send();
    t.equal(await reads(), 0, 'sent, and no answer yet');
    t.equal(await changeOf(422, { success: false }), 0);
    t.equal(await reads(), 0, 'refused: what was typed is still open');
    t.equal(await changeOf(200, { success: true, waitsFor: 'passkey' }), 0);
    t.equal(await reads(), 0, 'waits for a passkey: not saved yet');
    t.equal(await changeOf(200, { success: true }), 1);
    t.equal(await reads(), 1, 'saved, with the cursor still in the field');

    type(rate);
    send();
    type(rate);
    await changeOf(200, { success: true });
    t.equal(await reads(), 0, 'typed on while it was being saved');
    send();
    await changeOf(200, { success: true });
    t.equal(await reads(), 1);

    type(rate);
    o.doc.activeElement = null;
    send();
    o.fire('click', button(other));
    o.fire('submit', other);
    await changeOf(200, { success: true });
    t.equal(await reads(), 0, 'another form saved: this one was refused');
    type(name);
    send();
    await changeOf(200, { success: true });
    t.equal(await reads(), 0, 'this one saved: the other one is open');
    o.fire('submit', other);
    await changeOf(200, { success: true });
    t.equal(await reads(), 1, 'both saved');
  });
  t.end();
});

test('saved by a button that submits no form', async (t) => {
  signedIn();
  const { x, api } = trialBalance();
  const { formSaved } = await import('../src/lib/pageLook');
  await open('TrialBalance', '/tb', api, async (o) => {
    const reads = async () => {
      const n = x.reads;
      await o.back();
      return x.reads - n;
    };
    const type = (el: El) => {
      el.value += '1';
      o.fire('input', el);
    };
    // A form whose button only listens to its click, as the CIT return's.
    const form = element('button');
    form.form = form;
    const rate = Object.assign(element('text', '17'), { form });
    const show = Object.assign(element('button'), { form });
    // Two rows of no form, each with a field and a button; one more button.
    const [page, row, next] = [
      element('button'),
      element('button'),
      element('button'),
    ];
    row.parentElement = next.parentElement = page;
    const [why, other] = [element('text', ''), element('text', '')];
    const [save, tab] = [element('button'), element('button')];
    why.parentElement = save.parentElement = row;
    other.parentElement = next;
    tab.parentElement = page;
    o.fields.push(rate, why, other);

    type(rate);
    o.fire('click', show);
    t.equal(await reads(), 0, 'pressed, and no answer yet');
    o.fire('click', element('text'));
    formSaved();
    t.equal(await reads(), 0, 'refused, and they went on elsewhere');
    o.fire('click', show);
    o.fire('click', Object.assign(element('button'), { asks: true }));
    formSaved();
    t.equal(await reads(), 1, 'saved, once its question was answered');

    type(rate);
    o.fire('click', show);
    o.fire('click', save);
    formSaved();
    t.equal(await reads(), 0, 'refused, and another button pressed');
    o.fire('click', show);
    formSaved();
    t.equal(await reads(), 1);

    type(why);
    type(other);
    o.fire('click', save);
    formSaved();
    t.equal(await reads(), 0, 'one row saved: the other one is open');
    other.isConnected = false;
    t.equal(await reads(), 1, 'that one gone too');

    other.isConnected = true;
    type(why);
    o.fire('click', tab);
    await o.p.push('/tb?from=2026-02-01');
    t.equal(await reads(), 0, 'a tab asks for no words beside it');
  });
  t.end();
});

test('a date field that says twice that it is entered', async (t) => {
  signedIn();
  const { x, api } = trialBalance();
  await open('TrialBalance', '/tb', api, async (o) => {
    const day = element('text', '2026-12-28');
    o.fields.push(day);
    for (const leaves of [false, true]) {
      o.fire('focusin', day);
      day.value = leaves ? '2026-03-01' : '2026-02-01';
      if (leaves) o.fire('focusout', day);
      o.fire('focusin', day);
      o.fire('input', day);
      const n = x.reads;
      await o.back();
      t.equal(x.reads, n, 'set, and not asked for');
      await o.p.push(`/tb?from=${day.value}`);
      const m = x.reads;
      await o.back();
      t.equal(x.reads, m + 1, 'asked for');
    }
    // Back to what the page doesn't show any more: that is a change.
    o.fire('focusout', day);
    o.fire('focusin', day);
    day.value = '2026-12-28';
    o.fire('input', day);
    const n = x.reads;
    await o.back();
    t.equal(x.reads, n, 'as it stood long before');
  });
  t.end();
});

test('typed and taken out again: nothing is open', async (t) => {
  signedIn();
  const { x, api } = trialBalance();
  await open('TrialBalance', '/tb', api, async (o) => {
    const search = element('text', '');
    o.fields.push(search);
    o.fire('focusin', search);
    search.value = 'Acme';
    o.fire('input', search);
    let n = x.reads;
    await o.back();
    t.equal(x.reads, n, 'typed');
    o.fire('focusin', search);
    search.value = '';
    o.fire('input', search);
    n = x.reads;
    await o.back();
    t.equal(x.reads, n + 1, 'as it stood before');
  });
  t.end();
});

test('the page’s own API tells of each change that was taken', async (t) => {
  const code = fs.readFileSync(path.join(src, 'lib/useApi.ts'), 'utf8');
  t.match(code, /createApi\('', patientFetch, formSaved, markFor\)/);
  let told = 0;
  const api = createApi(
    '',
    (async () => ({ ok: true, status: 200, json: async () => ({}) })) as Any,
    () => told++
  );
  await api.view('synthetic-key', 'company', {});
  t.equal(told, 0, 'a read is no change');
  await api.viewPost('synthetic-key', 'fct-return', {});
  t.equal(told, 0, 'also one that is sent');
  t.end();
});

test('an answer that refuses is shown; no answer leaves the page as it is', async (t) => {
  signedIn();
  const { x, api } = trialBalance();
  await open('TrialBalance', '/tb', api, async (o) => {
    const words = () => textOf(o.p.root);
    for (const status of [500, 503, 429]) {
      x.fails = status;
      await o.back();
      t.match(words(), /100/, `${status}: as it was`);
      t.doesNotMatch(words(), /the answer is no/, `${status}: nothing said`);
    }
    x.fails = 404;
    await o.back();
    t.match(words(), /the answer is no/, 'not found: it says so');
    t.doesNotMatch(words(), /100/, 'and the old figures are gone');
    x.fails = 0;
    await o.back();
    t.match(words(), /100/, 'asked again the next time');
    t.doesNotMatch(words(), /the answer is no/);
  });
  t.end();
});

test('an error under what is shown goes, also with the same answer', async (t) => {
  signedIn();
  const { useLoad } = await import('../src/lib/useLoad');
  let fails = false;
  const list = useLoad(async () => {
    if (fails) throw new ApiError(500, 'INTERNAL', 'no answer');
    return { figure: 100 };
  });
  await list.load();
  fails = true;
  await list.load({ keep: true });
  t.ok(list.error.value && list.data.value, 'an error, and what was there');
  fails = false;
  const show = await list.again();
  if (show) show();
  t.equal(list.error.value, '');
  t.deepEqual(list.data.value, { figure: 100 });
  t.end();
});

test('the CIT return: its fields and its figures are of one moment', async (t) => {
  signedIn();
  Object.assign(shared!.session.companyView!, { organizationType: 'tt133' });
  const s = await import('../gallery/sample/citReturn');
  const saved: Any = {
    rate: { value: '17', actionId: 'APA-1' },
    yearEndTrueUp: { value: '5000000', actionId: 'APA-1' },
  };
  const x = { fails: false, returns: 0 };
  const api = {
    view: async (_: string, name: string) => {
      if (name === 'accounts') return { chart: { accounts: [] } };
      if (name === 'cit-return-choices') {
        if (x.fails) throw new ApiError(500, 'INTERNAL', 'no answer');
        return {
          citReturnChoices: JSON.parse(JSON.stringify(saved)),
          cooperativeRevenueMethodAttested: false,
        };
      }
      if (name !== 'cit-return') return {};
      x.returns++;
      return { citReturn: s.CIT_RETURN_PAYABLE };
    },
    booksChanged: async () => ({ booksCheck: null }),
  };
  await open('CitReturn', '/cit-return?year=2026', api, async (o) => {
    const field = (id: string) => o.p.one(id)?.props.value;
    t.equal(field('cit-return-rate'), '17');
    saved.rate.value = '15';
    saved.yearEndTrueUp.value = '6000000';
    x.fails = true;
    await o.back();
    t.equal(field('cit-return-rate'), '17', 'no answer: as it was');
    t.ok(o.p.one('cit-return-form'), 'with its form');
    x.fails = false;
    const n = x.returns;
    await o.back();
    t.equal(x.returns, n + 1);
    t.equal(field('cit-return-rate'), '15', 'saved in another tab');
    t.equal(field('cit-true-up-amount'), '6000000', 'the true-up too');

    // Something of theirs in the form, whatever the page thinks is open.
    const rate = o.p.one('cit-return-rate')!.props;
    for (const f of [rate.onInput].flat() as Any[])
      f({ target: { value: '18' } });
    await settle(4);
    t.equal(field('cit-return-rate'), '18');
    saved.rate.value = '20';
    const m = x.returns;
    await o.back();
    t.equal(x.returns, m + 1, 'read');
    t.equal(field('cit-return-rate'), '18', 'and what they chose stays');
  });
  t.end();
});

test('a statement’s PDF is of the statement on the page', async (t) => {
  signedIn();
  const statement = (party: string, closing: string): Any => ({
    party,
    side: 'receivable',
    currency: 'VND',
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
    opening: closing,
    lines: [],
    closing,
    ageing: {
      asOf: '2026-03-31',
      buckets: {},
      onAccount: '0.00',
      total: closing,
      difference: '0.00',
      items: [],
    },
  });
  const x = {
    closing: '100.00',
    role: null as Promise<unknown> | null,
    pdf: null as Promise<unknown> | null,
  };
  const asked: string[] = [];
  const api = {
    view: async (_: string, name: string, q: Any) => {
      if (name === 'contacts') {
        await x.role;
        return { contacts: { party: { role: 'Customer' } } };
      }
      return { partyStatement: statement(q.party, x.closing) };
    },
    statementPdf: async (_: string, q: Any) => {
      asked.push(q.party);
      await x.pdf;
      return {
        bytes: new TextEncoder().encode(`%PDF-1.4 ${String(q.party)}`),
        fileName: `${String(q.party)}.pdf`,
      };
    },
  };
  const at = (party: string) =>
    `/statement?party=${party}&from=2026-03-01&to=2026-03-31`;
  const later = () => {
    let give!: (v: unknown) => void;
    return {
      answer: new Promise((done) => (give = done)),
      give: () => give(0),
    };
  };
  await open('PartyStatement', at('Acme'), api, async (o) => {
    const frame = () => o.p.one('source-pdf');
    await o.p.click('statement-pdf-view');
    t.ok(frame(), 'shown');
    await o.back();
    t.ok(frame(), 'nothing new: it stays');
    x.closing = '900.00';
    await o.back();
    t.notOk(frame(), 'a new statement: its old PDF is closed');
    await o.p.click('statement-pdf-view');
    t.deepEqual(asked, ['Acme', 'Acme'], 'and fetched again');

    const role = later();
    x.role = role.answer;
    await o.p.push(at('Beta'));
    t.notOk(frame(), 'another party: closed at once');
    t.notOk(o.p.one('statement-pdf-view'), 'and none to open until it is read');
    role.give();
    await settle(12);
    const pdf = later();
    x.pdf = pdf.answer;
    void o.p.click('statement-pdf-view');
    await settle(12);
    await o.p.push(at('Gamma'));
    pdf.give();
    await settle(12);
    t.notOk(frame(), 'one asked for before: never under the next party');
    await o.p.click('statement-pdf-view');
    t.ok(frame());
    t.deepEqual(asked, ['Acme', 'Acme', 'Beta', 'Gamma']);
  });
  t.end();
});

test('the contractors: the goods question under answer isn’t asked again', async (t) => {
  signedIn();
  const asked: string[] = [];
  const contractor = {
    party: 'Alpha (sample)',
    terms: {
      foreignContractor: true,
      vatGroup: 'services',
      citLine: 'services',
      securitiesKind: null,
      priceIncludesTax: true,
      treatyCitReliefPercent: 0,
      borneTaxAccount: null,
    },
    vatPercent: 5,
    citPercent: 5,
    notDecided: [],
    returnMonths: ['2026-08'],
    lastChange: null,
    goods: { apart: null, savedOn: null, bills: 0, unanswered: 1 },
  };
  const api = {
    view: async (_: string, name: string) => {
      asked.push(name);
      return name === 'contractor-goods'
        ? {
            contractorGoods: { party: contractor.party, more: 0, bills: [] },
          }
        : {
            foreignContractors: {
              contractors: [contractor],
              others: [],
              paidMonths: [],
              booksCurrency: 'VND',
              vatRates: [{ key: 'services', percent: 5 }],
              citRates: [{ key: 'services', percent: 5 }],
              borneTaxAccounts: [],
            },
          };
    },
  };
  await open('ContractorTax', '/contractor-tax', api, async (o) => {
    await o.p.click(`ctax-goods-${contractor.party}`);
    await settle(12);
    asked.length = 0;
    await o.back();
    t.ok(o.p.one('fct-goods'), 'it is open');
    t.deepEqual(asked, ['foreign-contractors'], 'the page alone');
  });
  t.end();
});

test('a foundation’s page: a refusal, and an old error once it is read', async (t) => {
  signedIn('United States', 'private-foundation');
  let status = 500;
  const api = {
    view: async (_: string, name: string) => {
      if (name === 'form-990pf-distribution')
        return { distribution: FOUNDATION_DISTRIBUTION };
      if (name === 'grants') return { grants: FOUNDATION_GRANTS };
      if (status) throw new ApiError(status, 'SAMPLE', 'the answer is no');
      return { investmentValues: FOUNDATION_VALUES };
    },
  };
  await open('Foundation', '/foundation', api, async (o) => {
    const words = () => textOf(o.p.root);
    t.match(words(), /the answer is no/, 'one part failed');
    status = 0;
    await o.back();
    t.doesNotMatch(words(), /the answer is no/, 'read: its old error is gone');
    status = 500;
    await o.back();
    t.doesNotMatch(words(), /the answer is no/, 'no answer: as it was');
    status = 404;
    await o.back();
    t.match(words(), /the answer is no/, 'refused: said at that part');
  });
  t.end();
});

/** A trial balance, with the books' mark and whoever asks for it. */
async function marked() {
  const { markFor, known } = await import('../src/lib/booksMark');
  const old = await import('../src/lib/oldFigures');
  const look = await import('../src/lib/pageLook');
  known.latest = '';
  const { x, api } = trialBalance();
  const b = {
    mark: 'a.a',
    asked: 0,
    busy: false,
    refuses: 0,
    x,
    old,
    look,
    /** What happens while the page is being read. */
    meanwhile: null as (() => void) | null,
  };
  const view = api.view;
  return {
    b,
    api: {
      ...api,
      view: async (key: string, name: string) => {
        const [mark, marked] = [b.mark, markFor()];
        const out = await view(key, name);
        if (name === 'trial-balance') marked(mark);
        b.meanwhile?.();
        return out;
      },
      booksMark: async () => {
        b.asked++;
        if (b.refuses) throw new ApiError(b.refuses, 'SAMPLE', 'no');
        return { mark: b.mark };
      },
      health: async () => ({ status: 'ok', busy: b.busy }),
    },
  };
}
const LINE = /These figures may be out of date/;

test('the agent posts while the page is looked at: it says so, and no figure moves', async (t) => {
  signedIn();
  const { b, api } = await marked();
  await open('TrialBalance', '/tb', api, async (o) => {
    const { tick, readAgain, oldFigures, NOT_AGAIN_MS } = b.old;
    const shown = () => textOf(o.p.root);
    const line = () => o.p.one('old-figures');
    await tick();
    t.deepEqual([b.asked, !!line()], [1, false], 'asked: nothing changed');
    b.mark = 'a.b';
    await tick();
    t.notOk(line(), 'a draft: it is in no figure of this page');
    [b.mark, b.x.figure] = ['b.c', '170.00'];
    await tick();
    await settle(12);
    t.match(textOf(line()!), LINE);
    t.match(textOf(o.p.one('old-figures-said')!), LINE, 'said once');
    t.match(shown(), /100/, 'the figures stay');
    t.equal(b.x.reads, 1);
    const { asked } = b;
    b.mark = 'c.d';
    await tick();
    t.equal(b.asked, asked, 'more postings: no more to ask, nor to say');

    await readAgain();
    await settle(12);
    t.match(shown(), /170/, 'read again when the person wants');
    t.deepEqual([b.x.reads, !!line()], [2, false]);
    t.equal(oldFigures.said, 'Read just now.');
    b.mark = 'd.e';
    await tick();
    t.notOk(line(), 'not at once again');
    await o.back(NOT_AGAIN_MS / 1000 + 1, 'no event');
    await tick();
    await settle(12);
    t.ok(line(), 'after two minutes');

    b.x.figure = '222.00';
    await o.p.push('/tb?from=2026-01-01&to=2026-06-30');
    await settle(12);
    t.match(shown(), /222/);
    t.notOk(line(), 'another period was read: that is new');
    await o.back(600, 'no event');
    b.mark = 'e.f';
    await o.back(20);
    t.notOk(line(), 'back at the tab it reads by itself');
    t.equal(b.old.oldFigures.shown, false);
  });
  t.end();
});

test('after an act on the page its loads end one by one: nothing is said between', async (t) => {
  signedIn();
  const { markFor } = await import('../src/lib/booksMark');
  const { b } = await marked();
  let release: () => void = () => undefined;
  let hold: Promise<void> | null = null;
  const names: string[] = [];
  const api = {
    view: async (_: string, name: string) => {
      const [mark, tell] = [b.mark, markFor()];
      names.push(name);
      if (name === 'tax-filing') await hold;
      tell(mark);
      return name === 'tax-filing'
        ? { taxFiling: { choice: 'vatFrequency', stretches: [] } }
        : { vatReturn: VAT_RETURN_OCTOBER, vatNumbersGiven: true };
    },
    vatNumbers: async (_: string, choice?: unknown) => ({
      settings: choice
        ? { vatNumbersPreview: NUMBERS_PREVIEW }
        : { vatNumbers: NUMBERS_GIVEN },
    }),
    setApprovalSettings: async () => {
      b.mark = 'b.b';
      hold = new Promise((r) => (release = r));
      return { changed: true };
    },
    booksMark: async () => ({ mark: b.mark }),
    health: async () => ({ status: 'ok', busy: false }),
  };
  await open('VatReturn', '/vat-return?period=2026-10', api, async (o) => {
    const { oldFigures } = b.old;
    await o.p.click('vat-numbers-take-back');
    await settle(12);
    names.length = 0;
    const saved = o.p.click('vat-numbers-save');
    await settle(12);
    t.ok(names.includes('vat-return'), 'the return is read');
    t.deepEqual([oldFigures.shown, oldFigures.said], [false, ''], 'one is in');
    release();
    await saved;
    await settle(12);
    t.deepEqual([oldFigures.shown, oldFigures.said], [false, ''], 'all are');

    // One that never answers doesn't keep the page quiet.
    const again = o.p.click('vat-numbers-take-back');
    await settle(12);
    void again;
    void o.p.click('vat-numbers-save');
    await settle(12);
    b.mark = 'c.c';
    await b.old.tick();
    t.notOk(oldFigures.shown, 'for some seconds it waits');
    await o.back(11, 'no event');
    await b.old.tick();
    await settle(12);
    t.ok(oldFigures.shown, 'then it says what the others know');
    release();
    await settle(12);
  });
  t.end();
});

test('who asks for the mark, and when not', async (t) => {
  signedIn();
  const { b, api } = await marked();
  await open('TrialBalance', '/tb', api, async (o) => {
    const { tick } = b.old;
    o.doc.visibilityState = 'hidden';
    b.mark = 'b.b';
    await tick();
    t.equal(b.asked, 0, 'no request while the tab is hidden');
    o.doc.visibilityState = 'visible';
    b.refuses = 0;
    api.booksMark = async () => {
      b.asked++;
      throw new ApiError(0, 'NETWORK', 'gone');
    };
    await tick();
    await tick();
    t.equal(b.asked, 2, 'no answer: asked again the next time');
    api.booksMark = async () => {
      b.asked++;
      throw new ApiError(401, 'UNAUTHORIZED', 'ended');
    };
    await tick();
    await tick();
    t.equal(b.asked, 3, 'an ended sign-in: not any more');
    t.notOk(o.p.one('old-figures'));
  });
  const { SHOWS_DRAFTS, READ_AGAIN, hasFigures } = b.look;
  t.deepEqual(
    [...SHOWS_DRAFTS].filter((n) => !READ_AGAIN.has(n)),
    []
  );
  t.ok(
    SHOWS_DRAFTS.has('collections'),
    'a draft payment or credit note takes its invoice off the list to chase'
  );
  t.deepEqual(
    ['statutory-forms', 'home', 'till', 'approval', 'list'].map(hasFigures),
    [true, true, false, false, false],
    'not on the till, nor on the approvals, which have their own'
  );
  const { isOther } = await import('../src/lib/booksMark');
  t.deepEqual(
    [isOther('a.a', 'a.b', true), isOther('a.a', 'a.b', false)],
    [true, false],
    'a draft: only where drafts are shown'
  );
  t.end();
});

test('where there was nothing to say, that is read again too', async (t) => {
  signedIn();
  const { b, api } = await marked();
  let notices = 0;
  api.booksChanged = async () => {
    notices++;
    return { booksCheck: null };
  };
  await open('TrialBalance', '/tb', api, async (o) => {
    t.equal(notices, 1);
    await b.old.readAgain();
    t.equal(notices, 2, 'a notice may have come');
    await o.back();
    t.equal(notices, 3, 'on a return too');
  });
  t.end();
});

test('something typed: asked before it goes', async (t) => {
  signedIn();
  const { b, api } = await marked();
  await open('TrialBalance', '/tb', api, async (o) => {
    const { tick, readAgain, discardAndRead, oldFigures, pageRound } = b.old;
    [b.mark, b.x.figure] = ['b.b', '170.00'];
    const field = element('text', 'half');
    o.fire('focusin', field);
    field.value = 'half typed';
    o.fire('input', field);
    await tick();
    await settle(12);
    t.ok(o.p.one('old-figures'), 'the line comes, and takes nothing');
    await readAgain();
    await settle(12);
    t.deepEqual([oldFigures.asks, b.x.reads], [true, 1], 'the question first');
    oldFigures.asks = false;
    await settle(12);
    t.deepEqual(
      [b.x.reads, field.value, !!o.p.one('old-figures')],
      [1, 'half typed', true],
      'Keep editing: all as it was'
    );
    const round = pageRound.value;
    await discardAndRead();
    t.equal(pageRound.value, round + 1, 'the page is made anew');
    t.deepEqual([oldFigures.asks, oldFigures.shown], [false, false]);
    const p = await o.anew();
    t.match(textOf(p.root), /170/, 'the figures of now');
    t.equal(oldFigures.said, 'Read just now.');
    b.mark = 'c.c';
    await tick();
    await settle(12);
    t.notOk(p.one('old-figures'), 'read just now: not at once again');
  });
  await open('TrialBalance', '/tb', api, async (o) => {
    t.equal(b.old.oldFigures.said, '', 'opened later: nothing of before');
    b.mark = 'd.d';
    await b.old.tick();
    await settle(12);
    t.ok(o.p.one('old-figures'), 'and told as any other');
  });
  const app = fs.readFileSync(path.join(src, 'App.vue'), 'utf8');
  t.match(app, /<router-view :key="pageRound" \/>/);
  t.end();
});

test('scrolled past the line: said at the window’s end too, for the eye only', async (t) => {
  signedIn();
  const { b, api } = await marked();
  const seen: { see?: (x: Any[]) => void; of: unknown[]; ended: number } = {
    of: [],
    ended: 0,
  };
  g.IntersectionObserver = class {
    constructor(see: (x: Any[]) => void) {
      seen.see = see;
    }
    observe(x: unknown) {
      seen.of.push(x);
    }
    disconnect() {
      seen.ended++;
    }
  };
  await open('TrialBalance', '/tb', api, async (o) => {
    const { tick, oldFigures } = b.old;
    const cue = await mountPage(
      path.join(src, 'components/OldFiguresCue.vue'),
      { route: '/tb', mocks: { 'lib/useApi': { api, token: () => 'k' } } }
    );
    const line = async (isIntersecting: boolean) => {
      seen.see!([{ isIntersecting: !isIntersecting }, { isIntersecting }]);
      await settle(12);
      return cue.one('old-figures-cue');
    };
    t.equal(seen.of.length, 1, 'watched from the start');
    t.notOk(await line(false), 'nothing to say yet');
    b.mark = 'b.b';
    await tick();
    await settle(12);
    t.ok(o.p.one('old-figures'), 'the line is there');
    const shown = cue.one('old-figures-cue')!;
    t.match(textOf(shown), /Figures may be out of date\s*Read again/);
    t.equal(shown.props['aria-hidden'], 'true', 'said once to a screen reader');
    const again = cue.one('old-figures-cue-again')!;
    t.equal(again.props.tabindex, '-1', 'one stop for the keyboard');
    t.notOk(await line(true), 'the line is in view: not twice');
    t.ok(await line(false));
    await cue.click('old-figures-cue-again');
    await settle(12);
    t.deepEqual(
      [b.x.reads, !!cue.one('old-figures-cue'), oldFigures.said, o.focused()],
      [2, false, 'Read just now.', 0],
      'read, and the page stays where it is'
    );
    b.mark = 'c.c';
    await o.back(200, 'none');
    await tick();
    await settle(12);
    await o.p.click('old-figures-again');
    for (let i = 0; i < 20 && !o.focused(); i++) await settle(12);
    t.deepEqual([b.x.reads, o.focused()], [3, 1], 'the line: to the title');
    cue.unmount();
  });
  delete g.IntersectionObserver;
  t.equal(seen.ended, 1);
  t.equal(b.old.oldFigures.outOfView, false);
  t.match(
    fs.readFileSync(path.join(src, 'components/AppShell.vue'), 'utf8'),
    /<BusyBand :busy="slowAnswer.busy"><OldFiguresCue \/><\/BusyBand>/,
    'the page makes room for it'
  );
  t.end();
});

test('a large batch is posting: one line, and once more when it has ended', async (t) => {
  signedIn();
  for (const postsMore of [true, false]) {
    const { b, api } = await marked();
    await open('TrialBalance', '/tb', api, async (o) => {
      const { tick, readAgain, oldFigures } = b.old;
      const line = () => !!o.p.one('old-figures');
      [b.mark, b.busy] = ['b.b', true];
      await tick();
      await settle(12);
      t.ok(line());
      await readAgain();
      await settle(12);
      t.deepEqual(
        [b.x.reads, line(), oldFigures.said],
        [2, true, 'Read just now.'],
        'read; the line stays, as more is coming'
      );
      if (postsMore) b.mark = 'c.c';
      await tick();
      await settle(12);
      t.equal(oldFigures.said, 'Read just now.', 'nothing new is said');
      b.busy = false;
      await tick();
      await settle(12);
      t.equal(line(), postsMore, postsMore ? 'ended: old' : 'ended: not old');
      if (postsMore) t.match(oldFigures.said, LINE, 'said once more');
    });
  }
  t.end();
});

test('no answer when it is read again: the line says so and stays', async (t) => {
  signedIn();
  const { b, api } = await marked();
  await open('TrialBalance', '/tb', api, async (o) => {
    b.mark = 'b.b';
    await b.old.tick();
    b.x.fails = 500;
    await b.old.readAgain();
    await settle(12);
    t.match(textOf(o.p.one('old-figures')!), /gave no answer/);
    t.match(textOf(o.p.root), /100/, 'the figures too');
    b.x.fails = 0;
    await b.old.readAgain();
    await settle(12);
    t.notOk(o.p.one('old-figures'), 'pressed once more');
  });
  t.end();
});

test('no answer, and read since: not any more that the figures are as they were', async (t) => {
  signedIn();
  const { b, api } = await marked();
  const { known } = await import('../src/lib/booksMark');
  await open('TrialBalance', '/tb', api, async (o) => {
    const line = () => textOf(o.p.one('old-figures')!);
    b.mark = 'b.b';
    await b.old.tick();
    b.x.fails = 500;
    await b.old.readAgain();
    await o.back(200);
    t.match(line(), /gave no answer/, 'back again, and still no answer');
    t.match(textOf(o.p.root), /100/);
    b.x.fails = 0;
    [b.mark, b.x.figure] = ['c.c', '170.00'];
    // Something is posted, and another answer of the page has its mark.
    b.meanwhile = () => (known.latest = 'd.d');
    await o.back(200);
    t.match(textOf(o.p.root), /170/, 'read, as they came back');
    t.match(line(), LINE, 'they may be old, and that is all');
    t.match(b.old.oldFigures.said, LINE, 'said too');
  });
  t.end();
});

test('read again, and it is old already or was typed in: not that no answer came', async (t) => {
  signedIn();
  const { b, api } = await marked();
  const { known } = await import('../src/lib/booksMark');
  await open('TrialBalance', '/tb', api, async (o) => {
    const { tick, readAgain, oldFigures } = b.old;
    const line = () => textOf(o.p.one('old-figures')!);
    [b.mark, b.x.figure] = ['b.b', '170.00'];
    await tick();
    // Something is posted, and another answer of the page has its mark.
    b.meanwhile = () => (known.latest = 'c.c');
    await readAgain();
    await settle(12);
    t.match(textOf(o.p.root), /170/, 'the figures that came are shown');
    t.match(line(), LINE, 'they may be old: the plain line');
    t.match(oldFigures.said, LINE, 'said too');
    t.equal(oldFigures.failed, false);

    const field = element('text', 'half');
    [b.mark, b.x.figure] = ['d.d', '222.00'];
    b.meanwhile = () => {
      o.fire('focusin', field);
      field.value = 'half typed';
      o.fire('input', field);
    };
    await readAgain();
    await settle(12);
    t.deepEqual(
      [field.value, /222/.test(textOf(o.p.root))],
      ['half typed', false],
      'typed meanwhile: that stays, and so do the figures'
    );
    t.match(line(), LINE, 'and the line, without a word of no answer');
  });
  t.end();
});

test('which mark counts: the newest one, and none once Pacioli refuses', async (t) => {
  signedIn();
  const { b, api } = await marked();
  const { known } = await import('../src/lib/booksMark');
  await open('TrialBalance', '/tb', api, async (o) => {
    const { tick, readAgain } = b.old;
    let answer = () => {};
    const slow = new Promise<void>((done) => (answer = done));
    const { booksMark } = api;
    api.booksMark = async () => {
      const old = await booksMark();
      await slow;
      return old;
    };
    b.mark = 'b.b';
    const asking = tick();
    [b.mark, b.x.figure] = ['c.c', '170.00'];
    await readAgain();
    answer();
    await asking;
    await settle(12);
    t.equal(known.latest, 'c.c', 'a slow answer is older than the figures');
    t.notOk(o.p.one('old-figures'), 'which are those of now');

    b.x.fails = 404;
    await readAgain();
    await settle(12);
    t.match(textOf(o.p.root), /the answer is no/);
    api.booksMark = booksMark;
    b.mark = 'd.d';
    await o.back(200, 'none');
    await tick();
    await settle(12);
    t.notOk(o.p.one('old-figures'), 'no figures are there any more');
  });
  t.end();
});

test('a foundation’s page has the marks of what it read last', async (t) => {
  signedIn('United States', 'private-foundation');
  const { markFor, known } = await import('../src/lib/booksMark');
  const old = await import('../src/lib/oldFigures');
  known.latest = '';
  let mark = 'a.a';
  const api = {
    view: async (_: string, name: string) => {
      markFor()(mark);
      return name === 'form-990pf-distribution'
        ? { distribution: FOUNDATION_DISTRIBUTION }
        : name === 'grants'
        ? { grants: FOUNDATION_GRANTS }
        : { investmentValues: FOUNDATION_VALUES };
    },
    booksMark: async () => ({ mark }),
    health: async () => ({ status: 'ok', busy: false }),
  };
  await open('Foundation', '/foundation', api, async (o) => {
    mark = 'b.b';
    await old.tick();
    await settle(12);
    t.ok(o.p.one('old-figures'));
    await old.readAgain();
    await settle(12);
    t.notOk(o.p.one('old-figures'), 'read again');
    await o.back(200, 'none');
    await old.tick();
    await settle(12);
    t.notOk(o.p.one('old-figures'), 'and not old after two minutes');
  });
  t.end();
});

test('a page that shows none of what it asked for: no line', async (t) => {
  signedIn('United States', 'c-corporation');
  const { markFor, known } = await import('../src/lib/booksMark');
  const old = await import('../src/lib/oldFigures');
  known.latest = '';
  const api = {
    view: async () => {
      // An answer beside it, which every load that waits is told of.
      markFor()('a.a');
      await Promise.resolve();
      throw new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'the answer is no');
    },
    booksMark: async () => ({ mark: 'b.b' }),
    health: async () => ({ status: 'ok', busy: false }),
  };
  await open('Foundation', '/foundation', api, async (o) => {
    t.match(textOf(o.p.root), /the answer is no/);
    await old.tick();
    await settle(12);
    t.notOk(o.p.one('old-figures'), 'there is nothing here to be old');
  });
  t.end();
});

test('cleanup: signed out; the globals this spec added taken back', (t) =>
  takeBack(t, before, shared));
