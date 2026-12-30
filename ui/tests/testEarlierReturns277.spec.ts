/**
 * Issue 277, part 1b: the block on losses of earlier years on the corporate
 * income tax return's page: what it says in each state, the preview while the
 * owner types, what it asks before saving and what it sends. Every figure is
 * made up.
 */
import path from 'path';
import test from 'tape';
import { reactive } from 'vue';
import { earlierYears } from '../../agent-tools/earlierReturns';
import { earlierReturnsText } from '../../agent-tools/earlierReturnsEntry';
import { CIT_RETURN_PAYABLE } from '../gallery/sample/citReturn';
import * as build from '../src/lib/build';
import { citReturnCsv } from '../src/lib/citReturn';
import {
  checksOf,
  dongOf,
  EARLIER_QUESTIONS,
  inputOf,
  lossesFor,
  previewOf,
  resultOfTyped,
  typedOf,
  unreadOf,
} from '../src/lib/earlierReturns';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { allNodes, mountPage, settle, textOf } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const YEAR = 2026;

/** As the owner types it: 2021 −30m, 2022 +20m with 20m of 2021 taken off. */
const typed = () => {
  const e = typedOf(YEAR);
  const put = (year: number, c1: string, more: Any = {}) =>
    Object.assign(e.years.find((y) => y.year === year)!, {
      filed: 'filed',
      c1,
      ...more,
    });
  put(2021, '-30.000.000');
  put(2022, '20,000,000', { took: { '2021': '20 000 000' } });
  put(2023, '(50,000,000)');
  put(2024, '0');
  put(2025, '−40000000');
  for (const q of EARLIER_QUESTIONS) e.answers[q] = 'no';
  return e;
};

test('earlier returns: amounts as people write them', (t) => {
  for (const [written, read] of [
    ['-30,000,000', '-30000000'],
    ['−30.000.000', '-30000000'],
    ['(30 000 000)', '-30000000'],
    ['0', '0'],
    ['-0', '0'],
    ['30 triệu', null],
    ['', null],
    ['1.5', null],
  ] as const)
    t.equal(dongOf(written, true), read, `"${written}"`);
  t.equal(dongOf('-5'), null, 'no minus where there is none');
  t.end();
});

test('earlier returns: what is sent is what the server stores', (t) => {
  const e = typed();
  t.deepEqual(unreadOf(e), []);
  t.deepEqual(lossesFor(e, e.years[1]), ['2021', 'older']);
  t.deepEqual(lossesFor(e, e.years[3]), [], 'none without a profit');
  const input = inputOf(e);
  const text = earlierReturnsText(YEAR, input);
  t.deepEqual(
    inputOf(typedOf(YEAR, JSON.parse(text))),
    input,
    'there and back'
  );
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const back = typedOf(YEAR, JSON.parse(text), lang);
    t.deepEqual(inputOf(back), input, `${lang}: also in groups of three`);
    t.match(back.years[0].c1, /^\D30\D000\D000$/, back.years[0].c1);
  }
  // A loss that is a profit now takes what was typed for it along.
  e.years[0].c1 = '5';
  t.deepEqual(
    inputOf(e).returns.find((r) => r.year === '2022')?.took,
    [],
    'nothing is taken off a loss that is gone'
  );
  t.end();
});

test('earlier returns: the preview and the checks', (t) => {
  const e = typed();
  const full = previewOf(YEAR, '60000000.00', e);
  t.deepEqual(
    [full.taken, full.stops, full.open],
    ['60000000', [], { years: [], questions: [] }]
  );
  t.deepEqual(
    full.lines.map((l) => [l.year, l.before, l.now, l.left, l.ends]),
    [
      [2021, '20000000', '10000000', '0', '0'],
      [2023, '0', '50000000', '0', '0'],
      [2025, '0', '0', '40000000', '0'],
    ]
  );
  t.deepEqual(checksOf(e), [
    { kind: 'together', year: 2022, total: '20000000' },
  ]);
  e.years[1].took['2021'] = '40000000';
  e.years[1].c1 = '45000000';
  t.deepEqual(checksOf(e), [
    {
      ...{ kind: 'overLoss', year: 2022, of: '2021' },
      ...{ took: '40000000', loss: '30000000' },
    },
    { kind: 'together', year: 2022, total: '40000000' },
  ]);
  t.equal(previewOf(YEAR, '60000000', e).taken, '0', 'and nothing taken off');

  const blank = previewOf(YEAR, '60000000', typedOf(YEAR));
  t.deepEqual(blank.stops, [], 'an empty form names no reason yet');
  t.deepEqual(blank.open, {
    years: earlierYears(YEAR),
    questions: [...EARLIER_QUESTIONS],
  });
  const unknown = typed();
  unknown.years[2].filed = 'unknown';
  unknown.answers.abroad = 'unknown';
  t.deepEqual(
    previewOf(YEAR, '60000000', unknown).stops.map((s) => s.why),
    ['missing', 'question'],
    '"I don’t know" is a reason'
  );
  e.years[0].c2 = '10000000';
  t.equal(resultOfTyped(e.years[0]), '-40000000', 'after exempt income');
  t.end();
});

const BLOCK = path.resolve(__dirname, '../src/components/EarlierReturns.vue');
let before: GlobalsBefore | null = null;
let shared: typeof import('../src/lib/session') | null = null;
function ses() {
  if (!shared) {
    before = globalsNow();
    const g = globalThis as Any;
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    if (!('window' in g))
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
const sent: Any[] = [];
let refusal: Error | null = null;
async function show(ret: Any, o: Any = {}) {
  const s = ses();
  s.signIn('synthetic-owner-key', 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, { lang: o.lang ?? 'en' });
  sent.length = 0;
  let reloads = 0;
  const page = await mountPage(BLOCK, {
    props: {
      ret: o.ret ?? {
        ...CIT_RETURN_PAYABLE,
        year: YEAR,
        loss: null,
        indicators: [{ id: 'C1', label: '', value: '60000000.00' }],
        ...ret,
      },
      owner: o.owner ?? true,
      typed: o.typed,
      onSaved: () => reloads++,
    },
    mocks: {
      'lib/useApi': {
        api: {
          setApprovalSettings: async (_t: string, body: Any) => {
            sent.push(body);
            if (refusal) throw refusal;
            return {};
          },
        },
        token: () => 'synthetic-owner-key',
        handleError: (e: Error) => e.message,
      },
    },
  } as Any);
  const words = () => textOf(page.root).replace(/\s+/g, ' ');
  const has = (id: string) =>
    allNodes(page.root).some((n) => n.props['data-test'] === id);
  const submit = async () => {
    const form = allNodes(page.root).find(
      (n) => n.props['data-test'] === 'earlier-returns-form'
    );
    (form!.props.onSubmit as (e: unknown) => void)({
      preventDefault: () => undefined,
    });
    await settle();
  };
  return { page, words, has, submit, reloads: () => reloads };
}
const saved = (more: Any = {}) => ({
  earlierReturns: {
    entry: inputOf(typed()),
    savedOn: '2027-02-10',
    savedBy: 'Sample Owner',
    taken: '60000000.00',
    lines: previewOf(YEAR, '60000000', typed()).lines,
    stops: [],
    ...more,
  },
});

test('earlier returns: each state says its own', async (t) => {
  const first = await show({});
  t.ok(first.words().includes('Did an earlier return show a loss?'));
  t.ok(
    first.has('earlier-returns-enter') && !first.has('earlier-returns-form')
  );
  await first.page.click('earlier-returns-enter');
  await settle();
  t.ok(first.has('earlier-returns-form'), 'the button opens the form');
  t.ok(first.words().includes('Preview — not saved'));
  await first.page.click('earlier-returns-cancel');
  await settle();
  t.notOk(first.has('earlier-returns-form'), 'Cancel closes it');
  t.equal(sent.length, 0, 'and nothing is sent');
  first.page.unmount();

  const kept = await show(saved());
  t.ok(
    /60,000,000 đồng of earlier losses is taken off this year/.test(
      kept.words()
    ),
    'saved: what is taken off'
  );
  t.ok(kept.has('earlier-losses-table') && /Sample Owner/.test(kept.words()));
  kept.page.unmount();

  const stopped = await show(
    saved({
      taken: null,
      lines: [],
      stops: [{ why: 'tookLess', year: 2022, amount: '15000000.00' }],
    })
  );
  t.ok(
    /Nothing is taken off yet.*2022 return could have taken off 15,000,000 đồng more/.test(
      stopped.words()
    ),
    'saved: why nothing'
  );
  stopped.page.unmount();

  const loss = await show({ loss: '10000000.00', ...saved() });
  t.ok(loss.has('earlier-returns-loss-year'), 'a loss this year');
  t.notOk(loss.has('earlier-returns-enter'), 'has no button');
  t.ok(loss.has('earlier-returns-entry'), 'and shows the entry');
  t.notOk(loss.has('earlier-losses-table'), 'without a table');
  loss.page.unmount();

  const other = await show(saved(), { owner: false });
  t.notOk(other.has('earlier-returns-enter'), 'somebody else has no button');
  t.ok(other.has('earlier-returns-not-owner'));
  other.page.unmount();
  t.end();
});

test('earlier returns: Save asks first, then sends once', async (t) => {
  const s = await show({}, { typed: typed() });
  await s.submit();
  t.equal(sent.length, 0, 'asked first');
  t.ok(
    /Together that is 20,000,000\. Is that \[C3a\] of the return for 2022\?/.test(
      s.words()
    ) && s.words().includes('Yes, save it as filed'),
    'in words'
  );
  await s.submit();
  t.equal(sent.length, 1);
  t.deepEqual(sent[0].citReturnChoices, {
    year: '2026',
    earlierReturns: inputOf(typed()),
  });
  t.equal(sent[0].approverKind, 'human');
  t.equal(s.reloads(), 1, 'the return is read again');
  t.notOk(s.has('earlier-returns-form'), 'and the form is closed');
  s.page.unmount();

  const bad = typed();
  bad.years[0].c1 = '30 triệu';
  const b = await show({}, { typed: bad });
  await b.submit();
  t.equal(sent.length, 0, 'what isn’t a number isn’t sent');
  t.ok(b.words().includes('Enter an amount in whole đồng, with a minus'));
  b.page.unmount();

  refusal = new Error('Not saved: no connection');
  const plain = typed();
  plain.years[1].took = {};
  const r = await show({}, { typed: plain });
  await r.submit();
  t.equal(sent.length, 1, 'without a check it is sent at once');
  t.ok(r.words().includes('Not saved: no connection'), 'a refusal is shown');
  t.ok(r.has('earlier-returns-form'), 'and what was typed stays');
  refusal = null;
  r.page.unmount();
  t.end();
});

test('earlier returns: a change after the question is asked about again', async (t) => {
  const e = reactive(typed());
  const s = await show({}, { typed: e });
  await s.submit();
  t.ok(s.words().includes('Yes, save it as filed'), 'the case: asked');
  e.years[1].took['2021'] = '19000000';
  await settle();
  t.notOk(s.words().includes('Yes, save it as filed'), 'typed on: not asked');
  await s.submit();
  t.equal(sent.length, 0, 'so Save asks again');
  t.ok(
    s.words().includes('Together that is 19,000,000'),
    'about what is typed'
  );
  await s.submit();
  t.equal(sent.length, 1, 'and then sends it');
  s.page.unmount();
  t.end();
});

test('earlier returns: the form is one year’s, and the owner’s', async (t) => {
  const ret = reactive({
    ...{ ...CIT_RETURN_PAYABLE, year: YEAR as number, loss: null },
    indicators: [{ id: 'C1', label: '', value: '60000000.00' }],
  });
  const s = await show({}, { typed: typed(), ret });
  t.ok(s.has('earlier-returns-form'), 'the case: open for 2026');
  ret.year = YEAR + 1;
  await settle();
  t.notOk(s.has('earlier-returns-form'), 'another year: closed');
  s.page.unmount();

  const other = await show({}, { typed: typed(), owner: false });
  t.notOk(other.has('earlier-returns-form'), 'somebody else sees no form');
  t.notOk(other.has('earlier-returns-save'));
  other.page.unmount();
  t.end();
});

test('earlier returns: after Save the page reads the return again', async (t) => {
  const s = ses();
  s.signIn('synthetic-owner-key', 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang: 'en',
    company: { id: 'sample', name: 'Sample', currency: 'VND' },
    companyView: { companyName: 'Sample', currency: 'VND', country: 'Vietnam' },
  });
  let [reads, isSaved] = [0, false];
  const answers: Any = {
    'cit-return-choices': () => ({
      citReturnChoices: null,
      cooperativeRevenueMethodAttested: false,
    }),
    'cit-return': () => {
      reads++;
      const taken = isSaved ? '60000000.00' : '1000000.00';
      return {
        citReturn: {
          ...{ ...CIT_RETURN_PAYABLE, year: YEAR, loss: null },
          ...saved({ taken }),
        },
      };
    },
    accounts: () => ({ chart: { accounts: [] } }),
  };
  const page = await mountPage(
    path.resolve(__dirname, '../src/pages/CitReturn.vue'),
    {
      route: `/cit-return?year=${YEAR}`,
      mocks: {
        'lib/build': { ...build, checkBuild: async () => false },
        'lib/useApi': {
          api: {
            view: async (_t: string, name: string) => answers[name]?.() ?? {},
            setApprovalSettings: async () => {
              isSaved = true;
              return {};
            },
          },
          token: () => 'synthetic-owner-key',
          handleError: (e: Error) => e.message,
        },
      },
    }
  );
  await settle(8);
  t.ok(page.text('earlier-returns-taken').startsWith('1,000,000'), 'before');
  const first = reads;
  await page.click('earlier-returns-enter');
  await settle();
  for (let k = 0; k < 2; k++) {
    const form = page.one('earlier-returns-form');
    (form?.props.onSubmit as Any)?.({ preventDefault: () => undefined });
    await settle(8);
  }
  t.ok(isSaved, 'the case: saved');
  t.equal(reads, first + 1, 'read once more');
  t.ok(page.text('earlier-returns-taken').startsWith('60,000,000'), 'after');
  page.unmount();
  t.end();
});

test('earlier returns: words in each language, and the CSV', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const s = await show(saved(), { typed: typed(), lang });
    t.notOk(/earlierReturns\.|\{\w+\}/.test(s.words()), `${lang}: no bare key`);
    t.ok(
      s.words().includes(translate(lang, 'earlierReturns.preview')),
      `${lang}: the preview is marked`
    );
    s.page.unmount();
  }
  const csv = citReturnCsv({ ...CIT_RETURN_PAYABLE, ...saved() } as Any);
  t.ok(/^03-2,loss,before,now,left,lastYear\r$/m.test(csv), 'its own part');
  t.ok(/^2021,30000000,20000000,10000000,0,2026\r$/m.test(csv), 'by the line');
  t.notOk(citReturnCsv(CIT_RETURN_PAYABLE).includes('03-2,loss'), 'else none');
  t.end();
});

test('earlier returns: put back what the page needed', (t) => {
  takeBack(t, before, shared);
});
