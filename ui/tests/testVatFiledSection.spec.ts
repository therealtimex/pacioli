/**
 * Issue 403: the part of the VAT return's page on the return as it was filed,
 * on synthetic records (ui/gallery/sample/vatFiled.ts), the server mocked: what
 * it shows, what it checks before saving, and what it sends.
 */
import path from 'path';
import test from 'tape';
import {
  FILED,
  FILED_BEFORE_MISSING,
  FILED_ENTRIES,
  FILED_ENTRIES_SAID,
  FILED_FOR,
  FILED_FOR_ENTRY,
  FILED_FOR_MANY,
  FILED_LEFT_OUT,
  FILED_NONE,
  FILED_ONLY_43,
  FILED_OVERLAPS,
  FILED_SAID,
  FILED_SLIPS,
  FILED_SLIPS_SAID,
  FILED_TWICE,
  FILED_UNREAD,
  FILED_UNSAID,
  FILED_WRONG,
} from '../gallery/sample/vatFiled';
import { approverActionWords } from '../src/lib/approverLog';
import type { Lang } from '../src/lib/i18n';
import { besideFiled, furtherKind, typedDong } from '../src/lib/vatFiled';
import type { VatFiledPage } from '../src/lib/vatFiled';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const SECTION = path.resolve(
  __dirname,
  '../src/components/VatFiledSection.vue'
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
  page: VatFiledPage,
  o: {
    owner?: boolean;
    lang?: Lang;
    ask?: '22' | 'Sales';
    stated?: { '37'?: string; '38'?: string };
  } = {}
) {
  const s = ses();
  s.signIn('synthetic-owner-key', 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, { lang: o.lang ?? 'en' });
  sent = [];
  answer = () => ({ changed: true });
  let [reloads, asked] = [0, 0];
  const root = (await mountPage(SECTION, {
    props: {
      page,
      owner: o.owner ?? true,
      ...(o.ask ? { ask: o.ask, onAsked: () => asked++ } : {}),
      ...(o.stated ? { stated: o.stated } : {}),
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
  return {
    root: (root.root ?? root) as TestNode,
    reloads: () => reloads,
    asked: () => asked,
  };
}
const all = (root: TestNode, name: string) =>
  allNodes(root).filter((n) => n.props?.['data-test'] === name);
const flat = (n?: TestNode) => (n ? textOf(n).replace(/\s+/g, ' ').trim() : '');
async function fire(n: TestNode | undefined, event: string, e: Any = {}) {
  if (!n) throw new Error(`no node for ${event}`);
  const f = n.props[event] as Any;
  for (const one of Array.isArray(f) ? f : [f])
    await one({ preventDefault() {}, stopPropagation() {}, ...e });
  await settle(6);
}
const click = (root: TestNode, name: string) =>
  fire(all(root, name)[0], 'onClick');
const type = (root: TestNode, line: string, value: string) => {
  const row = all(root, 'vat-filed-line').find(
    (n) => n.props['data-line'] === line
  );
  return fire(row && all(row, 'vat-filed-figure')[0], 'onInput', {
    target: { value },
  });
};
const onDay = (root: TestNode, value: string) =>
  fire(all(root, 'vat-filed-day')[0], 'onInput', { target: { value } });
const tick = (root: TestNode, name: string, checked = true) =>
  fire(all(root, name)[0], 'onChange', { target: { checked } });
const submit = (root: TestNode, name = 'vat-filed-form') =>
  fire(all(root, name)[0], 'onSubmit');
const lines = (root: TestNode) =>
  all(root, 'vat-filed-line').map((n) => n.props['data-line']);
/** The lines and checkboxes as they stand on the page, top to bottom. */
const order = (root: TestNode) =>
  allNodes(root).flatMap((n) => {
    const name = String(n.props?.['data-test'] ?? '');
    if (name === 'vat-filed-line') return [n.props['data-line'] as string];
    return name.startsWith('vat-filed-has-') ? [name.slice(14)] : [];
  });
const difference = (root: TestNode) =>
  flat(all(root, 'vat-filed-difference')[0]);

test('issue 403 ui: what stands beside the typed figures', (t) => {
  const s = (x: { '40': bigint; '43': bigint }) => [
    Number(x['40']),
    Number(x['43']),
  ];
  t.deepEqual(s(besideFiled('50.00', {})), [50, 0]);
  t.deepEqual(s(besideFiled('-50.00', {})), [0, 50]);
  t.deepEqual(s(besideFiled('50.00', { '38': 70n })), [0, 20]);
  t.deepEqual(s(besideFiled('-50.00', { '37': 70n, '42': 0n })), [20, 0]);
  t.deepEqual(s(besideFiled('50.00', { '40b': 20n })), [30, 0]);
  t.deepEqual(s(besideFiled('-50.00', { '42': 40n })), [0, 10]);
  t.equal(typedDong('17.000.000'), 17000000n);
  t.equal(typedDong(''), null, 'nothing is no zero');
  t.equal(typedDong('-5'), null);
  t.equal(typedDong('-5', true), -5n, '[24a] can be below zero');
  t.equal(furtherKind(FILED, '2026-09-21', false), 'resent');
  t.equal(furtherKind(FILED, '2026-09-22', false), 'supplementary');
  t.equal(furtherKind(FILED, '2026-09-22', true), 'resent');
  t.equal(furtherKind(FILED_TWICE, '2026-09-21', false), 'supplementary');
  t.end();
});

test('issue 403 ui: the first record', async (t) => {
  const { root, reloads } = await show(FILED_NONE);
  t.match(flat(root), /No filing recorded in Pacioli/);
  await click(root, 'vat-filed-record');
  t.deepEqual(lines(root), ['24a', '40', '43'], 'what this return needs');
  await submit(root);
  t.equal(sent.length, 0, 'nothing typed, nothing sent');
  t.match(flat(all(root, 'vat-filed-form')[0]), /Enter the day it was filed/);
  t.match(flat(all(root, 'vat-filed-form')[0]), /0 if there was none/);
  await onDay(root, '2026-08-31');
  await type(root, '24a', '33,000,000');
  await type(root, '40', '17.000.000');
  await type(root, '43', '0');
  t.match(difference(root), /\[40\] is 33[.,]000[.,]000.* less than Pacioli/);
  await submit(root);
  t.equal(sent.length, 0, 'a day in the period itself');
  await onDay(root, '2026-09-18');
  await type(root, '43', '5');
  await submit(root);
  t.equal(sent.length, 0, 'tax to pay and a credit');
  await type(root, '43', '0');
  await submit(root);
  t.equal(sent.length, 1);
  t.deepEqual(sent[0].vatFiled, {
    period: '2026-08',
    kind: 'first',
    filedOn: '2026-09-18',
    figures: { '24a': '33000000', '40': '17000000', '43': '0' },
    shown: { '40': '50000000', '43': '0' },
  });
  t.equal(sent[0].approverKind, 'human');
  t.equal(reloads(), 1);
  t.match(
    flat(all(root, 'vat-filed-status')[0]),
    /Nothing was sent to the tax office/
  );
  t.end();
});

test('issue 403 ui: [37] or [38] higher than what Pacioli named', async (t) => {
  const now = FILED_BEFORE_MISSING.now!;
  const most = { '37': '0.00', '38': '30000000.00' };
  const { root } = await show({
    ...FILED_BEFORE_MISSING,
    now: { ...now, most },
  });
  await click(root, 'vat-filed-record');
  const asked = () => all(root, 'vat-filed-higher').map(flat);
  await type(root, '38', '30.000.999');
  t.deepEqual(asked(), [], 'rounding');
  await type(root, '38', '33.000.000');
  t.equal(asked().length, 1);
  t.match(
    asked()[0],
    /^\[38\] is 3[.,]000[.,]000.* higher than what Pacioli named\. Is that what you filed\?$/
  );
  await tick(root, 'vat-filed-has-earlier');
  await type(root, '37', '5.000.000');
  t.equal(asked().length, 2, 'both lines');
  await type(root, '40', '0');
  await type(root, '43', '40.000.000');
  t.doesNotMatch(difference(root), /match/, 'not that all is the same');
  await onDay(root, '2026-09-18');
  await type(root, '24a', '0');
  await type(root, '40', '0');
  await type(root, '43', '40.000.000');
  await submit(root);
  t.equal(sent.length, 1, 'it only asks');

  const without = await show(FILED_BEFORE_MISSING);
  await click(without.root, 'vat-filed-record');
  await type(without.root, '38', '33.000.000');
  t.deepEqual(all(without.root, 'vat-filed-higher'), [], 'it can’t tell');
  t.end();
});

test('issue 403 ui: a refund, a project, and the lines Pacioli named', async (t) => {
  const { root } = await show(FILED_BEFORE_MISSING);
  t.match(flat(all(root, 'vat-filed-before')[0]), /July 2026/);
  await click(root, 'vat-filed-record');
  t.deepEqual(lines(root), ['24a', '38', '40', '43']);
  t.match(flat(all(root, 'vat-filed-form')[0]), /30[.,]000[.,]000/);
  await tick(root, 'vat-filed-has-refund');
  await tick(root, 'vat-filed-has-project');
  t.deepEqual(lines(root), ['24a', '38', '40', '43', '42', '40b']);
  t.deepEqual(
    order(root),
    ['24a', '38', '40', '43', 'earlier', 'refund', '42', 'project', '40b'],
    'each line right under the checkbox that asks for it'
  );
  await tick(root, 'vat-filed-has-earlier');
  t.deepEqual(
    order(root).slice(1, 6),
    ['38', '40', '43', 'earlier', '37'],
    'the amount that Pacioli named stays where it was'
  );
  await tick(root, 'vat-filed-has-earlier', false);
  await tick(root, 'vat-filed-has-project', false);
  await onDay(root, '2026-09-18');
  for (const [l, v] of [
    ['24a', '0'],
    ['38', '30000000'],
    ['40', '0'],
    ['42', '40000000'],
    ['43', '2000000'],
  ])
    await type(root, l, v);
  t.match(difference(root), /match what Pacioli shows now/);
  t.doesNotMatch(difference(root), /counts it as filed/, 'nothing to look for');
  // Filed without a bill that is in Pacioli: 5,000,000 less to carry forward.
  await type(root, '42', '35000000');
  t.match(
    difference(root),
    /5[.,]000[.,]000.*wasn’t on the return you filed\? Once you record the return, Pacioli counts it as filed.*\[37\] or \[38\]/s
  );
  await type(root, '42', '40000000');
  await submit(root);
  t.deepEqual(sent[0]?.vatFiled.shown, { '40': '0', '43': '2000000' });
  t.equal(sent[0]?.vatFiled.figures['40b'], undefined, 'not asked for');
  t.end();
});

test('issue 403 ui: an amount in [38] that Pacioli named nothing for', async (t) => {
  const { root } = await show(FILED_NONE);
  await click(root, 'vat-filed-record');
  const before = lines(root);
  t.notOk(before.includes('38'));
  await tick(root, 'vat-filed-has-earlier');
  t.deepEqual(order(root), [
    ...before,
    'earlier',
    '37',
    '38',
    'refund',
    'project',
  ]);
  t.doesNotMatch(flat(all(root, 'vat-filed-form')[0]), /Pacioli named/);
  await tick(root, 'vat-filed-has-earlier', false);
  t.deepEqual(lines(root), before);
  t.end();
});

test('issue 455 ui: what was stated for [37] and [38] stands beside', async (t) => {
  const stated = { '37': '3000000', '38': '0' };
  let { root } = await show(FILED_NONE, { stated });
  await click(root, 'vat-filed-record');
  t.ok(
    ['37', '38'].every((l) => lines(root).includes(l)),
    'both are asked'
  );
  const said = () => flat(all(root, 'vat-filed-form')[0]);
  t.match(said(), /On this page you stated 3[.,]000[.,]000 đồng for it/);
  t.match(said(), /On this page you stated 0 đồng for it/);
  const typedNow = all(root, 'vat-filed-figure').map((n) => n.props.value);
  t.ok(
    typedNow.every((x) => !x),
    'nothing is filled in'
  );
  await type(root, '37', '2000000');
  t.match(said(), /\[37\] isn’t the 3[.,]000[.,]000 đồng that you stated/);
  await type(root, '37', '3000000');
  t.doesNotMatch(said(), /that you stated/, 'the same: nothing to say');
  await type(root, '38', '5000');
  t.match(said(), /\[38\] isn’t the 0 đồng that you stated/);

  ({ root } = await show(FILED, { stated }));
  await click(root, 'vat-filed-view');
  await click(root, 'vat-filed-further');
  t.doesNotMatch(said(), /you stated/, 'not on a further return');
  t.end();
});

test('issue 403 ui: a further return, a mistake, and taking it back', async (t) => {
  let { root } = await show(FILED);
  t.match(flat(root), /To pay \[40\]: 17[.,]000[.,]000/);
  const toPay = () => flat(root).match(/To pay \[40\]/g)?.length;
  t.equal(toPay(), 1, 'closed: in the short line');
  await click(root, 'vat-filed-view');
  t.equal(toPay(), 1, 'open: in the list only');
  t.equal(all(root, 'vat-filed-short').length, 0);
  await click(root, 'vat-filed-view');
  t.equal(all(root, 'vat-filed-short').length, 1, 'closed again: back');
  t.match(flat(all(root, 'vat-filed-differs')[0]), /less VAT was filed/);
  await click(root, 'vat-filed-view');
  await click(root, 'vat-filed-further');
  await onDay(root, '2026-10-02');
  t.match(flat(all(root, 'vat-filed-kind')[0]), /supplementary/);
  await type(root, '24a', '31000000');
  await type(root, '40', '19000000');
  await type(root, '43', '0');
  await submit(root);
  t.equal(sent[0].vatFiled.kind, 'supplementary');
  t.equal(sent[0].vatFiled.record, 1);

  ({ root } = await show(FILED));
  await click(root, 'vat-filed-view');
  await click(root, 'vat-filed-further');
  await onDay(root, '2026-09-22');
  await tick(root, 'vat-filed-moved');
  await type(root, '24a', '31000000');
  await type(root, '40', '19000000');
  await type(root, '43', '0');
  await submit(root);
  t.equal(sent[0].vatFiled.kind, 'resent', 'the last day had moved');
  t.equal(sent[0].vatFiled.dueDayMoved, true);

  ({ root } = await show({
    ...FILED_WRONG,
    now: { ...FILED_WRONG.now!, net: '90000000.00' },
  }));
  t.match(flat(root), /doesn’t explain all of it/);
  await click(root, 'vat-filed-view');
  await click(root, 'vat-filed-correct');
  t.match(
    difference(root),
    /48[.,]300[.,]000 đồng less than Pacioli showed then/,
    'beside what it was then, not now'
  );
  t.doesNotMatch(
    difference(root),
    /counts it as filed/,
    'only when a return is recorded'
  );
  await type(root, '40', '17000000');
  await submit(root);
  t.equal(sent[0].vatFiled.kind, 'corrected');
  t.equal(sent[0].vatFiled.filedOn, '2026-09-18', 'the rest is kept');
  t.equal(sent[0].vatFiled.figures['24a'], '33000000');

  ({ root } = await show(FILED));
  await click(root, 'vat-filed-view');
  await click(root, 'vat-filed-take-back');
  t.equal(sent.length, 0, 'asked first');
  await submit(root, 'vat-filed-undo-form');
  t.deepEqual(sent[0].vatFiled, {
    period: '2026-08',
    kind: 'undone',
    record: 1,
  });
  t.end();
});

test('issue 403 ui: the books changed while the form was open', async (t) => {
  const { root, reloads } = await show(FILED_ONLY_43);
  await click(root, 'vat-filed-record');
  t.deepEqual(lines(root), ['43'], 'before July 2026');
  await onDay(root, '2026-07-18');
  await type(root, '43', '12000000');
  answer = () =>
    Object.assign(new Error('other figures'), {
      details: { reason: 'SHOWN_CHANGED' },
    });
  await submit(root);
  t.deepEqual(sent[0].vatFiled.figures, { '43': '12000000' });
  t.equal(sent[0].vatFiled.shown, undefined);
  t.equal(reloads(), 1, 'read again');
  t.match(flat(all(root, 'vat-filed-error')[0]), /The books changed/);
  t.equal(all(root, 'vat-filed-form').length, 1, 'what was typed stays');
  t.end();
});

test('issue 403 ui: where nothing can be recorded', async (t) => {
  for (const [page, says] of [
    [FILED_OVERLAPS, /Q3 2026/],
    [FILED_UNREAD, /can’t work out its own return/],
  ] as [VatFiledPage, RegExp][]) {
    const { root } = await show(page);
    t.match(flat(all(root, 'vat-filed-closed')[0]), says);
    t.equal(all(root, 'vat-filed-record').length, 0);
  }
  const left = await show(FILED_LEFT_OUT);
  t.match(flat(all(left.root, 'vat-filed-left-out')[0]), /can’t be used/);
  t.match(
    flat(all(left.root, 'vat-filed-left-out')[0]),
    /Before that, write down what was entered or cancelled/
  );
  t.equal(all(left.root, 'vat-filed-record').length, 1, 'it can be again');
  for (const page of [FILED_NONE, FILED]) {
    const { root } = await show(page, { owner: false });
    if (page.record) await click(root, 'vat-filed-view');
    for (const x of ['record', 'further', 'correct', 'take-back'])
      t.equal(all(root, `vat-filed-${x}`).length, 0, `not the owner: ${x}`);
  }
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const { root } = await show(FILED_TWICE, { lang });
    await click(root, 'vat-filed-view');
    t.notOk(/vatFiled\.|\{\w+\}/.test(flat(root)), `${lang}: every word there`);
  }
  t.end();
});

test('issue 403 ui: which customs slips the filed [24a] had', async (t) => {
  const { root, reloads } = await show(FILED_SLIPS);
  const answers = (r: TestNode) =>
    all(r, 'vat-filed-slip-answer').map((n) => flat(n));
  const amount = (k: number, value: string) =>
    fire(all(root, 'vat-filed-slip-amount')[k], 'onInput', {
      target: { value },
    });
  const save = () => submit(root, 'vat-filed-slips');
  const errors = () =>
    all(root, 'vat-filed-slip').map((n) =>
      all(n, 'vat-filed-slip-amount')[0]?.props['aria-invalid'] === 'true'
        ? 'wrong'
        : ''
    );
  t.deepEqual(answers(root), ['Needs an answer', 'Needs an answer']);
  t.match(flat(root), /Slip VND0001301 · Declaration 107000000002/);
  t.equal(all(root, 'vat-filed-slip-elsewhere').length, 1);

  await click(root, 'vat-filed-slips-open');
  t.deepEqual(
    all(root, 'vat-filed-slip-amount').map((n) => n.props.value ?? ''),
    ['', ''],
    'no amount is filled in'
  );
  t.equal(all(root, 'vat-filed-slip-link').length, 0, 'nothing leads away');
  await save();
  t.deepEqual([sent.length, ...errors()], [0, '', ''], 'nothing to save');
  t.match(flat(root), /nothing to save yet.*leave empty what you don’t know/);
  await amount(1, '33.000.001');
  await save();
  t.deepEqual([sent.length, ...errors()], [0, '', 'wrong'], 'above its rest');
  t.match(flat(root), /No more than 33[.,]000[.,]000.* of this slip/);
  t.match(
    flat(all(root, 'vat-filed-slips-sums')[0]),
    /so far ?Correct the amount first.*these slips ?Correct the amount first/,
    'no sum with a wrong amount'
  );
  await amount(0, '17.000.000');
  await amount(1, '16.000.001');
  await save();
  t.deepEqual([sent.length, ...errors()], [0, '', 'wrong'], 'above [24a]');
  await amount(1, '');
  t.match(
    flat(all(root, 'vat-filed-slips-sums')[0]),
    /33[.,]000[.,]000.*17[.,]000[.,]000.*16[.,]000[.,]000.*without an answer ?1/
  );
  await save();
  t.deepEqual(sent[0].vatFiled, {
    period: '2026-08',
    kind: 'corrected',
    record: 1,
    filedOn: '2026-09-18',
    figures: FILED.record!.figures,
    shown: { '40': '50000000', '43': '0' },
    slips: [
      { slip: '107000000001/VND0001234', vat: '17000000' },
      { slip: '107000000002/VND0001301', vat: null },
    ],
  });
  t.equal(reloads(), 1);
  t.match(flat(all(root, 'vat-filed-status')[0]), /Saved/);

  const said = (await show(FILED_SLIPS_SAID)).root;
  t.match(answers(said)[0], /17[.,]000[.,]000.* of it was in \[24a\]/);
  t.equal(answers(said)[1], 'It was not in [24a].');
  t.equal(all(said, 'vat-filed-slips-ask').length, 0, 'nothing is open');
  t.match(flat(all(said, 'vat-filed-slips-open')[0]), /Change the answers/);
  const reader = (await show(FILED_SLIPS, { owner: false })).root;
  t.deepEqual(
    [answers(reader).length, all(reader, 'vat-filed-slips-open').length],
    [2, 0],
    'only the owner answers'
  );
  t.equal(all((await show(FILED)).root, 'vat-filed-slips').length, 0);
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const other = (await show(FILED_SLIPS, { lang })).root;
    await click(other, 'vat-filed-slips-open');
    t.notOk(
      /vatFiled\.|\{\w+\}/.test(flat(other)),
      `${lang}: every word there`
    );
  }
  t.end();
});

const itemOf = (root: TestNode, of: string) =>
  all(root, 'vat-filed-for-item').find((n) => n.props['data-of'] === of);
const BILL = (k: number) => `PurchaseInvoice/PINV-100${k}`;
const tickOf = (root: TestNode, of: string, checked = true) => {
  const row = itemOf(root, of);
  return fire(row && all(row, 'vat-filed-for-tick')[0], 'onChange', {
    target: { checked },
  });
};
const amountOf = (root: TestNode, of: string, value: string) => {
  const row = itemOf(root, of);
  return fire(row && all(row, 'vat-filed-for-amount')[0], 'onInput', {
    target: { value },
  });
};
const part = (k: number, vat: string) => ({
  ...{ of: BILL(k), period: '2026-07', way: 'favour', vat },
});

test('issue 403 ui: what a [38] was for is asked, never guessed', async (t) => {
  const begin = async (page: VatFiledPage, amount: string) => {
    const { root } = await show(page);
    await click(root, 'vat-filed-record');
    t.equal(all(root, 'vat-filed-for').length, 0, 'nothing typed: no list');
    await onDay(root, '2026-09-18');
    await type(root, '38', amount);
    await type(root, '40', '41.000.000');
    await type(root, '43', '0');
    return root;
  };
  // Exactly what was named: no question, and a way to look at it.
  let root = await begin(FILED_FOR, '12.000.000');
  t.equal(all(root, 'vat-filed-for').length, 0);
  t.match(flat(all(root, 'vat-filed-counted')[0]), /0000123.*An Phat.*0000131/);
  await submit(root);
  t.equal(sent.length, 1);
  t.notOk('answers' in sent[0].vatFiled, 'and no answer is sent');

  root = await begin(FILED_FOR, '12.000.000');
  await click(root, 'vat-filed-counted-change');
  t.equal(all(root, 'vat-filed-for-amount').length, 3, 'what it counts for');
  await tickOf(root, BILL(3), false);
  await tickOf(root, 'else');
  await submit(root);
  t.deepEqual(sent[0].vatFiled.answers, {
    '38': [
      part(1, '5000000'),
      part(2, '4000000'),
      { of: 'else', period: '', way: 'favour', vat: '3000000' },
    ],
  });
  t.equal(sent[0].vatFiled.figures['38'], '12000000', 'the figure stays');

  // Another figure: the list, with nothing ticked, and no saving before it's said.
  root = await begin(FILED_FOR, '9.000.000');
  t.equal(all(root, 'vat-filed-for').length, 1);
  t.equal(all(root, 'vat-filed-for-amount').length, 0, 'nothing is ticked');
  await submit(root);
  t.equal(sent.length, 0, 'not without a word');
  t.match(flat(all(root, 'vat-filed-for-missing')[0]), /I don’t know/);
  await tickOf(root, BILL(1));
  await tickOf(root, BILL(2));
  t.match(flat(all(root, 'vat-filed-for-sums')[0]), /Left ?0/);
  await amountOf(root, BILL(2), '4.000.001');
  await submit(root);
  t.equal(sent.length, 0);
  t.match(flat(itemOf(root, BILL(2))), /no more than 4[.,]000[.,]000/);
  await amountOf(root, BILL(2), '4.000.000');
  await submit(root);
  t.deepEqual(sent[0].vatFiled.answers, {
    '38': [part(1, '5000000'), part(2, '4000000')],
  });

  // One that was cancelled since says so.
  const gone = JSON.parse(JSON.stringify(FILED_FOR)) as typeof FILED_FOR;
  for (const x of (gone as Any).now.canBe)
    if (x.of === BILL(1)) x.paper.cancelled = true;
  root = await begin(gone, '4.000.000');
  t.match(flat(itemOf(root, BILL(1))), /Cancelled bill 1C26TAP 0000123/);
  t.match(flat(itemOf(root, BILL(2))), /(^|[^d] )Bill 1C26TBM 0000130/);

  // Filed net: a sale is taken off.
  root = await begin(FILED_FOR, '4.000.000');
  await tickOf(root, BILL(1));
  await amountOf(root, BILL(1), '5.000.000');
  await click(root, 'vat-filed-for-off');
  t.match(
    flat(itemOf(root, 'PurchaseInvoice/PINV-1021')),
    /Makes \[38\] smaller: Credit note 0000009/
  );
  await tickOf(root, 'SalesInvoice/SINV-1020');
  t.match(flat(all(root, 'vat-filed-for-sums')[0]), /Left ?0/);
  await submit(root);
  t.deepEqual(
    sent[0].vatFiled.answers['38'].map((x: Any) => [x.way, x.vat]),
    [
      ['favour', '5000000'],
      ['against', '1000000'],
    ]
  );

  // "I don't know" is a word too, and stands alone.
  root = await begin(FILED_FOR, '9.000.000');
  await tickOf(root, BILL(1));
  await tick(root, 'vat-filed-for-unknown');
  t.equal(all(root, 'vat-filed-for-amount').length, 0);
  await submit(root);
  t.deepEqual(sent[0].vatFiled.answers, { '38': null });
});

test('issue 403 ui: many documents, and what was ticked stays', async (t) => {
  const { root } = await show(FILED_FOR_MANY);
  await click(root, 'vat-filed-record');
  await type(root, '38', '9.000.000');
  const count = () => all(root, 'vat-filed-for-item').length;
  t.equal(count(), 6, 'five, and something else');
  await tickOf(root, BILL(1));
  t.equal(count(), 7, 'the ticked one beside five others');
  t.match(flat(all(root, 'vat-filed-for-all')[0]), /15/);
  await click(root, 'vat-filed-for-all');
  t.equal(count(), 16);
  await fire(all(root, 'vat-filed-for-find')[0], 'onInput', {
    target: { value: 'cuu long' },
  });
  t.equal(count(), 7, 'five of them, the ticked one, and something else');
  t.ok(itemOf(root, BILL(1)));
});

test('issue 470 ui: a journal entry that needs nothing more', async (t) => {
  const { root, reloads } = await show(FILED_ENTRIES);
  t.equal(all(root, 'vat-filed-entry').length, 2);
  t.match(flat(all(root, 'vat-filed-entry-asked')[0]), /August 2026 include/);
  t.match(
    flat(all(root, 'vat-filed-entry-on')[0]),
    /^Amount for this entry in \[37\] on the return for September 2026: 20,000/,
    'the cancelled one: where it is'
  );
  const open = (k: number) =>
    fire(all(root, 'vat-filed-entry-open')[k], 'onClick');
  const errors = () =>
    all(root, 'field-error').map((n) => n.props['data-field']);
  const why = (value: string) =>
    fire(all(root, 'vat-filed-entry-why')[0], 'onInput', { target: { value } });
  await open(1);
  t.equal(all(root, 'vat-filed-entry-say-never').length, 0, 'not for that one');
  t.match(flat(all(root, 'vat-filed-entry-before')[0]), /^Before answering/);
  await click(root, 'vat-filed-entry-cancel');
  await open(0);
  t.match(flat(all(root, 'vat-filed-entry-before')[0]), /choosing either/);
  await submit(root, 'vat-filed-entry-form');
  t.deepEqual(errors(), ['say'], 'nothing is chosen beforehand');
  /** What stands under a choice; the reason is with the chosen one. */
  const under = (say: string) => {
    const [its] = all(root, `vat-filed-entry-choice-${say}`);
    return ['also', 'nothing', 'why'].filter(
      (x) => all(its, `vat-filed-entry-${x}`).length
    );
  };
  t.deepEqual([under('never'), under('checked')], [[], []]);
  await tick(root, 'vat-filed-entry-say-never');
  t.deepEqual(
    [under('never'), under('checked')],
    [['also', 'nothing', 'why'], []]
  );
  const ticked = () => all(root, 'vat-filed-entry-nothing')[0].props.checked;
  t.equal(ticked(), false, 'not ticked beforehand');
  await tick(root, 'vat-filed-entry-nothing');
  t.equal(ticked(), true);
  await tick(root, 'vat-filed-entry-say-checked');
  t.deepEqual([under('never'), under('checked')], [[], ['why']]);
  await tick(root, 'vat-filed-entry-say-never');
  t.equal(ticked(), false, 'another choice takes the tick away');
  await why('  no VAT  ');
  await submit(root, 'vat-filed-entry-form');
  t.deepEqual(errors(), ['nothingToDo', 'reason']);
  t.equal(sent.length, 0);
  await tick(root, 'vat-filed-entry-nothing');
  await why('Compared with the filed return.');
  await submit(root, 'vat-filed-entry-form');
  const [asked] = FILED_ENTRIES.entries!;
  t.deepEqual(sent[0].vatAnswered, {
    period: '2026-08',
    reviewed: {
      ...{ of: asked.of, say: 'never', shown: asked.shown },
      nothingToDo: true,
    },
  });
  t.equal(sent[0].reason, 'Compared with the filed return.');
  t.equal(reloads(), 1);

  const said = (await show(FILED_ENTRIES_SAID)).root;
  t.equal(all(said, 'vat-filed-entry-open').length, 0);
  t.equal(all(said, 'vat-filed-entry-never').length, 1);
  t.equal(all(said, 'vat-filed-entry-checked').length, 2);
  t.match(flat(all(said, 'vat-filed-entry-by')[0]), /Lan Nguyen/);
  await fire(all(said, 'vat-filed-entry-take-back')[1], 'onClick');
  t.deepEqual(sent[0].vatAnswered.reviewed, {
    ...{ of: 'JournalEntry/JV-1002', say: 'open', shown: 'b'.repeat(64) },
  });
  const reader = (await show(FILED_ENTRIES_SAID, { owner: false })).root;
  t.equal(all(reader, 'vat-filed-entry-take-back').length, 0, 'the owner only');
  t.equal(all(reader, 'vat-filed-entry-reason').length, 2, 'others read it');
});

test('issue 470 ui: the log and the passkey step say entry, month and answer', (t) => {
  const { t: tr } = ses();
  const words = (say: string) => {
    const reviewed = { of: 'JournalEntry/JV-1001', period: '2026-08', say };
    const detail = { answered: { period: '2026-08', reviewed } };
    return approverActionWords('answer_vat_filed', detail, tr);
  };
  for (const [say, its] of [
    ['never', /never included/],
    ['checked', /: checked, and no further/],
    ['open', /taken back/],
  ] as const) {
    t.match(words(say), /2026-08.*JV-1001/);
    t.match(words(say), its);
  }
  t.equal(words('x'), 'Said what a filed VAT return had');
  t.end();
});

test('issue 403 ui: said later, and which return has one', async (t) => {
  const { root, reloads } = await show(FILED_UNSAID);
  t.match(flat(all(root, 'vat-filed-unsaid')[0]), /haven’t said what 9/);
  await click(root, 'vat-filed-answer-open');
  await submit(root, 'vat-filed-answer-form');
  t.equal(sent.length, 0);
  await tickOf(root, BILL(1));
  await tickOf(root, BILL(2));
  await submit(root, 'vat-filed-answer-form');
  t.deepEqual(sent[0].vatAnswered, {
    period: '2026-08',
    record: 1,
    answers: { '38': [part(1, '5000000'), part(2, '4000000')] },
  });
  t.equal(reloads(), 1);

  await click(root, 'vat-filed-places-open');
  await submit(root, 'vat-filed-places');
  t.match(flat(all(root, 'vat-filed-place-error')[0]), /nothing to save/);
  const pick = (name: string, k: number, value: string) =>
    fire(all(root, name)[k], 'onChange', { target: { value } });
  await pick('vat-filed-place-at', 0, 'unrecorded');
  await submit(root, 'vat-filed-places');
  t.equal(sent.length, 1, 'which period is asked first');
  await pick('vat-filed-place-in', 0, '2026-09');
  await pick('vat-filed-place-at', 1, 'cannot');
  await submit(root, 'vat-filed-places');
  t.deepEqual(sent[1].vatAnswered, {
    period: '2026-08',
    places: [
      ...[{ of: BILL(1), at: 'unrecorded', in: '2026-09' }],
      { of: BILL(2), at: 'cannot' },
    ].map((x) => ({ period: '2026-07', way: 'favour', ...x })),
  });

  const said = (await show(FILED_SAID)).root;
  t.match(
    flat(all(said, 'vat-filed-against')[0]),
    /return for July 2026 doesn’t have Bill 1C26TCL 0000131 · Cuu Long.*change your answer/,
    'named as in the lists'
  );
  t.match(
    flat(all(said, 'vat-filed-place-said')[0]),
    /0000131.*as first filed/
  );
  await click(said, 'vat-filed-places-open');
  t.deepEqual(
    all(said, 'vat-filed-place').map((n) => n.props['data-of']),
    [BILL(3), 'SalesInvoice/SINV-1020'],
    'not those that this return has'
  );
  const reader = (await show(FILED_SAID, { owner: false })).root;
  t.equal(
    ['vat-filed-places-open', 'vat-filed-counted-change'].flatMap((x) =>
      all(reader, x)
    ).length,
    0,
    'only the owner says it'
  );
  // An ordinary month: nothing new.
  const plain = (await show(FILED)).root;
  t.equal(
    ['vat-filed-answers', 'vat-filed-places'].flatMap((x) => all(plain, x))
      .length,
    0
  );
});

test('issue 427 ui: each sale below 33311 is asked about, on no line', async (t) => {
  const page = JSON.parse(JSON.stringify(FILED_UNSAID)) as Any;
  const sale = {
    ...{ of: 'SalesInvoice/SINV-1', period: '2026-08', way: 'against' },
    ...{ most: '50000.00', left: '50000.00', on: [], beside: 1 },
    places: { can: ['own', 'none'], unrecorded: [] },
  };
  for (const x of [page.now, page.then]) x.canBe.push(sale);
  const { root } = await show(page);
  await click(root, 'vat-filed-answer-open');
  t.ok(itemOf(root, BILL(1)));
  t.notOk(
    all(root, 'vat-filed-for-item').some((n) => n.props['data-of'] === sale.of),
    'nothing that a [37] was for'
  );
  await click(root, 'vat-filed-places-open');
  t.match(
    flat(all(root, 'vat-filed-place-below')[0]),
    /Answer for all of them/
  );

  page.now.canBe = [sale];
  const only = (await show(page)).root;
  t.match(
    flat(all(only, 'vat-filed-places')[0]),
    /^Sales on accounts below 33311/
  );
  await click(only, 'vat-filed-places-open');
  const places = all(only, 'vat-filed-places')[0];
  t.match(flat(places), /Was each sale/);
  t.equal(all(only, 'vat-filed-place-help22').length, 0);
  t.doesNotMatch(flat(places), /Leave the others/);
  await fire(all(only, 'vat-filed-place-at')[0], 'onChange', {
    target: { value: 'none' },
  });
  await submit(only, 'vat-filed-places');
  t.deepEqual(sent[sent.length - 1].vatAnswered, {
    period: '2026-08',
    places: [{ of: sale.of, period: '2026-08', way: 'against', at: 'none' }],
  });
});

test('issue 427 ui: [22] under its own heading, and asked at once', async (t) => {
  const page = JSON.parse(JSON.stringify(FILED_UNSAID)) as Any;
  const common = { period: '2026-08', way: 'against', on: [], beside: 1 };
  const places = { can: ['own', 'none'], unrecorded: [] };
  const sales = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
    ...{ ...common, of: `SalesInvoice/SINV-${n}`, places },
    ...{ most: '50000.00', left: '50000.00' },
  }));
  const one = {
    ...{ ...common, of: 'in22/2026-08', places },
    ...{ most: '90000.00', left: '90000.00' },
    in22: { shown: '320000.00', filed: '230000.00' },
  };
  page.now.canBe = [...sales, one];
  const { root } = await show(page);
  await click(root, 'vat-filed-places-open');
  t.match(
    flat(all(root, 'vat-filed-place-title22')[0]),
    /^\[22\] of the filed/
  );
  const its = () =>
    all(root, 'vat-filed-place').map((n) => String(n.props['data-of']));
  t.equal(its().length, 6, 'five sales, and [22] though there are more');
  t.equal(its()[5], one.of);
  t.match(flat(all(root, 'vat-filed-place-all')[0]), /7/);
  t.equal(all(root, 'vat-filed-place-save').length, 1, 'saved together');
  await click(root, 'vat-filed-place-all');
  t.equal(its().length, 8);

  // From a notice: open, whichever question it was, and once.
  for (const ask of ['22', 'Sales'] as const) {
    const at = await show(page, { ask });
    t.equal(all(at.root, 'vat-filed-place-save').length, 1, `${ask}: open`);
    t.equal(at.asked(), 1, `${ask}: said once`);
  }
  const reader = await show(page, { ask: '22', owner: false });
  t.equal(all(reader.root, 'vat-filed-place-save').length, 0, 'the owner only');
  page.now.canBe = [sales[0]];
  const none = await show(page, { ask: '22' });
  t.equal(all(none.root, 'vat-filed-place-save').length, 0, 'nothing to ask');
  t.equal(none.asked(), 1);
});

test('issue 427 ui: which [22] the filed return had', async (t) => {
  const page = JSON.parse(JSON.stringify(FILED_UNSAID)) as Any;
  const one = {
    ...{ of: 'in22/2026-08', period: '2026-08', way: 'against' },
    ...{ most: '90000.00', left: '90000.00', on: [], beside: 1 },
    in22: { shown: '320000.00', filed: '230000.00' },
    places: { can: ['own', 'none'], unrecorded: [] },
  };
  page.now.canBe = [one];
  const { root } = await show(page);
  const closed = flat(all(root, 'vat-filed-places')[0]);
  t.match(closed, /^\[22\] of the filed return.*Say which \[22\] it had$/);
  await click(root, 'vat-filed-places-open');
  const places = all(root, 'vat-filed-places')[0];
  t.match(flat(places), /\[22\] of the return for August 2026/);
  t.match(flat(places), /Which figure did the filed return have\?/);
  t.match(flat(places), /neither of the two figures, choose nothing/);
  t.match(flat(places), /230[.,]000.*320[.,]000/, 'both figures to choose');
  t.doesNotMatch(flat(places), /Was each sale|Which return has it|90[.,]000/);
  await fire(all(root, 'vat-filed-place-at')[0], 'onChange', {
    target: { value: 'none' },
  });
  await submit(root, 'vat-filed-places');
  t.deepEqual(sent[sent.length - 1].vatAnswered, {
    period: '2026-08',
    places: [{ of: one.of, period: '2026-08', way: 'against', at: 'none' }],
  });

  page.now.canBe = [
    { ...one, left: '0.00', on: [{ period: '2026-08', at: 'own' }] },
  ];
  for (const [lang, words] of [
    ['en', /\[22\] of the return for August 2026: 230[.,]000/],
    ['vi', /Chỉ tiêu \[22\] của tờ khai kỳ .*: 230[.,]000/],
    ['pl', /Pole \[22\] deklaracji za .*: 230.000/],
  ] as const)
    t.match(
      flat(all((await show(page, { lang })).root, 'vat-filed-place-said')[0]),
      words,
      lang
    );
});

test('issue 419 ui: [22] is asked for where the books can’t say it', async (t) => {
  const page = {
    ...FILED_NONE,
    now: {
      net: '-100000.00',
      asks: { '24a': false, '37': null, '38': null },
      asks22: true,
    },
  };
  const { root } = await show(page);
  await click(root, 'vat-filed-record');
  t.equal(lines(root)[0], '22', 'first, as on the form');
  t.equal(all(root, 'vat-filed-beside').length, 0, 'nothing beside without it');
  await onDay(root, page.today);
  await type(root, '40', '0');
  await type(root, '43', '150.000');
  await submit(root);
  t.equal(sent.length, 0, 'not saved without it');
  await type(root, '22', '50.000');
  t.ok(flat(all(root, 'vat-filed-beside')[1]).includes('150,000'), 'beside');
  await submit(root);
  t.deepEqual(
    [sent[0]?.vatFiled.carriedForwardIn, sent[0]?.vatFiled.shown],
    ['50000', { '40': '0', '43': '150000' }],
    'sent with it'
  );

  const usual = await show(FILED_NONE);
  await click(usual.root, 'vat-filed-record');
  t.notOk(lines(usual.root).includes('22'), 'any other company: not asked');
  t.end();
});

test('issue 470 ui: a journal entry on the list has no amount of Pacioli’s', (t) => {
  const { amountFor, emptyFor, keyOf, nameOfItem, sumsOf } =
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('../src/lib/vatFiledFor') as typeof import('../src/lib/vatFiledFor');
  const items = FILED_FOR_ENTRY.now!.canBe!;
  const entry = items.find((x) => x.asks)!;
  const bill = items.find((x) => !x.asks && x.way === 'favour')!;
  const state = emptyFor();
  const sums = () => sumsOf('38', 270000n, items, state);
  t.equal(amountFor(entry, '38', sums()), 0n, 'a tick fills in nothing');
  t.ok(amountFor(bill, '38', sums()) > 0n, 'as it does for a bill');
  state.amounts[keyOf(entry)] = '';
  t.notOk(sums().done, 'the owner has to type it');
  state.amounts[keyOf(entry)] = '270000';
  t.deepEqual([sums().wrong, sums().done], [{}, true], 'any amount will do');
  const name = nameOfItem(entry, 'en', (key, x) => `${key} ${x?.document}`);
  t.equal(name, 'vatFiled.for.rateEntry JV-1001', 'by its name');
  t.end();
});

test('issue 403 ui: put back what the page needed', (t) => {
  takeBack(t, before, shared);
});
