/**
 * Issue 287, part 2b: the VAT method in Settings (VatMethodRow.vue) and the
 * accountant's list of purchase VAT in the wrong place (PurchaseVat.vue), the
 * server mocked, synthetic data only (rule 9).
 */
import test from 'tape';
import path from 'path';
import { ApiError } from '../src/lib/api';
import type { VatMethodSettings } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { forgetCompiled, mountPage, settle } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const src = (file: string) => path.resolve(__dirname, '../src', file);
const TOKEN = 'synthetic-owner-key-wo1-287';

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
let previews: Any[] = [];
let preview: Any = null;
let list: Any = null;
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
      vatMethodPreview: async (_token: string, v: Any) => {
        previews.push(v);
        return { settings: preview ? { vatMethodPreview: preview } : {} };
      },
      view: async (_token: string, _name: string, query: Any) => ({
        purchaseVat: query.format === 'csv' ? { csv: 'x' } : list,
      }),
    },
    token: () => TOKEN,
    handleError: (e: unknown) =>
      e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
  },
});
const NOT_SAVED: VatMethodSettings = {
  asOf: '2026-12-22',
  earliestFrom: '2026-01-01',
  method: null,
  effectiveFrom: null,
};
async function row(value: VatMethodSettings, owner = true) {
  as();
  posts = [];
  previews = [];
  reloads = 0;
  const p = await mountPage(src('components/VatMethodRow.vue'), {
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
  const type = async (id: string, v: string) => {
    (p.one(id)!.props.onInput as Any)({ target: { value: v } });
    await settle(4);
  };
  return {
    p,
    type,
    open: async () => {
      await p.click('setting-change');
      await settle(4);
    },
    pick: async (method: string) => {
      const at = p
        .byTest('vat-method-choice')
        .find((n: Any) => n.props.value === method)!;
      (at.props.onChange as Any)({});
      await settle(8);
    },
    save: async () => {
      (p.one('setting-edit')!.props.onSubmit as Any)({ preventDefault() {} });
      await settle(8);
    },
  };
}

test('the first save: one choice, the day filled in, no reason asked', async (t) => {
  const r = await row(NOT_SAVED);
  t.equal(r.p.text('setting-value'), w('vatMethodRow.notSaved'));
  await r.open();
  t.ok(r.p.one('vat-method-first-day'), 'a change earlier: its day');
  t.equal(r.p.one('setting-reason'), null, 'no reason');
  await r.save();
  t.equal(posts.length, 0, 'nothing chosen: not sent');
  t.ok(r.p.text('setting-edit').includes(w('vatMethodRow.required')));
  answer = () => ({ changed: true, actionId: 'APA-287' });
  await r.pick('deduction');
  await r.save();
  t.deepEqual(posts[0]?.vatMethod, {
    method: 'deduction',
    effectiveFrom: '2026-01-01',
  });
  t.deepEqual(
    [posts[0]?.approverKind, posts[0]?.reason],
    ['human', w('vatMethodRow.firstReason')]
  );
  t.equal(reloads, 1, 'the page reads the settings again');
  t.ok(r.p.text('setting-saved').includes(w('vatMethodRow.name.deduction')));
  r.p.unmount();
  t.end();
});

test('before it is saved: the months and the purchases it changes', async (t) => {
  const r = await row(NOT_SAVED);
  await r.open();
  preview = {
    method: 'direct',
    effectiveFrom: '2026-01-01',
    months: ['2026-07', '2026-08', '2026-09'],
    purchases: { count: 14, vat: '3400000.00' },
  };
  await r.pick('direct');
  t.deepEqual(previews, [{ method: 'direct', effectiveFrom: '2026-01-01' }]);
  const said = r.p.text('vat-method-preview');
  t.ok(said.includes('2026-07 – 2026-09'), said);
  t.ok(said.includes(w('vatMethodRow.filed')));
  t.ok(/14 posted purchases keep their VAT/.test(said), said);
  t.equal(r.p.one('vat-method-filed-purchases'), null, 'said once');
  preview = { ...preview, months: [] };
  await r.pick('deduction');
  await r.pick('direct');
  t.ok(r.p.one('vat-method-filed-purchases'), 'no month: still asked');
  preview = {
    ...preview,
    method: 'deduction',
    months: [],
    purchases: { count: 0, vat: '0.00' },
  };
  await r.pick('deduction');
  t.equal(r.p.one('vat-method-preview'), null, 'nothing to say: not there');
  t.equal(posts.length, 0, 'asking saves nothing');
  preview = null;
  r.p.unmount();
  t.end();
});

test('a change asks for a reason; a refused day is said at the day', async (t) => {
  const r = await row({
    ...NOT_SAVED,
    method: 'deduction',
    effectiveFrom: '2026-01-01',
  });
  await r.open();
  t.equal(r.p.one('vat-method-first-day'), null);
  t.equal(r.p.one('vat-method-january'), null);
  await r.pick('direct');
  await r.save();
  t.equal(posts.length, 0, 'no reason: not sent');
  await r.type('setting-reason', 'Tờ khai 04/GTGT');
  await r.type('vat-method-from', '2025-06-01');
  t.ok(r.p.one('vat-method-january'), 'not from 1 January: said');
  answer = () =>
    new ApiError(400, 'VALIDATION_ERROR', 'no', {
      field: 'vatMethod.effectiveFrom',
      earliestFrom: '2026-01-01',
    });
  await r.save();
  t.equal(posts[0]?.reason, 'Tờ khai 04/GTGT');
  t.ok(
    r.p.text('setting-edit').includes('or the first day of a later month'),
    'said at the day'
  );
  t.ok(r.p.one('setting-edit'), 'and it stays open');
  r.p.unmount();
  const reader = await row(NOT_SAVED, false);
  t.equal(reader.p.one('setting-change'), null, "changing is the owner's only");
  reader.p.unmount();
  t.end();
});

const LINE = {
  schemaName: 'PurchaseInvoice',
  name: 'PINV-1001',
  date: '2026-08-05',
  party: 'NCC Mẫu',
  kinds: ['cost'],
  amount: '100000.00',
  notes: [],
  closed: false,
};
const EMPTY = { rows: [], total: '0.00' };
async function page(value: Any) {
  as();
  list = value;
  const p = await mountPage(src('pages/PurchaseVat.vue'), {
    route: '/purchase-vat',
    mocks: mocks(),
  });
  await settle(8);
  return p;
}

test('the list: each purchase, one step per kind, and the balance of 133', async (t) => {
  let p = await page({
    toCost: {
      rows: [
        { ...LINE, closed: true },
        { ...LINE, name: 'PINV-1002', kinds: ['goods'], notes: ['PINV-1003'] },
      ],
      total: '200000.00',
    },
    toDeduct: EMPTY,
    balance133: '150000.00',
  });
  t.equal(p.byTest('purchase-vat-row').length, 2);
  t.equal(p.byTest('purchase-vat-closed').length, 1, 'its month is closed');
  t.ok(p.text('purchase-vat-cost-rows').includes('PINV-1003'), 'its note');
  const steps = p.text('purchase-vat-steps');
  t.ok(steps.includes(w('purchaseVat.step.cost')));
  t.ok(steps.includes(w('purchaseVat.step.goods')));
  t.notOk(steps.includes(w('purchaseVat.step.asset')), 'only what is listed');
  t.notOk(steps.includes(w('purchaseVat.earlierYear')), 'all of this year');
  t.ok(p.one('purchase-vat-lower'), '133 has less: said');
  t.equal(p.one('purchase-vat-to-deduct'), null);
  t.ok(p.one('csv'), 'as a file');
  p.unmount();

  p = await page({
    toCost: { rows: [LINE], total: '100000.00' },
    toDeduct: EMPTY,
    balance133: '100000.00',
    earlierYear: true,
  });
  t.ok(p.text('purchase-vat-steps').includes(w('purchaseVat.earlierYear')));
  t.equal(p.one('purchase-vat-earlier'), null);
  p.unmount();

  p = await page({
    toCost: { rows: [{ ...LINE, kinds: ['entry'] }], total: '100000.00' },
    toDeduct: EMPTY,
    balance133: '500000.00',
    earlierVatBefore: '2026-08-01',
  });
  t.ok(p.text('purchase-vat-earlier').includes('from before 2026-08-01'));
  t.equal(p.one('purchase-vat-lower'), null);
  t.ok(
    p.text('purchase-vat-steps').includes(w('purchaseVat.step.goods')),
    'an entry may be for goods'
  );
  p.unmount();

  p = await page({
    toCost: EMPTY,
    toDeduct: { rows: [LINE], total: '100000.00' },
    balance133: '0.00',
  });
  t.equal(p.one('purchase-vat-to-cost'), null);
  const back = p.text('purchase-vat-to-deduct');
  t.ok(back.includes(w('purchaseVat.askFirst')), 'the questions come first');
  t.ok(back.includes(w('purchaseVat.deductAgain')));
  p.unmount();

  // An entry that moved too much: its own steps, on either side.
  const MOVE = {
    ...LINE,
    schemaName: 'JournalEntry',
    name: 'JV-1001',
    party: null,
    kinds: ['entry'],
    tooMuch: true,
  };
  p = await page({
    toCost: { rows: [LINE], total: '100000.00' },
    toDeduct: { rows: [MOVE], total: '100000.00' },
    balance133: '0.00',
    movedTooMuch: '100000.00',
  });
  t.equal(p.byTest('purchase-vat-too-much').length, 1, 'marked');
  t.equal(p.one('purchase-vat-lower'), null, '133 is lower by that entry');
  t.equal(p.one('purchase-vat-credit-back'), null);
  const deduct = p.text('purchase-vat-to-deduct');
  t.ok(deduct.includes(w('purchaseVat.debitBack')));
  t.notOk(deduct.includes(w('purchaseVat.deductAgain')), 'no bill to cancel');
  p.unmount();

  p = await page({
    toCost: { rows: [MOVE], total: '100000.00' },
    toDeduct: EMPTY,
    balance133: '100000.00',
  });
  const own = p.text('purchase-vat-steps');
  t.ok(own.includes(w('purchaseVat.creditBack')));
  t.ok(own.includes(w('purchaseVat.askFirst')));
  t.notOk(own.includes(w('purchaseVat.again')), 'nor here');
  t.notOk(own.includes(w('purchaseVat.step.goods')), 'and no step by kind');
  p.unmount();

  p = await page({ toCost: EMPTY, toDeduct: EMPTY, balance133: '0.00' });
  t.equal(p.text('purchase-vat-none'), w('purchaseVat.none'));
  t.equal(p.one('csv'), null, 'nothing to download');
  p.unmount();
  t.end();
});

test('were goods sold since: asked before the cancel, in each language (issue 483)', (t) => {
  // By key: what stands in the text, in this order.
  const ASKED: Record<string, Record<string, string[]>> = {
    en: {
      'purchaseVat.askFirst': [
        'First four questions: ',
        'sold or used since it was posted? With one yes',
      ],
      'purchaseVat.again': ['Four times no: cancel'],
      'purchaseVat.deductAgain': ['Four times no: cancel'],
      'purchaseVat.debitBack': ['the first three answers are no'],
      'purchaseVat.creditBack': ['the first three answers are no'],
      'vatReturn.issue.BILLS_ON_SALES_VAT': [
        'sold or used since it was posted? If so, ask your accountant before cancelling it. If not',
        'cancelled',
      ],
      'vatInCost.pricesOther': [
        'sold or used since it was posted? If so, ask your accountant before cancelling it. If not, cancel {bills}',
      ],
      'close.openAfterBills.why': [
        'sold or used since it was posted? If so, ask your accountant before cancelling it. Otherwise',
        'cancel them all',
      ],
    },
    vi: {
      'purchaseVat.askFirst': [
        'bốn câu hỏi: ',
        'đã bán hoặc sử dụng',
        'Nếu có một câu trả lời là “rồi”',
      ],
      'purchaseVat.again': ['Nếu cả bốn đều chưa: hủy'],
      'purchaseVat.deductAgain': ['Nếu cả bốn đều chưa: hủy'],
      'purchaseVat.debitBack': ['cả ba câu trả lời đầu tiên'],
      'purchaseVat.creditBack': ['cả ba câu trả lời đầu tiên'],
      'vatReturn.issue.BILLS_ON_SALES_VAT': [
        'đã bán hoặc sử dụng',
        'Nếu có, hãy hỏi kế toán trước khi hủy hóa đơn đó. Nếu chưa',
        'hãy hủy từng hóa đơn',
      ],
      'vatInCost.pricesOther': [
        'đã bán hoặc sử dụng',
        'Nếu có, hãy hỏi kế toán trước khi hủy. Nếu chưa, hãy hủy {bills}',
      ],
      'close.openAfterBills.why': [
        'đã bán hoặc sử dụng',
        'Nếu có, hãy hỏi kế toán trước khi hủy hóa đơn đó. Nếu chưa',
        'hủy tất cả',
      ],
    },
    pl: {
      'purchaseVat.askFirst': [
        'cztery pytania: ',
        'sprzedano lub zużyto',
        'Jeśli choć raz odpowiedź brzmi „tak”',
      ],
      'purchaseVat.again': ['Cztery razy „nie”: anuluj'],
      'purchaseVat.deductAgain': ['Cztery razy „nie”: anuluj'],
      'purchaseVat.debitBack': ['trzy pierwsze odpowiedzi'],
      'purchaseVat.creditBack': ['trzy pierwsze odpowiedzi'],
      'vatReturn.issue.BILLS_ON_SALES_VAT': [
        'sprzedano lub zużyto',
        'Jeśli tak, przed jej anulowaniem zapytaj księgowego. Jeśli nie',
        'zleć anulowanie',
      ],
      'vatInCost.pricesOther': [
        'sprzedano lub zużyto',
        'Jeśli tak, przed jej anulowaniem zapytaj księgowego. Jeśli nie, anuluj {bills}',
      ],
      'close.openAfterBills.why': [
        'sprzedano lub zużyto',
        'Jeśli tak, przed jej anulowaniem zapytaj księgowego. W przeciwnym razie',
        'anulował je wszystkie',
      ],
    },
  };
  for (const { code, messages } of LANGUAGES)
    for (const [key, parts] of Object.entries(ASKED[code])) {
      const text = (messages as Record<string, string>)[key];
      const at = parts.map((p) => text.indexOf(p));
      t.ok(
        at.every((x, i) => x >= 0 && (!i || x > at[i - 1])),
        `${code} ${key}: ${at.join(', ')}`
      );
    }
  t.end();
});

test('teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
