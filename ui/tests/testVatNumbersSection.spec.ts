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
  NUMBERS_PREVIEW_MORE,
  NUMBERS_TWO,
  OUTPUT,
} from '../gallery/sample/vatNumbers';
import type { Lang } from '../src/lib/i18n';
import { monthsOf, periodsBefore } from '../src/lib/vatNumbers';
import type { VatNumbersPage } from '../src/lib/vatNumbers';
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
async function show(
  page: VatNumbersPage,
  o: { owner?: boolean; lang?: Lang } = {}
) {
  const s = ses();
  s.signIn('synthetic-owner-key', 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, { lang: o.lang ?? 'en' });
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
  t.doesNotMatch(said(root, 'vat-numbers-look-1331'), /Is all of this VAT/);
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
  form = NUMBERS_FORM_AUGUST;
  await pick(root, 'vat-numbers-period', '2026-08');
  await submit(root, 'vat-numbers-last');
  t.ok(
    all(root, 'vat-filed-line').some((n) => n.props['data-line'] === '22'),
    'its [22] is asked too'
  );
  await click(root, 'vat-filed-cancel');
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
  t.match(
    said(root, 'vat-numbers-not-deducted'),
    /2 of these bills.*1[.,]000[.,]000.*PINV-1003/
  );
  const usual = await show(NUMBERS);
  await toCheck(usual.root);
  for (const name of ['replaces', 'liability', 'not-deducted'])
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

test('issue 419 ui: taken back', async (t) => {
  const { root } = await show(NUMBERS_GIVEN);
  t.equal(all(root, 'vat-numbers-start').length, 0, 'none is missing');
  await click(root, 'vat-numbers-take-back');
  t.deepEqual(asked[1], { numbers: BOTH, takeBack: true });
  t.match(said(root, 'vat-numbers-chosen'), /loses the number 33311/);
  t.match(said(root, 'vat-numbers-record-stays'), /stay recorded/);
  await click(root, 'vat-numbers-save');
  t.deepEqual(sent[0]?.vatNumbers, {
    numbers: BOTH,
    takeBack: true,
    state: NUMBERS_PREVIEW.state,
  });
  t.end();
});

test('issue 419 ui: put back what the page needed', (t) => {
  takeBack(t, before, shared);
});
