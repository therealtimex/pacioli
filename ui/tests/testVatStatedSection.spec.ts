/**
 * Issue 455: the part of the VAT return's page where the owner states [37] and
 * [38], the server mocked: what it shows, asks and sends in each state.
 */
import path from 'path';
import test from 'tape';
import * as terms from '../src/lib/fctChoices';
import { FILED, FILED_NONE } from '../gallery/sample/vatFiled';
import { VAT_RETURN_OCTOBER } from '../gallery/sample/vatReturn';
import type { VatNamedFor, VatReturn } from '../src/lib/vatReturn';
import { filledFrom, resultOf, statedIn } from '../src/lib/vatStated';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const SECTION = path.resolve(
  __dirname,
  '../src/components/VatStatedSection.vue'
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

const three: VatNamedFor = {
  line: '37',
  amounts: [{ period: '2026-08', amount: '3000000.00' }],
};
const NAMED: VatReturn = { ...VAT_RETURN_OCTOBER, namedFor: [three] };
const stated = (more: Any = {}): VatReturn =>
  ({
    ...VAT_RETURN_OCTOBER,
    choices: {
      adjustmentDown: {
        ...{ from: 'saved', value: '3000000.00', savedOn: '2026-11-12' },
        ...{ by: 'Lan Nguyen', reason: 'Because', since: null },
        ...{ namedThen: [three], namedNow: [three] },
        ...more,
      },
    },
  } as Any);

let sent: Any[] = [];
/** What was given the focus and brought into view. */
let focused: Any[] = [];
let answer: () => unknown = () => ({ changed: true });
async function show(ret: VatReturn, o: Any = {}) {
  const s = ses();
  s.signIn('synthetic-owner-key', 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, { lang: o.lang ?? 'en' });
  sent = [];
  focused = [];
  answer = () => ({ changed: true });
  let [reloads, used] = [0, 0];
  const root = (await mountPage(SECTION, {
    props: {
      ret,
      page: o.page ?? FILED_NONE,
      owner: o.owner ?? true,
      filled: o.filled,
      toLines: o.toLines,
      onFilled: () => used++,
      reload: async () => {
        reloads++;
      },
    },
    mocks: {
      'lib/fctChoices': { ...terms, focusTarget: (n: Any) => focused.push(n) },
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
  await settle(6);
  return {
    root: (root.root ?? root) as TestNode,
    reloads: () => reloads,
    used: () => used,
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
const field = (root: TestNode, id: string) =>
  allNodes(root).find((n) => n.props?.id === id);
const type = (root: TestNode, id: string, value: string) =>
  fire(field(root, id), 'onInput', { target: { value } });
const send = (root: TestNode) =>
  fire(all(root, 'vat-stated-form')[0], 'onSubmit');

test('issue 455: the named amount, taken over by a press', async (t) => {
  const { root, reloads } = await show(NAMED);
  t.match(flat(all(root, 'vat-stated-none')[0]), /haven’t stated any/);
  await click(root, 'vat-stated-open');
  t.equal(field(root, 'vat-stated-37')?.props.value, '', 'empty at first');
  const beside = all(root, 'vat-stated-named').map(flat);
  t.match(beside[0], /Pacioli names 3,000,000 đồng \(from August 2026\)/);
  t.match(beside[1], /names no amount/);
  t.equal(all(root, 'vat-stated-result').length, 0, 'no result of nothing');
  await click(root, 'vat-stated-take');
  t.equal(field(root, 'vat-stated-37')?.props.value, '3,000,000');
  t.match(flat(all(root, 'vat-stated-result')[0]), /To pay \[40\]: 53,000,000/);
  t.equal(all(root, 'vat-stated-reason').length, 0, 'no reason to give');
  await send(root);
  const [body] = sent;
  t.deepEqual(body.vatLines, {
    period: NAMED.period,
    lines: { '37': '3000000', '38': null },
    asNamed: true,
  });
  t.equal(body.approverKind, 'human');
  t.equal(body.reason, 'Matched what Pacioli named when stated');
  t.equal(reloads(), 1, 'the return is read again');
  t.match(flat(all(root, 'vat-stated-status')[0]), /^Saved\./);
  t.end();
});

test('issue 455: another amount, 0, and what can’t be read', async (t) => {
  const { root } = await show(NAMED);
  await click(root, 'vat-stated-open');
  await send(root);
  t.equal(sent.length, 0, 'nothing given: nothing sent');
  t.match(flat(all(root, 'vat-stated-form')[0]), /Give a figure for/);
  await type(root, 'vat-stated-37', '12a');
  await send(root);
  t.equal(sent.length, 0, 'not a figure');
  await type(root, 'vat-stated-37', '0');
  t.equal(all(root, 'vat-stated-reason').length, 1, '0 needs a reason too');
  await send(root);
  t.equal(sent.length, 0, 'not without it');
  await type(root, 'vat-stated-reason', 'Our accountant said so');
  await send(root);
  t.deepEqual(sent[0].vatLines.lines, { '37': '0', '38': null }, '0, not none');
  t.notOk('asNamed' in sent[0].vatLines, 'and not as named');
  t.equal(sent[0].reason, 'Our accountant said so');
  t.end();
});

test('issue 455: a link fills in and saves nothing', async (t) => {
  const { root, used } = await show(NAMED, { filled: { '37': '2000000' } });
  t.equal(sent.length, 0);
  t.match(flat(all(root, 'vat-stated-link')[0]), /aren’t saved/);
  t.equal(field(root, 'vat-stated-37')?.props.value, '2,000,000');
  t.equal(field(root, 'vat-stated-38')?.props.value, '', 'the other is empty');
  await click(root, 'vat-stated-cancel');
  t.equal(used(), 1, 'the address loses them');
  t.equal(sent.length, 0, 'and nothing was sent');
  const other = await show(NAMED, { owner: false, filled: { '37': '2' } });
  t.equal(all(other.root, 'vat-stated').length, 0, 'nothing for a reader');
  t.deepEqual(filledFrom({ line37: '5', line38: '-1' }), { '37': '5' });
  t.end();
});

test('issue 455: a link leaves the other stated line as it is', async (t) => {
  const down = NAMED.namedFor;
  const both = (reason: string): VatReturn => {
    const ret = stated({ value: null, namedNow: down }) as Any;
    ret.choices.adjustmentUp = {
      ...{ from: 'saved', value: '40000.00', savedOn: '2026-11-12', reason },
      ...{ by: 'Lan Nguyen', since: null, namedThen: [], namedNow: down },
    };
    delete ret.choices.adjustmentDown;
    return { ...ret, namedFor: down };
  };
  const { root } = await show(both('Our accountant'), {
    filled: { '37': '3000000' },
  });
  t.equal(field(root, 'vat-stated-38')?.props.value, '40,000', '[38] stays');
  await send(root);
  t.deepEqual(
    [sent[0]?.vatLines.lines, sent[0]?.reason],
    [{ '37': '3000000', '38': '40000' }, 'Our accountant'],
    'both are saved, with the reason that the owner gave for [38]'
  );
  const other = await show(both('Our accountant'), { filled: { '37': '5' } });
  await send(other.root);
  t.equal(sent.length, 0, 'another figure than named needs its own reason');
  t.end();
});

test('issue 455: what was stated, for the form that records it', (t) => {
  t.deepEqual(statedIn(stated()), { '37': '3000000.00' });
  t.deepEqual(statedIn(stated({ value: '0.00' })), { '37': '0.00' }, '0 too');
  t.deepEqual(statedIn(stated({ from: 'beforeFiled' })), {});
  t.deepEqual(statedIn(stated({ from: 'none', value: null })), {});
  t.deepEqual(statedIn(NAMED), {});
  t.end();
});

test('issue 455: stated, changed since, taken back', async (t) => {
  const { root } = await show(stated());
  t.match(flat(all(root, 'vat-stated-line')[0]), /\[37\]: 3,000,000 đồng/);
  t.match(
    flat(all(root, 'vat-stated-by')[0]),
    /Lan Nguyen on 2026-11-12: Because/
  );
  t.match(flat(all(root, 'vat-stated-older')[0]), /before 0\.4\.90/);
  t.equal(all(root, 'vat-stated-changed').length, 0);
  t.equal(flat(all(root, 'vat-stated-open')[0]), 'Change');
  await click(root, 'vat-stated-open');
  await click(root, 'vat-stated-take-back');
  t.deepEqual(sent[0].vatLines, {
    period: VAT_RETURN_OCTOBER.period,
    lines: { '37': null, '38': null },
  });
  t.match(flat(all(root, 'vat-stated-status')[0]), /^Taken back/);

  const now = { ...three, amounts: [{ period: '2026-08', amount: '2500000' }] };
  const since = { less: [{ period: '2026-08', amount: '500000.00' }] };
  const later = await show(stated({ namedNow: [now], since }));
  const says = flat(all(later.root, 'vat-stated-changed')[0]);
  t.match(says, /500,000 đồng less is named for \[37\].*too high here/);
  t.match(says, /named 3,000,000 đồng then, and names 2,500,000 đồng now/);
  t.equal(flat(all(later.root, 'vat-stated-open')[0]), 'Review');

  const zero = await show(stated({ value: '0.00' }));
  t.equal(all(zero.root, 'vat-stated-older').length, 0, 'not beside a 0');
  t.match(
    flat(all(zero.root, 'vat-stated-less')[0]),
    /named again on the next/
  );
  t.end();
});

test('issue 455: recorded as filed, a reader, a broken entry', async (t) => {
  const filed = await show(stated({ from: 'beforeFiled' }), { page: FILED });
  t.match(flat(all(filed.root, 'vat-stated-history')[0]), /Only the record/);
  t.equal(all(filed.root, 'vat-stated-open').length, 0, 'no fields any more');
  const none = await show(VAT_RETURN_OCTOBER, { page: FILED });
  t.equal(all(none.root, 'vat-stated').length, 0, 'nothing without history');
  const reader = await show(stated(), { owner: false });
  t.equal(all(reader.root, 'vat-stated-line').length, 1, 'a reader sees it');
  t.equal(all(reader.root, 'vat-stated-open').length, 0, 'and can’t change it');
  const odd = await show(
    stated({ from: 'none', value: null, unchecked: true })
  );
  t.match(flat(all(odd.root, 'vat-stated-unchecked')[0]), /can’t check them/);
  t.equal(all(odd.root, 'vat-stated-line').length, 0);
  t.end();
});

test('issue 455: a refusal stays on the form', async (t) => {
  const { root } = await show(NAMED);
  await click(root, 'vat-stated-open');
  await click(root, 'vat-stated-take');
  answer = () => new Error('Refused');
  await send(root);
  t.equal(flat(all(root, 'vat-stated-error')[0]), 'Refused');
  t.equal(field(root, 'vat-stated-37')?.props.value, '3,000,000', 'kept');
  const { ApiError } =
    require('../src/lib/apiError') as typeof import('../src/lib/apiError');
  for (const [where, words] of [
    ['asNamed', /has changed since you opened this page/],
    ['period', /recorded as filed/],
    ['lines.37', /Check the amounts and save again/],
  ] as const) {
    const it = await show(NAMED);
    await click(it.root, 'vat-stated-open');
    await click(it.root, 'vat-stated-take');
    answer = () =>
      new ApiError(400, 'VALIDATION_ERROR', 'Its words', {
        field: `vatLines.${where}`,
      });
    await send(it.root);
    const said = flat(all(it.root, 'vat-stated-error')[0]);
    t.match(said, /^Nothing was saved\. /, `${where}: plain first`);
    t.match(said, words, where);
    t.match(said, /Details for support: VALIDATION_ERROR: Its words$/);
    t.equal(it.reloads(), where === 'asNamed' ? 1 : 0, 'read again if changed');
  }
  t.end();
});

test('issue 455: what the return becomes', (t) => {
  const of = (d: bigint | null, u: bigint | null) =>
    resultOf(FILED_NONE, NAMED, { '37': d, '38': u })?.map(
      (x) => `${x.id} ${x.value}`
    );
  t.deepEqual(of(3_000_000n, null), ['40 53000000']);
  t.deepEqual(of(null, 60_000_000n), ['41 10000000', '43 10000000']);
  t.deepEqual(of(null, 50_000_000n), ['40 0'], 'nothing to pay is said');
  t.end();
});

test('vat stated: a link can lead to the open question', async (t) => {
  const { used } = await show(NAMED, { toLines: true });
  t.equal(used(), 1, 'followed once, then it leaves the address');
  t.deepEqual(
    focused.map((n) => [n?.props?.id, n?.props?.tabindex]),
    [['vat-stated-title', '-1']],
    'the heading takes the focus, and it can'
  );
  t.equal((await show(NAMED)).used(), 0, 'not without it');
  t.equal(focused.length, 0, 'nor the focus');
  t.equal(sent.length, 0, 'and it saves nothing');
});

test('issue 455: put back what the page needed', (t) => {
  takeBack(t, before, shared);
});
