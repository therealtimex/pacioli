/**
 * Issue 381: the part of the VAT return's page on passenger cars over 1.6
 * billion đồng, on synthetic bills (ui/gallery/sample/carLimit.ts), the server
 * mocked: what it shows, what it checks before saving, and what it sends.
 */
import path from 'path';
import test from 'tape';
import {
  CAR_37_BEFORE,
  CAR_37_ENTERED,
  CAR_37_TWICE,
  CAR_37_UNSAID,
  CAR_AGAIN,
  CAR_ANSWERED,
  CAR_ASKED,
  CAR_ENDED,
  CAR_LATE,
  CAR_NOTE,
  CAR_NO_LIMIT,
  CAR_OVER,
  CAR_OWED,
  CAR_SEVERAL,
  CAR_SPLIT,
} from '../gallery/sample/carLimit';
import type { CarLimitPage } from '../src/lib/carLimit';
import type { Lang } from '../src/lib/i18n';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const SECTION = path.resolve(
  __dirname,
  '../src/components/CarLimitSection.vue'
);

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

let sent: Any[] = [];
let answer: () => unknown = () => ({ changed: true });
async function show(
  page: CarLimitPage,
  o: { owner?: boolean; period?: string; lang?: Lang } = {}
) {
  const s = ses();
  s.signIn('synthetic-owner-key', 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, { lang: o.lang ?? 'en' });
  sent = [];
  answer = () => ({ changed: true });
  let reloads = 0;
  const root = (await mountPage(SECTION, {
    props: {
      page,
      period: o.period ?? '2026-08',
      owner: o.owner ?? true,
      reload: async () => {
        reloads++;
      },
    },
    mocks: {
      'lib/useApi': {
        api: {
          setApprovalSettings: async (_t: string, body: Any) => {
            sent.push(body);
            const out = answer();
            if (out instanceof Error) throw out;
            return out;
          },
        },
        token: () => 'synthetic-owner-key',
        handleError: (e: Error) => e.message,
      },
    },
  })) as Any;
  return { root: (root.root ?? root) as TestNode, reloads: () => reloads };
}
const all = (root: TestNode, name: string) =>
  allNodes(root).filter((n) => n.props?.['data-test'] === name);
const flat = (n?: TestNode) => (n ? textOf(n).replace(/\s+/g, ' ').trim() : '');
const words = (root: TestNode) =>
  all(root, 'car-limit-words').map(flat).join(' | ');
async function fire(n: TestNode | undefined, event: string, e: Any = {}) {
  if (!n) throw new Error(`no node for ${event}`);
  const f = n.props[event] as Any;
  for (const one of Array.isArray(f) ? f : [f])
    await one({ preventDefault() {}, stopPropagation() {}, ...e });
  await settle(6);
}
const click = (root: TestNode, name: string) =>
  fire(all(root, name)[0], 'onClick');
const pick = (root: TestNode, name: string, value: string, n = 0) =>
  fire(all(root, name).filter((x) => x.props.value === value)[n], 'onChange');
const type = (root: TestNode, name: string, value: string, n = 0) =>
  fire(all(root, name)[n], 'onInput', { target: { value } });
const choose = (root: TestNode, value: string) =>
  fire(all(root, 'car-limit-which')[0], 'onChange', { target: { value } });
const submit = (root: TestNode, name = 'car-limit-form') =>
  fire(all(root, name)[0], 'onSubmit');

test('issue 381 ui: one car, answered', async (t) => {
  const { root, reloads } = await show(CAR_ASKED);
  t.match(
    words(root),
    /changes this return\. It posts nothing/,
    'what it does'
  );
  await click(root, 'car-limit-answer-now');
  await submit(root);
  t.equal(sent.length, 0, 'nothing is sent without an answer');
  t.match(flat(all(root, 'car-limit-form')[0]), /Choose an answer/, 'and why');
  await pick(root, 'car-limit-answer', 'limited');
  t.match(
    flat(all(root, 'car-limit-over')[0]),
    /200[.,]000[.,]000.*40[.,]000[.,]000/,
    'the VAT, and what can’t be deducted, before saving'
  );
  t.equal(all(root, 'car-limit-filed').length, 0, 'the month isn’t over');
  await submit(root);
  t.deepEqual(
    sent[0].vatCarLimit,
    {
      bill: 'PINV-1031',
      period: '2026-08',
      cars: [{ line: 'row-1', price: '2000000000.00', answer: 'limited' }],
    },
    'the price is the bill’s own'
  );
  t.equal(sent[0].approverKind, 'human', 'as the owner');
  t.equal(reloads(), 1, 'the return is read again');
  t.equal(flat(all(root, 'car-limit-saved')[0]), 'Saved.', 'and said');
});

test('issue 381 ui: a price with VAT in it is stopped', async (t) => {
  const { root } = await show(CAR_ASKED);
  await click(root, 'car-limit-answer-now');
  await pick(root, 'car-limit-answer', 'limited');
  await type(root, 'car-limit-price', '2,200,000,000');
  t.equal(all(root, 'car-limit-over').length, 0, 'no figure for it');
  await submit(root);
  t.equal(sent.length, 0, 'nothing is sent');
  t.match(flat(all(root, 'car-limit-form')[0]), /Leave the VAT out/, 'why');
});

test('issue 381 ui: whether the return is filed', async (t) => {
  const { root } = await show(CAR_ENDED);
  await click(root, 'car-limit-answer-now');
  await pick(root, 'car-limit-answer', 'dealerDisplay');
  t.equal(all(root, 'car-limit-filed').length, 0, 'only with the limit');
  await pick(root, 'car-limit-answer', 'limited');
  await submit(root);
  t.equal(sent.length, 0, 'asked first');
  await pick(root, 'car-limit-filed-answer', 'yes');
  await type(root, 'car-limit-refund', '300000000');
  await submit(root);
  t.equal(sent.length, 0, 'a refund above [41] is stopped');
  await type(root, 'car-limit-refund', '0');
  await submit(root);
  t.deepEqual(
    sent[0].vatCarLimit.filed,
    { credit: '260000000.00', refund: '0.00' },
    '[41] is filled in'
  );
});

test('issue 381 ui: two cars, another line and a debit note', async (t) => {
  const { root } = await show(CAR_SEVERAL);
  await click(root, 'car-limit-answer-now');
  await pick(root, 'car-limit-answer', 'limited');
  await pick(root, 'car-limit-answer', 'notSuchCar', 1);
  t.equal(all(root, 'car-limit-price').length, 2, 'a price for each car');
  await type(root, 'car-limit-left', '2,000,000,000', 0);
  await type(root, 'car-limit-left', '2,100,000,000', 1);
  await pick(root, 'car-limit-filed-answer', 'no');
  await submit(root);
  t.deepEqual(
    sent[0].vatCarLimit,
    {
      bill: 'PINV-1031',
      period: '2026-08',
      cars: [
        {
          line: 'row-1',
          price: '2100000000.00',
          left: '2000000000.00',
          answer: 'limited',
        },
        {
          line: 'row-1',
          price: '2100000000.00',
          left: '2100000000.00',
          answer: 'limited',
        },
        { line: 'row-2', price: '1700000000.00', answer: 'notSuchCar' },
      ],
      filed: null,
    },
    'each car, what is left of it, and the other line'
  );
});

test('issue 381 ui: after the answer', async (t) => {
  let { root } = await show(CAR_ANSWERED);
  t.match(
    words(root),
    /taken off \[25\] in the return for August 2026/,
    '[25]'
  );
  await click(root, 'car-limit-take-back');
  t.equal(sent.length, 0, 'what it changes comes first');
  t.match(
    flat(all(root, 'car-limit-take-back-form')[0]),
    /PINV-1031.*August 2026/,
    'with the bill and its return'
  );
  t.equal(all(root, 'car-limit-filed').length, 0, 'the period still runs');
  await submit(root, 'car-limit-take-back-form');
  t.deepEqual(
    sent[0].vatCarLimit,
    { bill: 'PINV-1031', period: '2026-08', cars: null },
    'taken back'
  );
  t.notOk(/supplementary/.test(words(root)), 'its return is still to be filed');
  ({ root } = await show(CAR_LATE));
  t.match(words(root), /supplementary return/, 'filed: corrected');
  ({ root } = await show(CAR_NO_LIMIT));
  t.match(words(root), /All of the VAT/, 'no limit');
  ({ root } = await show(CAR_AGAIN));
  t.match(words(root), /answer again/, 'asked again');
  t.equal(all(root, 'car-limit-answer-now').length, 1, 'with the button');
  ({ root } = await show(CAR_OWED));
  t.match(words(root), /import duty/, 'an import is for the accountant');
  t.equal(all(root, 'car-limit-answer-now').length, 0, 'without a button');
  ({ root } = await show(CAR_ASKED, { owner: false }));
  t.equal(all(root, 'car-limit-answer-now').length, 0, 'not for others');
  t.match(flat(root), /Only the owner/, 'and said');
});

test('issue 381 ui: [37], the split and a later debit note', async (t) => {
  let { root } = await show(CAR_37_BEFORE, { period: '2026-11' });
  t.equal(all(root, 'car-limit-own-return').length, 1, 'the bill’s own return');
  await submit(root, 'car-limit-entered');
  t.equal(sent.length, 0, 'no return is chosen for the owner');
  await choose(root, '2026-10');
  await submit(root, 'car-limit-entered');
  t.deepEqual(
    sent[0].vatCarLimit,
    { bill: 'PINV-1031', period: '2026-08', enteredIn: '2026-10' },
    'the one they chose'
  );
  ({ root } = await show(CAR_37_ENTERED));
  await click(root, 'car-limit-not-entered');
  t.equal(sent[0].vatCarLimit.enteredIn, null, 'put right');

  ({ root } = await show(CAR_SPLIT));
  await type(root, 'car-limit-split-here', '50000000');
  await submit(root, 'car-limit-split');
  t.equal(sent.length, 0, 'more than the amount is stopped');
  await type(root, 'car-limit-split-here', '10000000');
  await submit(root, 'car-limit-split');
  t.equal(sent.length, 0, 'the later return is missing');
  await choose(root, '2026-11');
  await submit(root, 'car-limit-split');
  t.deepEqual(
    sent[0].vatCarLimit.split,
    { here: '10000000.00', later: '30000000.00', laterPeriod: '2026-11' },
    'the rest is worked out'
  );

  ({ root } = await show(CAR_NOTE, { period: '2026-10' }));
  await submit(root, 'car-limit-note');
  t.equal(sent.length, 0, 'an empty amount is stopped');
  await type(root, 'car-limit-note-left', '1800000000');
  await submit(root, 'car-limit-note');
  t.deepEqual(
    sent[0].vatCarLimit,
    {
      bill: 'PINV-1031',
      period: '2026-10',
      afterNote: { left: ['1800000000.00'] },
    },
    'for the note’s own return'
  );
});

test('issue 381 ui: what a filed return has stays', async (t) => {
  const said = (root: TestNode) => flat(all(root, 'car-limit-stays')[0]);
  // Taken back: only while no filed return has it.
  let { root } = await show(CAR_OVER);
  await click(root, 'car-limit-take-back');
  await submit(root, 'car-limit-take-back-form');
  t.equal(sent.length, 0, 'asked first');
  t.match(
    flat(all(root, 'car-limit-filed')[0]),
    /less in \[25\], by the answer/
  );
  await pick(root, 'car-limit-filed-answer', 'declared');
  t.match(
    said(root),
    /has to stay.*use as \[22\] the \[43\] of the return for the period just before it/,
    'and the way on'
  );
  t.equal(all(root, 'car-limit-take-back-save').length, 0, 'no button for it');
  await submit(root, 'car-limit-take-back-form');
  t.equal(sent.length, 0);
  await pick(root, 'car-limit-filed-answer', 'yes');
  await submit(root, 'car-limit-take-back-form');
  t.deepEqual(sent[0].vatCarLimit, {
    ...{ bill: 'PINV-1031', period: '2026-08' },
    ...{ cars: null, declared: false },
  });

  // Changed to no limit at all.
  ({ root } = await show(CAR_LATE));
  await click(root, 'car-limit-change');
  await pick(root, 'car-limit-answer', 'dealerDisplay');
  await submit(root);
  t.equal(sent.length, 0, 'asked first, also without the limit');
  t.match(flat(all(root, 'car-limit-filed')[0]), /supplementary return/);
  await pick(root, 'car-limit-filed-answer', 'declared');
  t.match(said(root), /has to stay/);
  await submit(root);
  t.equal(sent.length, 0);
  await pick(root, 'car-limit-filed-answer', 'yes');
  t.equal(all(root, 'car-limit-credit').length, 0, 'nothing for [41] to cover');
  await submit(root);
  t.equal(sent[0].vatCarLimit.declared, false);
  t.notOk('filed' in sent[0].vatCarLimit);

  // The same amount, now filed: no figure is asked for.
  ({ root } = await show(CAR_OVER));
  await click(root, 'car-limit-change');
  await pick(root, 'car-limit-filed-answer', 'declared');
  t.equal(all(root, 'car-limit-credit').length, 0);
  await submit(root);
  t.equal(sent[0].vatCarLimit.declared, true);
  // Not filed after all: nothing else is said.
  ({ root } = await show(CAR_OVER));
  await click(root, 'car-limit-change');
  await pick(root, 'car-limit-filed-answer', 'no');
  await submit(root);
  t.equal(sent[0].vatCarLimit.filed, null);
  t.notOk('declared' in sent[0].vatCarLimit);
});

test('issue 381 ui: an amount for [37] that a filed return has', async (t) => {
  const own = { bill: 'PINV-1031', period: '2026-08' };
  const which = (root: TestNode, value: string) =>
    fire(all(root, 'car-limit-in37-which')[0], 'onChange', {
      target: { value },
    });
  // Never marked: asked before it is taken back.
  let { root } = await show(CAR_37_UNSAID);
  await click(root, 'car-limit-take-back');
  await submit(root, 'car-limit-take-back-form');
  t.equal(sent.length, 0, 'asked first');
  t.match(
    flat(all(root, 'car-limit-in37')[0]),
    /October 2026.*Choose an answer/
  );
  await pick(root, 'car-limit-in37-answer', 'yes');
  await submit(root, 'car-limit-take-back-form');
  t.equal(sent.length, 0);
  t.match(flat(all(root, 'car-limit-in37')[0]), /Choose the return\.$/);
  await which(root, '2026-10');
  t.match(flat(all(root, 'car-limit-stays')[0]), /has to stay/);
  t.equal(all(root, 'car-limit-take-back-save').length, 0);
  await click(root, 'car-limit-mark');
  t.deepEqual(sent[0].vatCarLimit, { ...own, enteredIn: '2026-10' });

  ({ root } = await show(CAR_37_UNSAID));
  await click(root, 'car-limit-take-back');
  await pick(root, 'car-limit-in37-answer', 'no');
  await submit(root, 'car-limit-take-back-form');
  t.deepEqual(sent[0].vatCarLimit, { ...own, cars: null, in37: null });

  // Changed: a lower amount stays out, the same one marks it.
  ({ root } = await show(CAR_37_UNSAID));
  await click(root, 'car-limit-change');
  await pick(root, 'car-limit-filed-answer', 'yes');
  await submit(root);
  t.equal(sent.length, 0, 'asked first');
  await pick(root, 'car-limit-in37-answer', 'yes');
  await which(root, '2026-10');
  await type(root, 'car-limit-price', '1800000000');
  t.match(flat(all(root, 'car-limit-stays')[0]), /20,000,000 more/);
  await submit(root);
  t.equal(sent.length, 0);
  await type(root, 'car-limit-price', '2000000000');
  await submit(root);
  t.equal(sent[0].vatCarLimit.in37, '2026-10');

  // Marked before: said in the owner's words, before the server refuses.
  ({ root } = await show(CAR_37_ENTERED));
  await click(root, 'car-limit-take-back');
  t.match(flat(all(root, 'car-limit-stays')[0]), /has to stay/);
  t.equal(all(root, 'car-limit-take-back-save').length, 0);
  await submit(root, 'car-limit-take-back-form');
  t.equal(sent.length, 0);
  await click(root, 'car-limit-unmark');
  t.deepEqual(sent[0].vatCarLimit, { ...own, enteredIn: null });
  // In two returns: the button names the one it is about.
  ({ root } = await show(CAR_37_TWICE));
  t.match(
    flat(all(root, 'car-limit-not-entered')[0]),
    /isn’t in the return for November 2026/
  );
  await click(root, 'car-limit-take-back');
  t.match(flat(all(root, 'car-limit-unmark')[0]), /November 2026/);
  ({ root } = await show(CAR_37_ENTERED));
  await click(root, 'car-limit-change');
  await type(root, 'car-limit-price', '1800000000');
  t.match(flat(all(root, 'car-limit-stays')[0]), /20,000,000 more/);
  t.equal(all(root, 'car-limit-save').length, 0);
});

test('issue 381 ui: a refusal is shown and nothing is lost', async (t) => {
  const { root, reloads } = await show(CAR_ASKED);
  await click(root, 'car-limit-answer-now');
  await pick(root, 'car-limit-answer', 'limited');
  answer = () => new Error('Sample refusal.');
  await submit(root);
  t.match(flat(all(root, 'car-limit-error')[0]), /Sample refusal/, 'said');
  t.equal(all(root, 'car-limit-form').length, 1, 'the form stays');
  t.equal(reloads(), 0, 'nothing is read again');
});

test('issue 381 ui: put back what the page needed', (t) => {
  takeBack(t, before, shared);
});
