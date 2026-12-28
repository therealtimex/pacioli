/**
 * Issue 419: the card on the VAT return's page that gives an account its
 * number, on synthetic answers (ui/gallery/sample/vatNumbers.ts), the server
 * mocked: what it asks, what it shows before the yes, and what it sends.
 */
import path from 'path';
import test from 'tape';
import {
  INPUT,
  NUMBERS,
  NUMBERS_BOTH,
  NUMBERS_FORM_AUGUST,
  NUMBERS_FORM_JUNE,
  NUMBERS_GIVEN,
  NUMBERS_NO_METHOD,
  NUMBERS_PREVIEW,
  NUMBERS_PREVIEW_EARLY,
  NUMBERS_PREVIEW_MORE,
  NUMBERS_TWO,
  OUTPUT,
} from '../gallery/sample/vatNumbers';
import { VAT_RETURN_OCTOBER } from '../gallery/sample/vatReturn';
import type { Lang } from '../src/lib/i18n';
import { monthsOf, periodsBefore } from '../src/lib/vatNumbers';
import type { VatNumbersPage } from '../src/lib/vatNumbers';
import { vatReturnCsv } from '../src/lib/vatReturn';
import type { VatReturn } from '../src/lib/vatReturn';
import { fileNotices } from '../src/lib/vatReturnNotices';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const SECTION = path.resolve(
  __dirname,
  '../src/components/VatNumbersSection.vue'
);
const SHEET = path.resolve(__dirname, '../src/components/VatReturnSheet.vue');
const BOTH = [
  { number: '33311', account: OUTPUT.account },
  { number: '1331', account: INPUT.account },
];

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

const refusal = (reason: string, more: Any = {}) =>
  Object.assign(new Error(reason), { details: { reason, ...more } });
/** What was asked and saved; the answers can be changed by a test. */
let asked: Any[] = [];
let sent: Any[] = [];
let form: Any = NUMBERS_FORM_JUNE;
let preview: Any = NUMBERS_PREVIEW;
let save: () => unknown = () => ({ changed: true });
let page: VatNumbersPage = NUMBERS;
async function show(
  first: VatNumbersPage,
  o: { owner?: boolean; lang?: Lang } = {}
) {
  const s = ses();
  s.signIn('synthetic-owner-key', 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, { lang: o.lang ?? 'en' });
  page = first;
  asked = [];
  sent = [];
  form = NUMBERS_FORM_JUNE;
  preview = NUMBERS_PREVIEW;
  save = () => ({ changed: true });
  let reloads = 0;
  const said = (out: unknown) => {
    if (out instanceof Error) throw out;
    return out;
  };
  const root = (await mountPage(SECTION, {
    props: {
      owner: o.owner ?? true,
      reload: async () => {
        reloads++;
      },
    },
    mocks: {
      'lib/useApi': {
        api: {
          vatNumbers: async (_t: string, choice?: Any) => {
            asked.push(choice ?? null);
            if (!choice) return { settings: { vatNumbers: page } };
            return {
              settings: choice.lastPeriod
                ? { vatNumbersFiled: said(form) }
                : { vatNumbersPreview: said(preview) },
            };
          },
          setApprovalSettings: async (_t: string, body: Any) => {
            sent.push(body);
            return said(save());
          },
        },
        token: () => 'synthetic-owner-key',
        handleError: (e: Error) => `as it comes: ${e.message}`,
      },
    },
  })) as Any;
  await settle(6);
  return { root: (root.root ?? root) as TestNode, reloads: () => reloads };
}
const all = (root: TestNode, name: string) =>
  allNodes(root).filter((n) => n.props?.['data-test'] === name);
const flat = (n?: TestNode) => (n ? textOf(n).replace(/\s+/g, ' ').trim() : '');
const said = (root: TestNode, name: string) => flat(all(root, name)[0]);
async function fire(n: TestNode | undefined, event: string, e: Any = {}) {
  if (!n) throw new Error(`no node for ${event}`);
  const f = n.props[event] as Any;
  for (const one of Array.isArray(f) ? f : [f])
    await one({ preventDefault() {}, stopPropagation() {}, ...e });
  await settle(6);
}
const click = (root: TestNode, name: string) =>
  fire(all(root, name)[0], 'onClick');
const submit = (root: TestNode, name: string) =>
  fire(all(root, name)[0], 'onSubmit');
const pick = (root: TestNode, name: string, value: string) =>
  fire(all(root, name)[0], 'onChange', { target: { value } });
const toLast = async (root: TestNode) => {
  await click(root, 'vat-numbers-start');
  await submit(root, 'vat-numbers-accounts');
};
const toCheck = async (root: TestNode) => {
  await toLast(root);
  await pick(root, 'vat-numbers-last-unknown', 'unknown');
  await submit(root, 'vat-numbers-last');
};

test('issue 419 ui: periods and months', (t) => {
  t.deepEqual(periodsBefore('2026-02-10', 'monthly', 3), [
    '2026-01',
    '2025-12',
    '2025-11',
  ]);
  t.deepEqual(periodsBefore('2026-05-10', 'quarterly', 3), [
    '2026-Q1',
    '2025-Q4',
    '2025-Q3',
  ]);
  t.deepEqual(
    monthsOf([OUTPUT, INPUT]).map((m) => [
      m.month,
      Number(m.sales),
      Number(m.purchases),
    ]),
    [
      ['2026-07', 20_000_000, 0],
      ['2026-08', 20_000_000, 7_000_000],
      ['2026-09', 20_000_000, 0],
    ]
  );
  t.end();
});

test('issue 419 ui: from the accounts to the yes, with the last return', async (t) => {
  const { root, reloads } = await show(NUMBERS);
  await click(root, 'vat-numbers-start');
  t.match(said(root, 'vat-numbers-look-33311'), /12 posted sales/);
  t.match(said(root, 'vat-numbers-look-33311'), /2025: 1 document/);
  t.match(said(root, 'vat-numbers-look-33311'), /Is all of this VAT\?/);
  t.match(
    said(root, 'vat-numbers-look-1331'),
    /Is all of this VAT, and not another tax/,
    'asked without other amounts too'
  );
  await submit(root, 'vat-numbers-accounts');
  await submit(root, 'vat-numbers-last');
  t.match(said(root, 'vat-numbers-last'), /Choose one of these/);
  await pick(root, 'vat-numbers-last-filed', 'filed');
  await submit(root, 'vat-numbers-last');
  t.match(said(root, 'vat-numbers-last'), /Choose the period/);
  t.equal(asked.length, 1, 'nothing asked of the server yet');
  await pick(root, 'vat-numbers-period', '2026-06');
  await submit(root, 'vat-numbers-last');
  t.deepEqual(asked[1], { numbers: BOTH, lastPeriod: '2026-06' });
  t.match(said(root, 'vat-numbers-form-period'), /June 2026/);
  await fire(all(root, 'vat-filed-day')[0], 'onInput', {
    target: { value: '2026-07-18' },
  });
  await fire(all(root, 'vat-filed-figure')[0], 'onInput', {
    target: { value: '5.000.000' },
  });
  await submit(root, 'vat-filed-form');
  t.equal(sent.length, 0, 'the form itself saves nothing');
  const lastReturn = {
    period: '2026-06',
    kind: 'first',
    filedOn: '2026-07-18',
    figures: { '43': '5000000' },
  };
  t.deepEqual(asked[2], { numbers: BOTH, lastReturn });
  t.match(said(root, 'vat-numbers-chosen'), /gets the number 33311.*1331/);
  t.match(said(root, 'vat-numbers-return'), /June 2026.*5[.,]000[.,]000/);
  t.match(said(root, 'vat-numbers-filed-months'), /interest runs for each day/);
  t.match(
    said(root, 'vat-numbers-older-version'),
    new RegExp(
      `only Pacioli v${NUMBERS_PREVIEW.needs} or later.*copy its whole data folder`
    ),
    'before the yes'
  );
  t.match(said(root, 'vat-numbers-months'), /August 2026.*7[.,]000[.,]000/);
  await click(root, 'vat-numbers-save');
  t.deepEqual(
    [sent[0]?.vatNumbers, sent[0]?.approverKind],
    [{ numbers: BOTH, lastReturn, state: NUMBERS_PREVIEW.state }, 'human'],
    'the yes for what was shown'
  );
  t.equal(reloads(), 1, 'the return is read again');
  t.match(said(root, 'vat-numbers-status'), /Nothing was posted/);
  t.end();
});

test('issue 419 ui: a return since July 2026, and the other answers', async (t) => {
  const { root } = await show(NUMBERS);
  await toLast(root);
  await pick(root, 'vat-numbers-last-filed', 'filed');
  const none24a = { '24a': false, '37': null, '38': null };
  form = {
    ...NUMBERS_FORM_AUGUST,
    // As the server gives it: nothing in the books that [38] can be for.
    now: { ...NUMBERS_FORM_AUGUST.now, asks: none24a, canBe: [] },
  };
  await pick(root, 'vat-numbers-period', '2026-08');
  await submit(root, 'vat-numbers-last');
  t.ok(
    all(root, 'vat-filed-line').some((n) => n.props['data-line'] === '22'),
    'its [22] is asked too'
  );
  // What its [38] was for is asked here as well, and goes with the return.
  const figure = (line: string, value: string) => {
    const at = all(root, 'vat-filed-line').find(
      (n) => n.props['data-line'] === line
    );
    return fire(at && all(at, 'vat-filed-figure')[0], 'onInput', {
      target: { value },
    });
  };
  await fire(all(root, 'vat-filed-day')[0], 'onInput', {
    target: { value: '2026-09-18' },
  });
  for (const [line, value] of [
    ['22', '0'],
    ['40', '0'],
    ['43', '7.000.000'],
  ])
    await figure(line, value);
  await fire(all(root, 'vat-filed-has-earlier')[0], 'onChange', {
    target: { checked: true },
  });
  await figure('38', '5.000.000');
  await figure('37', '0');
  const before = asked.length;
  await submit(root, 'vat-filed-form');
  t.equal(asked.length, before, 'not without an answer');
  t.equal(all(root, 'vat-filed-for-missing').length, 1, 'and says so');
  await fire(all(root, 'vat-filed-for-unknown')[0], 'onChange', {
    target: { checked: true },
  });
  await submit(root, 'vat-filed-form');
  t.deepEqual(asked[asked.length - 1].lastReturn?.answers, { '38': null });
  await click(root, 'vat-numbers-back');
  t.equal(all(root, 'vat-numbers-last').length, 1, 'back to the question');
  form = { ...NUMBERS_FORM_JUNE, record: { filedOn: '2026-07-18' } };
  await submit(root, 'vat-numbers-last');
  t.match(said(root, 'vat-numbers-recorded'), /recorded already/);
  await click(root, 'vat-numbers-next');
  t.deepEqual(asked[asked.length - 1], { numbers: BOTH }, 'nothing with it');

  const none = await show(NUMBERS);
  await toLast(none.root);
  await pick(none.root, 'vat-numbers-last-none', 'none');
  await pick(none.root, 'vat-numbers-period', '2026-07');
  await submit(none.root, 'vat-numbers-last');
  t.deepEqual(asked[1], { numbers: BOTH, firstReturn: '2026-07' });
  t.match(said(none.root, 'vat-numbers-return'), /\[22\] is 0/);
  t.equal(all(none.root, 'vat-numbers-before-first').length, 0, 'none before');
  const early = await show(NUMBERS);
  preview = NUMBERS_PREVIEW_EARLY;
  await toLast(early.root);
  await pick(early.root, 'vat-numbers-last-none', 'none');
  await pick(early.root, 'vat-numbers-period', '2026-07');
  await submit(early.root, 'vat-numbers-last');
  t.match(
    said(early.root, 'vat-numbers-before-first'),
    /July 2026 is your first.*40[.,]000[.,]000 đồng on sales, 7[.,]000[.,]000 đồng on/,
    'VAT before the first return is named before the yes'
  );
  preview = NUMBERS_PREVIEW;

  const unknown = await show(NUMBERS);
  await toCheck(unknown.root);
  t.deepEqual(asked[1], { numbers: BOTH });
  t.match(said(unknown.root, 'vat-numbers-return'), /stay empty/);
  t.end();
});

test('issue 419 ui: what else the check says', async (t) => {
  const { root } = await show(NUMBERS);
  preview = NUMBERS_PREVIEW_MORE;
  await toCheck(root);
  t.match(said(root, 'vat-numbers-replaces'), /so it is deleted/);
  t.match(said(root, 'vat-numbers-liability'), /negative liability/);
  t.ok(
    said(root, 'vat-numbers-same-code').includes(
      `1331 only in their names: 1331 - Old (sample). What is posted on them stays there. But from then on, 1331 alone means ${INPUT.account},`
    )
  );
  t.match(
    said(root, 'vat-numbers-not-deducted'),
    /2 of these bills.*1[.,]000[.,]000.*PINV-1003/
  );
  t.ok(
    said(root, 'vat-numbers-not-counted').includes(
      'also tax from posted sales or bills on: 1331 - Old (sample), VAT 8% (sample). Pacioli won’t count it as VAT,'
    )
  );
  const usual = await show(NUMBERS);
  await toCheck(usual.root);
  for (const name of [
    'replaces',
    'liability',
    'not-deducted',
    'same-code',
    'not-counted',
  ])
    t.equal(all(usual.root, `vat-numbers-${name}`).length, 0, `no ${name}`);
  t.end();
});

test('issue 419 ui: refused, and changed meanwhile', async (t) => {
  const { root, reloads } = await show(NUMBERS);
  preview = refusal('REQUEST_WAITS', { document: 'SINV-7', account: 'X' });
  await toCheck(root);
  t.match(said(root, 'vat-numbers-error'), /SINV-7 uses X and waits/);
  preview = refusal('SOMETHING');
  await submit(root, 'vat-numbers-last');
  t.match(said(root, 'vat-numbers-error'), /as it comes: SOMETHING/);
  preview = NUMBERS_PREVIEW;
  await submit(root, 'vat-numbers-last');
  t.equal(all(root, 'vat-numbers-error').length, 0, 'gone');
  save = () => refusal('STATE_CHANGED');
  preview = { ...NUMBERS_PREVIEW, state: 'b'.repeat(64) };
  await click(root, 'vat-numbers-save');
  t.match(said(root, 'vat-numbers-error'), /check it once more/);
  t.equal(reloads(), 0);
  save = () => ({ changed: true });
  await click(root, 'vat-numbers-save');
  t.equal(sent[1].vatNumbers.state, 'b'.repeat(64), 'for what is shown now');
  t.end();
});

test('issue 419 ui: given meanwhile in another window', async (t) => {
  const { root, reloads } = await show(NUMBERS);
  preview = NUMBERS_PREVIEW;
  await toCheck(root);
  t.equal(all(root, 'vat-numbers-into-cost').length, 0, 'it can deduct VAT');
  t.equal(all(root, 'vat-numbers-ask-again').length, 0);
  save = () => refusal('HAS_NUMBER');
  await click(root, 'vat-numbers-save');
  t.match(said(root, 'vat-numbers-error'), /changed meanwhile/);
  t.equal(all(root, 'vat-numbers-save').length, 0, 'back at the start');
  t.equal(reloads(), 1, 'and the return is read again');
  t.end();
});

test('issue 419 ui: a company that can’t deduct VAT', async (t) => {
  const { root } = await show(NUMBERS);
  preview = { ...NUMBERS_PREVIEW, intoCost: true, askAgain: ['P-1', 'P-2'] };
  await toCheck(root);
  t.ok(
    said(root, 'vat-numbers-into-cost').includes(
      `goes into its cost, and not on ${INPUT.account}.`
    )
  );
  t.match(said(root, 'vat-numbers-ask-again'), /approved again: P-1, P-2\./);
  preview = NUMBERS_PREVIEW;
  t.end();
});

test('issue 419 ui: who and which accounts', async (t) => {
  const two = await show(NUMBERS_TWO);
  await toLast(two.root);
  t.match(said(two.root, 'vat-numbers-accounts'), /Choose an account/);
  t.equal(all(two.root, 'vat-numbers-last').length, 0, 'not without it');
  const both = await show(NUMBERS_BOTH);
  t.match(said(both.root, 'vat-numbers-both'), /two new accounts/);
  t.equal(all(both.root, 'vat-numbers-start').length, 0);
  const method = await show(NUMBERS_NO_METHOD);
  t.match(said(method.root, 'vat-numbers-cannot'), /save your VAT method/);
  t.equal(all(method.root, 'vat-numbers-start').length, 0);
  const other = await show(NUMBERS, { owner: false });
  t.match(said(other.root, 'vat-numbers'), /The owner can give/);
  t.equal(asked.length, 0, 'nothing is asked for them');
  const abroad = await show({
    ...NUMBERS,
    cannot: { reason: 'NOT_VIETNAM', message: '' },
  });
  t.equal(all(abroad.root, 'vat-numbers').length, 0, 'not elsewhere');
  t.end();
});

test('issue 419 ui: on the direct method only the lists are promised', async (t) => {
  const usual = await show(NUMBERS);
  t.match(said(usual.root, 'vat-numbers-intro'), /lists and this return/);
  const direct = await show({ ...NUMBERS, direct: true });
  t.match(said(direct.root, 'vat-numbers-intro'), /the VAT lists can be made/);
  t.doesNotMatch(said(direct.root, 'vat-numbers-intro'), /return/);
  t.end();
});

test('issue 419 ui: what to compare is there after the yes', async (t) => {
  const { root } = await show(NUMBERS);
  t.match(
    said(root, 'vat-numbers-copy-first'),
    /Before you begin, stop Pacioli, copy its whole data folder/,
    'said before the first choice'
  );
  t.equal(all(root, 'vat-numbers-compare').length, 0, 'not without numbers');
  await toCheck(root);
  t.match(
    said(root, 'vat-numbers-filed-months'),
    /After this, open the return/
  );
  t.match(
    said(root, 'vat-numbers-filed-months'),
    /After this, compare them with the returns you filed/
  );
  const folds = () =>
    allNodes(all(root, 'vat-numbers-filed-months')[0]).filter(
      (n) => n.tag === 'details'
    );
  t.deepEqual(
    folds().map((n) => !!n.props.open),
    [false],
    'how is folded'
  );
  page = NUMBERS_GIVEN;
  await click(root, 'vat-numbers-save');
  const after = all(root, 'vat-numbers-compare')[0];
  t.ok(after?.props.open, 'open right after it');
  t.equal(folds().length, 0, 'nothing folded in it');
  const html = flat(root);
  t.ok(
    html.indexOf('Open the return for each period') <
      html.indexOf('Take the numbers back'),
    'before the way back'
  );
  t.match(flat(after), /Open the return for each period since July 2026/);
  t.match(flat(after), /interest runs for each day/);
  const later = await show(NUMBERS_GIVEN);
  t.notOk(
    all(later.root, 'vat-numbers-compare')[0]?.props.open,
    'closed later'
  );
  t.end();
});

test('issue 419 ui: taken back', async (t) => {
  const { root } = await show(NUMBERS_GIVEN);
  t.equal(all(root, 'vat-numbers-start').length, 0, 'none is missing');
  preview = {
    ...NUMBERS_PREVIEW,
    sameCodeInName: [{ number: '33311', accounts: ['33311 - Old (sample)'] }],
  };
  await click(root, 'vat-numbers-take-back');
  t.deepEqual(asked[1], { numbers: BOTH, takeBack: true });
  t.equal(all(root, 'vat-numbers-filed-months').length, 0, 'none to compare');
  t.equal(all(root, 'vat-numbers-older-version').length, 0);
  t.match(said(root, 'vat-numbers-chosen'), /loses the number 33311/);
  t.match(
    said(root, 'vat-numbers-same-code'),
    /33311 alone no longer means .*in their names: 33311 - Old/
  );
  t.match(said(root, 'vat-numbers-record-stays'), /stay recorded/);
  await click(root, 'vat-numbers-save');
  t.deepEqual(sent[0]?.vatNumbers, {
    numbers: BOTH,
    takeBack: true,
    state: NUMBERS_PREVIEW.state,
  });
  preview = NUMBERS_PREVIEW;
  t.end();
});

test('issue 419 ui: the return while [22] isn’t known, on the page and as a file', async (t) => {
  ses().session.lang = 'en';
  const empty = ['22', '40', '43'];
  const ret = {
    ...VAT_RETURN_OCTOBER,
    indicators: VAT_RETURN_OCTOBER.indicators.map((i) =>
      empty.includes(i.id) ? { ...i, value: null, source: 'not known' } : i
    ),
    notFilled: [
      { ids: empty, why: 'not known' },
      ...VAT_RETURN_OCTOBER.notFilled,
    ],
  } as unknown as VatReturn;
  const { t: words } = ses();
  const amount = (v: string) => v;
  const csv = vatReturnCsv(ret, fileNotices(ret, words, amount));
  const line = (id: string) =>
    csv.split('\r\n').find((l) => l.startsWith(`[${id}]`));
  for (const id of empty)
    t.match(line(id)!, /,,(secondary)?$/, `[${id}] empty`);
  t.doesNotMatch(line('23')!, /,,(secondary)?$/, '[23] as before');
  t.match(csv, /notice,.*\[22\], \[40\], \[43\] are empty/, 'with the reason');
  t.doesNotMatch(
    vatReturnCsv(
      VAT_RETURN_OCTOBER,
      fileNotices(VAT_RETURN_OCTOBER, words, amount)
    ),
    /notice,.*\[22\]/,
    'not in another company’s file'
  );
  const shown = async (r: VatReturn) => {
    const p = (await mountPage(SHEET, { props: { ret: r } })) as Any;
    await settle(6);
    const text = flat((p.root ?? p) as TestNode);
    p.unmount?.();
    return text.split('Not known yet').length - 1;
  };
  t.match(csv, /Record the return for the period before this one/);
  const direct = {
    ...ret,
    notFilled: ret.notFilled.map((n) =>
      n.ids[0] === '22' ? { ...n, nothingBefore: true } : n
    ),
  } as VatReturn;
  const other = vatReturnCsv(direct, fileNotices(direct, words, amount));
  t.match(other, /\[43\] are empty.*Ask your accountant for \[22\]/);
  t.doesNotMatch(other, /Record the return for the period before/);
  t.equal(await shown(direct), 3, 'on the page as well');
  t.equal(await shown(ret), 3, 'three lines say it');
  t.equal(await shown(VAT_RETURN_OCTOBER), 0, 'none in another return');
  t.end();
});

test('issue 419 ui: put back what the page needed', (t) => {
  takeBack(t, before, shared);
});
