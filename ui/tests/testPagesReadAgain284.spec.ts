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
import { ApiError } from '../src/lib/api';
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
  getAttribute: (name: string) => string | null;
  isConnected: boolean;
  value: string;
  expanded?: string;
}
function element(kind: 'text' | 'select' | 'fold' | 'button', value = ''): El {
  const el: El = {
    matches: (sel) => kind === 'text' && sel.startsWith('textarea'),
    closest: (sel) =>
      kind === 'fold' && sel.includes('aria-expanded') ? el : null,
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
  }) => Promise<void>
) {
  const mocks = {
    'lib/focusHeading': { ...focusHeading, focusAfter: async () => true },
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
    querySelector: () => null,
    querySelectorAll: (sel: string) => (sel.startsWith('input') ? fields : []),
  });
  g.document = doc;
  g.window = Object.assign(Object.create(window), target);
  let ahead = 0;
  Date.now = () => realNow.call(Date) + ahead;
  const p = await mountPage(page(name), { route, mocks });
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
    fails: false,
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
      if (x.fails) throw new ApiError(500, 'INTERNAL', 'no answer');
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
    x.fails = true;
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

test('cleanup: signed out; the globals this spec added taken back', (t) =>
  takeBack(t, before, shared));
