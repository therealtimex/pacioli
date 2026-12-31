/**
 * Issue 258: the 8 % VAT rate in Settings' Tax group (VatCutRow.vue), the
 * server mocked, synthetic data only (rule 9).
 * - its last day, what is still on it by name, at most ten a list;
 * - the owner's form: a last day and a legal text are needed, the whole
 *   answer is sent, and a refusal lands on its field; others only read;
 * - VatCutNotice.vue: the server's words for each line, in the reader's
 *   language.
 */
import test from 'tape';
import path from 'path';
import { ApiError } from '../src/lib/api';
import type { VatCutSettings } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { forgetCompiled, mountPage, settle } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const ROW = path.resolve(__dirname, '../src/components/VatCutRow.vue');
const FUEL = path.resolve(__dirname, '../src/components/FuelVatRow.vue');
const NOTICE = path.resolve(__dirname, '../src/components/VatCutNotice.vue');
const TOKEN = 'synthetic-owner-key-vt1-258';

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function ses() {
  if (!shared) {
    before = globalsNow();
    const g = globalThis as Any;
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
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
function as(lang: Lang = 'en') {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, { lang });
}
const w = (key: string, vars: Record<string, string> = {}) =>
  (LANGUAGES.find((l) => l.code === 'en')!.messages as Record<string, string>)[
    key
  ].replace(/\{(\w+)\}/g, (_m, k: string) => vars[k]);

let posts: Any[] = [];
let reloads = 0;
let answer: () => unknown = () => ({});
const mocks = () => ({
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': {
    api: {
      setApprovalSettings: async (_token: string, body: Any) => {
        posts.push(body);
        const out = answer();
        if (out instanceof Error) throw out;
        return out;
      },
    },
    token: () => TOKEN,
    handleError: (e: unknown) =>
      e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
  },
});
const names = (n: number, of: string) =>
  Array.from({ length: n }, (_x, i) => ({ name: `${of} ${i + 1}` }));
const VALUE: VatCutSettings = {
  inForce: true,
  through: '2026-12-31',
  basis: '174/2025/NĐ-CP',
  recorded: [],
  counts: { items: 12, recurring: 1, orders: 0, quotes: 0, drafts: 0 },
  items: names(12, 'Bàn'),
  recurring: [{ name: 'Thuê bàn' }],
  orders: [],
  quotes: [],
  drafts: [],
};
async function row(value: VatCutSettings, owner = true) {
  as();
  return mountPage(ROW, {
    mocks: mocks(),
    props: {
      value,
      owner,
      reload: async () => {
        reloads++;
        return true;
      },
    },
  });
}

test('the row: the last day, and what is still on 8 % by name', async (t) => {
  let p = await row(VALUE);
  const items = p.text('vat-cut-still-items');
  t.ok(items.includes('Bàn 10') && !items.includes('Bàn 11'), 'ten names');
  t.ok(items.includes(w('vatCutRow.more', { n: '2' }).trim()), 'and 2 more');
  const toggle = () => p.one('vat-cut-toggle-items')!;
  t.equal(toggle().props['aria-expanded'], false);
  await p.click('vat-cut-toggle-items');
  await settle(4);
  t.ok(p.text('vat-cut-all-items').includes('Bàn 12'), 'then every name');
  t.equal(toggle().props['aria-expanded'], true, 'said to a screen reader');
  await p.click('vat-cut-toggle-items');
  await settle(4);
  t.equal(p.one('vat-cut-all-items'), null, 'and back');
  t.equal(p.one('vat-cut-toggle-recurring'), null, 'a short list: no button');
  t.ok(p.text('vat-cut-still-recurring').includes('Thuê bàn'));
  t.equal(p.one('vat-cut-still-orders'), null, 'an empty list is left out');
  t.ok(p.text('setting').includes('174/2025'), 'the legal text');
  p.unmount();
  p = await row({
    ...VALUE,
    counts: { items: 0, recurring: 0, orders: 0, quotes: 0, drafts: 0 },
  });
  t.equal(p.text('vat-cut-none'), w('vatCutRow.none'));
  t.notOk(p.one('vat-cut-own-templates'), 'no template of its own to name');
  p.unmount();
  const ownTemplates = {
    names: ['GTGT 8% (riêng)', 'Thuế 8% mẫu'],
    items: names(11, 'Đèn'),
    recurring: [{ name: 'Thuê đèn' }],
  };
  const own = w('vatCutRow.own', { names: ownTemplates.names.join(', ') });
  p = await row({
    ...VALUE,
    ownTemplates,
    counts: { items: 0, recurring: 0, orders: 0, quotes: 0, drafts: 0 },
  });
  t.equal(p.text('vat-cut-own-templates'), own, 'its own templates by name');
  t.notOk(p.one('vat-cut-none'), 'and never "nothing uses 8%" beside them');
  const ownItems = p.text('vat-cut-still-ownItems');
  t.ok(ownItems.includes(w('vatCutRow.list.ownItems', { n: '11' })));
  t.ok(ownItems.includes('Đèn 10') && !ownItems.includes('Đèn 11'));
  t.ok(p.one('vat-cut-toggle-ownItems'), 'the rest by a button');
  t.ok(p.text('vat-cut-still-ownRecurring').includes('Thuê đèn'));
  p.unmount();
  p = await row({
    ...VALUE,
    ownTemplates: { names: ['Thuế 8% mẫu'], items: [], recurring: [] },
    counts: { items: 0, recurring: 0, orders: 0, quotes: 0, drafts: 0 },
  });
  t.deepEqual(
    ['own-templates', 'still', 'none'].map((x) => !!p.one(`vat-cut-${x}`)),
    [true, false, false],
    'an own template that no item uses is named, not "nothing"'
  );
  p.unmount();
  for (const inForce of [true, false]) {
    p = await row({ ...VALUE, inForce, onRevenue: true });
    const text = p.text('setting');
    t.ok(text.includes(w('vatCutRow.onRevenue')), 'VAT on its revenue');
    t.notOk(text.includes('10%'), 'never 10%');
    p.unmount();
  }
  p = await row({ ...VALUE, ownTemplates });
  t.equal(p.text('vat-cut-own-templates'), own, 'also above the lists');
  t.ok(p.one('vat-cut-still-items'), 'which stay');
  p.unmount();
  p = await row(VALUE, false);
  t.equal(p.one('setting-change'), null, "changing is the owner's only");
  t.ok(p.one('vat-cut-still-items'), 'others read the list');
  p.unmount();
  t.end();
});

test('issue 462: which of what has no VAT declared is fuel', async (t) => {
  as();
  const value = {
    through: '2026-12-31',
    basis: '19/2026/QH16, 43/2026/NQ-CP',
    ended: false,
    onRevenue: false,
    vatUnknown: null,
    lowerRate: false,
    items: names(11, 'Xăng'),
    itemGroups: [],
    recurring: [],
    orders: [{ name: 'SO-1011' }],
    quotes: [],
    drafts: [{ name: 'SINV-1043' }],
  };
  const fuel = (more: Any = {}) =>
    mountPage(FUEL, {
      mocks: mocks(),
      props: { value: { ...value, ...more } },
    });
  let p = await fuel();
  const all = p.text('fuel-vat-row');
  t.ok(all.includes('43/2026/NQ-CP'), 'the text it goes by');
  t.ok(all.includes('check that first'), 'a new text could still change it');
  t.ok(p.text('fuel-vat-next').includes('not before'));
  t.ok(
    p.before('fuel-vat-next', 'fuel-vat-still'),
    'what to do stands above the names'
  );
  t.notOk(all.includes('Xăng 11'), 'ten names');
  await p.click('fuel-vat-toggle-items');
  t.ok(p.text('fuel-vat-all-items').includes('Xăng 11'), 'then every one');
  t.ok(p.text('fuel-vat-still-drafts').includes('SINV-1043'));
  t.notOk(p.one('fuel-vat-still-quotes'), 'an empty list is left out');
  t.notOk(p.one('fuel-vat-lower-rate'));
  t.notOk(p.one('fuel-vat-unknown'));
  t.notOk(p.one('fuel-vat-still-itemGroups'));
  p.unmount();
  // Only a group has it, and no item yet: the row names that one.
  p = await fuel({
    ...{ items: [], orders: [], drafts: [] },
    itemGroups: [{ name: 'Xăng dầu' }],
  });
  t.equal(
    p.text('fuel-vat-still').trim(),
    `${w('fuelVatRow.itemGroups', { n: '1' })}Xăng dầu`
  );
  p.unmount();
  p = await fuel({ vatUnknown: 'vatMethod' });
  t.ok(p.text('fuel-vat-unknown').includes(`“${w('vatMethodRow.title')}”`));
  p.unmount();
  p = await fuel({ vatUnknown: 'microTaxGroup' });
  t.ok(
    p.text('fuel-vat-unknown').includes(`“${w('settings.microGroup.title')}”`),
    'the row that this company has'
  );
  t.ok(
    p.before('fuel-vat-unknown', 'fuel-vat-next'),
    'how it pays VAT comes first, when nobody has said'
  );
  p.unmount();
  p = await fuel({ ended: true, lowerRate: true });
  t.ok(p.text('fuel-vat-next').includes('Ask your accountant'));
  t.ok(p.one('fuel-vat-lower-rate'), 'an extension may cover fuel or not');
  p.unmount();
  p = await fuel({ onRevenue: true, lowerRate: true });
  const next = p.text('fuel-vat-next');
  t.ok(next.includes('don’t set what you sell to 10%'));
  t.ok(next.includes('Tell your agent which of these are fuel'));
  t.notOk(p.one('fuel-vat-lower-rate'), 'no rate to choose for it');
  p.unmount();
  t.end();
});

test("the owner's form: what is needed, what is sent, what is refused", async (t) => {
  const p = await row(VALUE);
  const type = async (id: string, value: string) => {
    (p.one(id)!.props.onInput as Any)({ target: { value } });
    await settle(4);
  };
  const save = async (reason = 'Nghị quyết mới') => {
    await type('setting-reason', reason);
    (p.one('setting-edit')!.props.onSubmit as Any)({ preventDefault() {} });
    await settle(8);
  };
  posts = [];
  reloads = 0;
  await p.click('setting-change');
  await settle(4);
  t.ok(p.one('vat-cut-form-0'), 'one empty extension to fill');
  await type('vat-cut-basis-0', 'Nghị quyết mẫu 999/2026/QH16');
  await save();
  t.equal(posts.length, 0, 'no last day: not sent');
  t.ok(p.text('vat-cut-form-0').includes(w('vatCutRow.need.through')));
  await type('vat-cut-through-0', '2027-06-30');
  answer = () =>
    new ApiError(400, 'VALIDATION_ERROR', 'no', {
      field: 'vatCutExtensions.cuts[0].through',
    });
  await save();
  t.deepEqual(posts[0]?.vatCutExtensions, {
    cuts: [{ through: '2027-06-30', basis: 'Nghị quyết mẫu 999/2026/QH16' }],
  });
  t.equal(posts[0]?.approverKind, 'human', 'as a Human, with the reason');
  t.equal(posts[0]?.reason, 'Nghị quyết mới');
  t.ok(
    p.text('vat-cut-form-0').includes(w('vatCutRow.wrong.through')),
    'refused: said at its field'
  );
  answer = () => ({
    vatCutExtensionsRequest: { changed: true, actionId: 'APA-258', words: 'x' },
  });
  await save();
  t.equal(reloads, 1, 'the page reads the settings again');
  t.ok(p.text('setting-saved').includes('APA-258'));
  p.unmount();
  t.end();
});

test('after the rate ended: change them now; an extension still to come', async (t) => {
  let p = await row(VALUE);
  t.equal(p.text('vat-cut-next'), w('vatCutRow.next'));
  t.equal(p.one('vat-cut-again'), null);
  p.unmount();
  const next = { from: '2027-02-01', through: '2027-06-30', basis: 'Mẫu 9' };
  const ended = { ...VALUE, inForce: false, recorded: [next] };
  p = await row({ ...ended, today: '2027-01-20' });
  t.equal(p.text('vat-cut-next'), w('vatCutRow.nextEnded'));
  const again = p.text('vat-cut-again');
  t.ok(
    /^Applies again from .*2027.* to .*2027.* \(Mẫu 9\)$/.test(again),
    again
  );
  p.unmount();
  p = await row({ ...ended, today: '2027-07-01' });
  t.equal(p.one('vat-cut-again'), null, 'over as well: not still to come');
  p.unmount();
  // While 8% applies: one after a gap is named, one that goes on isn't.
  const running = { ...VALUE, today: '2026-12-28', recorded: [next] };
  p = await row(running);
  t.ok(p.text('vat-cut-again').includes('Mẫu 9'));
  p.unmount();
  p = await row({
    ...running,
    through: '2027-06-30',
    recorded: [{ ...next, from: '2027-01-01' }],
  });
  t.equal(p.one('vat-cut-again'), null, 'its last day is the row’s own');
  p.unmount();
  t.end();
});

test('the notice says each line in the reader’s language', async (t) => {
  const cut = {
    side: 'sales',
    invoiceDate: '2027-01-05',
    through: '2026-12-31',
    basis: 'x',
    ended: false,
    message: 'en words',
    lines: [
      {
        line: 1,
        item: 'Bàn',
        tax: 'VAT-8-OUT',
        usual: 'VAT-10-OUT',
        day: '2026-12-30',
        of: 'stated',
        ended: false,
        words: { en: 'en words', vi: 'lời tiếng Việt', pl: 'po polsku' },
      },
    ],
  };
  as('vi');
  let p = await mountPage(NOTICE, { mocks: mocks(), props: { cut } });
  t.equal(p.text('vat-cut-line'), 'lời tiếng Việt');
  t.equal(p.one('vat-cut-document'), null, 'one invoice: no name');
  p.unmount();
  as('en');
  p = await mountPage(NOTICE, {
    mocks: mocks(),
    props: { cut: { ...cut, ended: true }, name: 'SINV-1001' },
  });
  t.equal(p.text('vat-cut-document'), 'SINV-1001');
  t.ok(p.text('vat-cut').includes(w('vatCut.titleEnded')));
  p.unmount();
  t.end();
});

test('goods that left at 8 %, now at 10 %: what to do, where it is read', async (t) => {
  const line = {
    line: 1,
    of: 'shipment',
    part: false,
    words: { en: 'en words', vi: 'lời tiếng Việt', pl: 'po polsku' },
  };
  const left = { issued: false, lines: [line] };
  const show = async (props: Record<string, unknown>) => {
    const p = await mountPage(NOTICE, { mocks: mocks(), props });
    const said = {
      title: p.text('vat-cut-left').includes(w('vatCutLeft.title')),
      line: p.text('vat-cut-line'),
      todo: p.text('vat-cut-left-do'),
      part: Boolean(p.one('vat-cut-left-part')),
      name: p.one('vat-cut-document') && p.text('vat-cut-document'),
      unchecked: p.text('vat-cut-left').includes(w('vatCutLeft.unchecked')),
    };
    p.unmount();
    return said;
  };
  as('en');
  t.deepEqual(await show({ left, context: 'approval' }), {
    title: true,
    line: 'en words',
    todo: w('vatCutLeft.approval'),
    part: false,
    name: null,
    unchecked: true,
  });
  t.deepEqual(
    await show({
      left: { ...left, lines: [line, { ...line, line: 2, part: true }] },
      context: 'batch',
      name: 'SINV-1002',
    }).then((s) => [s.todo, s.part, s.name]),
    [w('vatCutLeft.batch'), true, 'SINV-1002']
  );
  const draft = await show({ left, context: 'draft' });
  t.equal(draft.todo, w('vatCutLeft.draft'));
  t.doesNotMatch(draft.todo, /reject/, 'a draft may have no request');
  const issued = await show({
    left: { issued: true, lines: [{ ...line, part: true }] },
    context: 'approval',
  });
  t.deepEqual([issued.todo, issued.part], [w('vatCutLeft.issued'), false]);
  t.doesNotMatch(issued.todo, /draft the invoice again/);
  t.match(issued.todo, /rejecting it doesn’t correct that invoice/);
  as('vi');
  t.equal((await show({ left, context: 'approval' })).line, 'lời tiếng Việt');
  t.end();
});

test('teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
