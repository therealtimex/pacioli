/**
 * Issue 284: a page with figures uses what is in the books now.
 * - The statutory forms read again when a person comes back to the page. A
 *   late answer never replaces a newer one, a failed one takes nothing away,
 *   and what is typed or ticked on the page stays.
 * - The CIT return shows the choices just saved, also where its address had
 *   no year yet, and keeps what is ticked while the save is on its way.
 * The API is mocked; synthetic figures only.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import { allNodes, mountPage, settle } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const g = globalThis as Any;
const page = (name: string) => path.resolve(__dirname, '../src/pages', name);

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function signedIn(currency = 'VND', type = 'tt133') {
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
    const memory = new Map<string, string>();
    const store = {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, String(v)),
      removeItem: (k: string) => void memory.delete(k),
    };
    g.window.localStorage ??= store;
    g.window.sessionStorage ??= store;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  shared.signIn('synthetic-key', 'Sample Owner', 'approver', null, 'owner');
  Object.assign(shared.session, {
    lang: 'en',
    company: {
      id: 'sample',
      name: 'Sample Co (sample)',
      currency,
      timeZone: 'Asia/Ho_Chi_Minh',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Co (sample)',
      currency,
      country: 'Vietnam',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: type,
    },
  });
}

/** An answer that comes when the test says so. */
function later<T>() {
  let give!: (v: T) => void;
  let fail!: (e: unknown) => void;
  const answer = new Promise<T>((ok, no) => ([give, fail] = [ok, no]));
  return { answer, give, fail };
}

const refused: string[] = [];
const common = (api: Any) => ({
  'lib/focusHeading': { ...focusHeading },
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': {
    api,
    token: () => 'synthetic-key',
    handleError: (e: unknown) => {
      const words = e instanceof ApiError ? e.message : String(e);
      refused.push(words);
      return words;
    },
  },
});

/** Mounts the page and comes back to it `seconds` after the last look. */
async function leftOpen(
  file: string,
  route: string,
  api: Any,
  see: (
    p: Awaited<ReturnType<typeof mountPage>>,
    comeBack: (seconds?: number) => Promise<void>
  ) => Promise<void>
) {
  const mocks = common(api);
  // The stub of the document is there once a page was mounted.
  (await mountPage(page(file), { route, mocks })).unmount();
  const doc = g.document;
  const kept = [doc.addEventListener, doc.removeEventListener, Date.now];
  const now = Date.now.bind(Date);
  const on = new Set<() => void>();
  let ahead = 0;
  doc.addEventListener = (type: string, f: () => void) =>
    type === 'visibilitychange' && on.add(f);
  doc.removeEventListener = (_: string, f: () => void) => on.delete(f);
  Date.now = () => now() + ahead;
  const p = await mountPage(page(file), { route, mocks });
  try {
    await settle(12);
    await see(p, async (seconds = 60) => {
      ahead += seconds * 1000;
      [...on].forEach((f) => f());
      await settle(12);
    });
  } finally {
    p.unmount();
    [doc.addEventListener, doc.removeEventListener, Date.now] = kept as Any;
  }
  return on.size;
}
const fire = async (n: TestNode | null, event: string, e: unknown = {}) => {
  const on = [n?.props[event]].flat().filter((h) => typeof h === 'function');
  if (!on.length) throw new Error(`no ${event}`);
  for (const h of on) void (h as (e: unknown) => unknown)(e);
  await settle(12);
};
const boxes = (n: TestNode | null) =>
  n ? allNodes(n).filter((x) => x.tag === 'input') : [];
const ticked = (n: TestNode | null) => boxes(n).map((b) => !!b.props.checked);

/* ---- the statutory forms ---- */

const summary = (id: string, o: Any = {}) => ({
  id,
  country: 'Vietnam',
  name: { local: `Mẫu ${id}`, en: `Form ${id}` },
  basis: 'synthetic',
  kind: 'period',
  columns: [],
  status: 'final',
  statusNote: null,
  applies: true,
  ...o,
});
const formOf = (id: string, cash: string, o: Any = {}) => ({
  statutoryForm: {
    form: summary(id),
    currency: 'VND',
    columns: [
      { key: 'current', label: { local: 'Kỳ này', en: 'This period' } },
    ],
    lines: [
      {
        code: '01',
        label: { local: 'Doanh thu', en: 'Sales' },
        level: 1,
        note: null,
        source: { kind: 'accounts', accounts: ['511'] },
        amounts: { current: cash },
        trace: [],
      },
    ],
    checks: [],
    coverage: { unmapped: [], overlapping: [], oneSided: [] },
    leftOut: [],
    warnings: [],
    csv: '',
    ...o,
  },
});
const B02 = 'VN-B02-DNN';
const listed = {
  statutoryForms: {
    asOf: '2026-06-30',
    organizationType: 'tt133',
    count: 1,
    forms: [summary(B02, { loanInterest: { cap: true } })],
  },
};
const interest = {
  chart: {
    accounts: ['6351', '6352'].map((accountNumber) => ({
      name: `Account ${accountNumber}`,
      accountNumber,
      level: 2,
    })),
  },
};
const formApi = (answer: (q: Any) => Any) => ({
  view: async (_: string, name: string, q: Any) =>
    name === 'statutory-forms'
      ? listed
      : name === 'accounts'
      ? interest
      : name === 'statutory-form'
      ? answer(q)
      : {},
  booksChanged: async () => ({ booksCheck: null }),
});
const FORM = `/forms?form=${B02}&from=2026-01-01&to=2026-06-30`;

test('useLoad: what a look again may show', async (t) => {
  signedIn();
  // Under a page, so its API is the mocked one.
  const p = await mountPage(page('StatutoryForms.vue'), {
    route: FORM,
    mocks: common(formApi(() => formOf(B02, '1.00'))),
  });
  const { useLoad } = await import('../src/lib/useLoad');
  p.unmount();
  let next: () => Promise<Any> = async () => ({ n: 1 });
  const l = useLoad<Any>(() => next());
  await l.load();
  t.equal(await l.again(), undefined, 'the same answer: nothing to show');

  next = async () => ({ n: 2 });
  const put = (show: Awaited<ReturnType<typeof l.again>>) => show && show();
  const show = await l.again();
  t.equal(l.data.value.n, 1, 'not shown before the page says so');
  put(show);
  t.equal(l.data.value.n, 2);

  next = async () => Promise.reject(new Error('no connection'));
  t.equal(await l.again(), false, 'no answer');
  t.deepEqual(
    [l.data.value.n, l.error.value],
    [2, ''],
    'a failed one: as it was'
  );

  const old = later<Any>();
  next = () => old.answer;
  const look = l.again();
  next = async () => ({ n: 4 });
  await l.load({ keep: true });
  old.give({ n: 3 });
  put(await look);
  t.equal(l.data.value.n, 4, 'a load that began later is the newer one');

  const read = later<Any>();
  next = () => read.answer;
  const reading = l.again();
  read.give({ n: 5 });
  const showOld = await reading;
  next = async () => ({ n: 6 });
  await l.load({ keep: true });
  put(showOld);
  t.equal(l.data.value.n, 6, 'also where it was read before and shown after');

  const [first, second] = [later<Any>(), later<Any>()];
  next = () => first.answer;
  const a = l.again();
  next = () => second.answer;
  const b = l.again();
  second.give({ n: 8 });
  put(await b);
  first.give({ n: 7 });
  put(await a);
  t.equal(l.data.value.n, 8, 'of two looks, the later one');

  const slow = later<Any>();
  next = () => slow.answer;
  const loading = l.load({ keep: true });
  t.equal(await l.again(), undefined, 'none while the page reads');
  slow.give({ n: 9 });
  await loading;
  t.equal(l.data.value.n, 9);
  t.end();
});

test('a form left open: the sale posted meanwhile, on the return; what is ticked stays', async (t) => {
  signedIn();
  let asked = 0;
  let answer: () => Any = () => formOf(B02, '10000000.00');
  const left = await leftOpen(
    'StatutoryForms.vue',
    FORM,
    formApi(() => {
      asked++;
      return answer();
    }),
    async (p, comeBack) => {
      const shows = () => p.text('form-lines');
      t.match(shows(), /10,000,000/);
      asked = 0;
      answer = () => formOf(B02, '17000000.00');
      await comeBack(5);
      t.equal(asked, 0, 'not at a glance');

      await fire(p.one('form-interest-open'), 'onClick');
      const list = () => p.one('form-interest-edit');
      t.deepEqual(ticked(list()), [false, false]);
      await fire(boxes(list())[1], 'onChange', { target: { checked: true } });
      const node = p.one('form-interest-edit');
      await comeBack();
      t.equal(asked, 1);
      t.match(shows(), /17,000,000/, 'the figures of now');
      t.deepEqual(
        ticked(list()),
        [false, true],
        'the tick not saved yet stays'
      );
      t.equal(p.one('form-interest-edit'), node, 'in the same open list');

      answer = () => {
        throw new ApiError(0, 'UNREACHABLE', 'no connection');
      };
      refused.length = 0;
      await comeBack();
      t.deepEqual(refused, ['no connection'], 'it did ask');
      t.match(shows(), /17,000,000/, 'no answer: what was shown stays');
      t.notOk(p.one('state-retry'));
    }
  );
  t.equal(left, 0, 'and listens no more');
  t.end();
});

test('a form left open: a late answer never replaces the period chosen since', async (t) => {
  signedIn();
  const late = later<Any>();
  let answer: (q: Any) => Any = () => formOf(B02, '10000000.00');
  await leftOpen(
    'StatutoryForms.vue',
    FORM,
    formApi((q) => answer(q)),
    async (p, comeBack) => {
      answer = (q) =>
        String(q.toDate).endsWith('06-30')
          ? late.answer
          : formOf(B02, '99000000.00');
      await comeBack();
      await p.push(FORM.replace('06-30', '09-30'));
      await settle(12);
      t.match(p.text('form-lines'), /99,000,000/);
      late.give(formOf(B02, '17000000.00'));
      await settle(12);
      t.match(p.text('form-lines'), /99,000,000/, 'June’s came after: dropped');
    }
  );
  t.end();
});

test('a form in VND left open: the rates typed and not saved stay', async (t) => {
  signedIn('USD', 'tt99');
  const year = { fromDate: '2025-01-01', toDate: '2025-12-31' };
  const B02DN = 'VN-B02-DN';
  let cash = '10000000.00';
  await leftOpen(
    'StatutoryForms.vue',
    `/forms?form=${B02DN}&to=2026-06-30&currency=VND`,
    {
      ...formApi(() => null),
      view: async (_: string, name: string) =>
        name === 'statutory-forms'
          ? {
              statutoryForms: {
                ...listed.statutoryForms,
                organizationType: 'tt99',
                forms: [summary(B02DN)],
              },
            }
          : name === 'vnd-statement-rates'
          ? {
              vndStatementRates: {
                fiscalYear: year,
                ended: true,
                years: [year],
                firstEnds: null,
                booksCurrency: 'USD',
                needs: [
                  { input: 'averageRate', words: 'synthetic', forms: [B02DN] },
                ],
                missing: [],
                complete: true,
                forms: [],
                saved: {
                  used: [
                    {
                      input: 'averageRate',
                      key: '',
                      value: '26000',
                      savedOn: '2026-01-10',
                    },
                  ],
                  savedOn: '2026-01-10',
                  replacedOn: null,
                  earlier: [],
                },
              },
            }
          : formOf(B02DN, cash, {
              translation: {
                from: 'USD',
                to: 'VND',
                header: 'synthetic',
                rates: 'synthetic',
                input: { averageRate: '26000' },
              },
            }),
    },
    async (p, comeBack) => {
      t.match(p.text('form-lines'), /10,000,000/);
      await fire(p.one('vnd-change'), 'onClick');
      const field = () => p.one('vnd-input-averageRate|');
      await fire(field(), 'onInput', { target: { value: '25999' } });
      cash = '17000000.00';
      const node = field();
      await comeBack();
      t.equal(field()?.props.value, '25999', 'what was typed');
      t.equal(field(), node, 'in the same field');
      await fire(p.one('vnd-rates-cancel'), 'onClick');
      t.match(p.text('form-lines'), /17,000,000/, 'the figures of now');
    }
  );
  t.end();
});

/* ---- the CIT return ---- */

const expenses = {
  chart: {
    accounts: ['635', '811', '6422'].map((accountNumber) => ({
      name: `Account ${accountNumber}`,
      accountNumber,
      level: 1,
    })),
  },
};
/** A server that keeps the choices: the return is worked out from them. */
async function citServer() {
  const s = await import('../gallery/sample/citReturn');
  const saved: Any = {};
  const saves: Any[] = [];
  const wait: { save?: Promise<Any>; choices: Any[] } = { choices: [] };
  let returns = 0;
  const api = {
    view: async (_: string, name: string, q: Any) => {
      if (name === 'accounts')
        return q.rootType === 'Income' ? { chart: { accounts: [] } } : expenses;
      if (name === 'cit-return-choices') {
        const answer = {
          citReturnChoices: JSON.parse(JSON.stringify(saved)),
          cooperativeRevenueMethodAttested: false,
        };
        await wait.choices.shift();
        return answer;
      }
      if (name !== 'cit-return') return {};
      returns++;
      return {
        citReturn: {
          ...s.CIT_RETURN_PAYABLE,
          interestCap: saved.interestAccounts?.value.length
            ? s.INTEREST_CAP_OVER
            : s.INTEREST_CAP_PROMPT,
        },
      };
    },
    booksChanged: async () => ({ booksCheck: null }),
    setApprovalSettings: async (_token: string, body: Any) => {
      await wait.save;
      saves.push(body.citReturnChoices);
      const { year: _year, ...choices } = body.citReturnChoices;
      for (const [k, value] of Object.entries(choices))
        saved[k] = value === null ? null : { value, actionId: 'APA-0001' };
      return {
        settings: {},
        citReturnChoicesRequest: { changed: true, actionId: 'APA-0001' },
      };
    },
  };
  return { api, saved, saves, wait, returns: () => returns };
}
const openCit = async (route: string, api: Any) => {
  const p = await mountPage(page('CitReturn.vue'), {
    route,
    mocks: common(api),
  });
  await settle(12);
  return p;
};
type Cit = Awaited<ReturnType<typeof openCit>>;
const tick = (p: Cit, list: string, code: string, on = true) => {
  const label = allNodes(p.one(`cit-return-${list}`)!).find(
    (n) => n.props['data-code'] === code
  );
  return fire(boxes(label ?? null)[0], 'onChange', { target: { checked: on } });
};
const isTicked = (p: Cit, list: string, code: string) =>
  ticked(
    allNodes(p.one(`cit-return-${list}`)!).find(
      (n) => n.props['data-code'] === code
    ) ?? null
  )[0];

/** With no year in the address: last year, never before the form's first, 2026. */
const openingYear = async () => {
  const { today } = await import('../src/lib/format');
  return String(Math.max(2026, Number(today().slice(0, 4)) - 1));
};

for (const [route, how] of [
  ['/cit-return', 'no year in the address'],
  ['/cit-return?year=2026', 'the year in the address'],
])
  test(`the CIT return, ${how}: what was just saved is what it shows`, async (t) => {
    signedIn();
    const c = await citServer();
    const p = await openCit(route, c.api);
    const year = route.includes('year=') ? '2026' : await openingYear();
    try {
      t.ok(p.one('cit-return-cap-prompt'), 'it asks for the accounts');
      const n = c.returns();
      await tick(p, 'interestAccounts', '635');
      await fire(p.one('cit-return-show'), 'onClick');
      t.deepEqual(c.saved.interestAccounts.value, ['635']);
      t.equal(p.route().query.year, year);
      t.equal(c.returns() - n, 1, 'read once more');
      t.notOk(p.one('cit-return-cap-prompt'), 'and asks no more');
      t.ok(isTicked(p, 'interestAccounts', '635'));
      const again = c.returns();
      await p.push(`/cit-return?year=${year}`);
      t.equal(c.returns(), again, 'the same address again: no read');
    } finally {
      p.unmount();
    }
    t.end();
  });

test('the CIT return: a tick made while it saves stays; a link’s own values still come', async (t) => {
  signedIn();
  const c = await citServer();
  const hold = later<Any>();
  c.wait.save = hold.answer;
  const p = await openCit('/cit-return', c.api);
  try {
    await tick(p, 'interestAccounts', '635');
    await fire(p.one('cit-return-show'), 'onClick');
    await tick(p, 'accounts', '811');
    hold.give(null);
    await settle(20);
    t.deepEqual(
      [c.saved.interestAccounts.value, c.saved.nonDeductibleAccounts],
      [['635'], undefined],
      'saved: what was there when it was pressed'
    );
    t.ok(isTicked(p, 'accounts', '811'), 'the later tick is still there');
    await fire(p.one('cit-return-show'), 'onClick');
    t.deepEqual(
      c.saved.nonDeductibleAccounts.value,
      ['811'],
      'and can be saved'
    );
    await tick(p, 'accounts', '6422');
    await p.push('/cit-return?year=2026&rate=15');
    await settle(12);
    t.notOk(isTicked(p, 'accounts', '6422'), 'another link fills the form');
  } finally {
    p.unmount();
  }
  t.end();
});

test('the CIT return: choices read before a save and answered after it don’t come back', async (t) => {
  signedIn();
  const c = await citServer();
  const p = await openCit('/cit-return', c.api);
  try {
    const late = later<Any>();
    c.wait.choices = [late.answer];
    await fire(p.one('cit-true-up-amount'), 'onInput', {
      target: { value: '5000000' },
    });
    await fire(p.one('cit-true-up-form'), 'onSubmit', {
      preventDefault() {},
    });
    t.equal(c.saved.yearEndTrueUp.value, '5000000', 'its choices are read');
    await tick(p, 'interestAccounts', '635');
    await fire(p.one('cit-return-show'), 'onClick');
    late.give(null);
    await settle(20);
    t.ok(isTicked(p, 'interestAccounts', '635'));
    t.notOk(p.one('cit-return-cap-prompt'));
    const n = c.saves.length;
    await fire(p.one('cit-return-show'), 'onClick');
    t.equal(c.saves.length, n, 'the page knows that it is saved');
  } finally {
    p.unmount();
  }
  t.end();
});

/** 2026 with a rate of 17 %, 2027 with 15 %; each reading of choices waits. */
async function twoYears() {
  const c = await citServer();
  const rates: Any = { 2026: '17', 2027: '15' };
  const inQ1: Any = { 2026: '9000000', 2027: '4000000' };
  const waits: { year: string; give: () => void }[] = [];
  let held = false;
  const { view } = c.api;
  c.api.view = async (token: string, name: string, q: Any) => {
    if (name !== 'cit-return-choices') return view(token, name, q);
    const [rate, prior] = [rates[q.year], inQ1[q.year]];
    if (held)
      await new Promise<void>((give) => waits.push({ year: q.year, give }));
    return {
      citReturnChoices: {
        rate: rate ? { value: rate, actionId: 'APA-1' } : null,
        priorYearInQ1: prior ? { value: prior, actionId: 'APA-1' } : null,
      },
      cooperativeRevenueMethodAttested: false,
    };
  };
  const p = await openCit('/cit-return?year=2026', c.api);
  const input = (field: string) =>
    allNodes(p.root).find((n) => n.props.id === `cit-return-${field}`) ?? null;
  return {
    ...c,
    p,
    waits,
    hold: () => (held = true),
    rate: () => input('rate')?.props.value,
    inQ1: () => input('priorYearInQ1')?.props.value,
    type: (v: string) =>
      fire(input('rate'), 'onInput', { target: { value: v } }),
    pick: (v: string) =>
      fire(input('year'), 'onChange', { target: { value: v } }),
    show: () => fire(p.one('cit-return-show'), 'onClick'),
  };
}

for (const order of ['first to last', 'last to first'])
  test(`the CIT return: Show right after another year is picked saves nothing of the old one (${order})`, async (t) => {
    signedIn();
    const c = await twoYears();
    try {
      t.equal(c.rate(), '17');
      c.hold();
      await c.pick('2027');
      await c.show();
      await c.show();
      for (let n = 0; n < 9 && c.waits.length; n++) {
        const at = order === 'first to last' ? 0 : c.waits.length - 1;
        c.waits.splice(at, 1)[0].give();
        await settle(12);
      }
      t.deepEqual(c.saves, [], 'nothing was changed, so nothing is saved');
      t.equal(c.p.route().query.year, '2027');
      t.equal(c.rate(), '15', 'the year’s own rate');
      t.equal(c.inQ1(), '4000000', 'and its own amount in the first quarter');
    } finally {
      c.p.unmount();
    }
    t.end();
  });

test('the CIT return: another year picked and the first one again: its own choices', async (t) => {
  signedIn();
  const c = await twoYears();
  try {
    c.hold();
    await c.pick('2027');
    await c.pick('2026');
    // 2026 answers first, 2027 after it
    for (let n = 0; n < 9 && c.waits.length; n++) {
      const at = c.waits.findIndex((w) => w.year === '2026');
      c.waits.splice(Math.max(at, 0), 1)[0].give();
      await settle(12);
    }
    t.deepEqual([c.rate(), c.inQ1()], ['17', '9000000'], 'not 2027’s');
  } finally {
    c.p.unmount();
  }
  t.end();
});

test('the CIT return: a rate typed before the year’s own came is kept, and saved once', async (t) => {
  signedIn();
  const c = await twoYears();
  try {
    c.hold();
    await c.pick('2027');
    await c.type('20');
    await c.show();
    await c.show();
    for (let n = 0; n < 9 && c.waits.length; n++) {
      c.waits.shift()?.give();
      await settle(12);
    }
    t.deepEqual(c.saves, [{ year: '2027', rate: '20' }]);
  } finally {
    c.p.unmount();
  }
  t.end();
});

test('the CIT return: Show with nothing changed reads it again, and a typed true-up stays', async (t) => {
  signedIn();
  const c = await citServer();
  c.saved.yearEndTrueUp = { value: '5000000', actionId: 'APA-1' };
  const p = await openCit('/cit-return', c.api);
  try {
    const amount = () => p.one('cit-true-up-amount');
    t.equal(amount()?.props.value, '5000000');
    let n = c.returns();
    await fire(p.one('cit-return-show'), 'onClick');
    t.equal(c.returns() - n, 1, 'read once more, at the first press');
    await fire(amount(), 'onInput', { target: { value: '7000000' } });
    await tick(p, 'interestAccounts', '635');
    n = c.returns();
    await fire(p.one('cit-return-show'), 'onClick');
    t.deepEqual(c.saved.interestAccounts.value, ['635']);
    t.equal(c.returns() - n, 1);
    t.equal(amount()?.props.value, '7000000', 'typed and not saved yet');
  } finally {
    p.unmount();
  }
  t.end();
});

test('the CIT return: a true-up saved in another tab comes once the choices are read again', async (t) => {
  signedIn();
  const c = await citServer();
  c.saved.yearEndTrueUp = { value: '5000000', actionId: 'APA-1' };
  const p = await openCit('/cit-return', c.api);
  try {
    c.saved.yearEndTrueUp = { value: '6000000', actionId: 'APA-2' };
    await tick(p, 'interestAccounts', '635');
    await fire(p.one('cit-return-show'), 'onClick');
    t.equal(p.one('cit-true-up-amount')?.props.value, '6000000');
  } finally {
    p.unmount();
  }
  t.end();
});

test('cleanup: signed out; the globals this spec added taken back', (t) =>
  takeBack(t, before, shared));
