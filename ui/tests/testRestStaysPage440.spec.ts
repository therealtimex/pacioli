/**
 * Issues 440 and 480: what a reader sees first. On the approval, the warning
 * is above the costs that ask for nothing, and those fold; what is wrong with
 * other sales folds too, but for what to do. Made-up goods, the API mocked.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import {
  MADE_STAYS,
  OTHERS_TITLE,
  REST_STAYS,
  USED_STAYS,
} from '../../agent-tools/restStaysWords';
import * as agentAccess from '../src/lib/agentAccess';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import { session } from '../src/lib/session';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

const src = path.resolve(__dirname, '../src');
const LANGS = ['en', 'vi', 'pl'] as const;
const flat = (n: TestNode) => textOf(n).replace(/\s+/g, ' ').trim();
const line = (s: string) => ({ en: s, vi: s, pl: s });
const OTHERS = {
  lines: [line('Tea: other sales')],
  words: REST_STAYS.others.asked,
  title: OTHERS_TITLE,
};
const WENT = {
  schemaName: 'Shipment',
  name: 'SHPM-1002',
  date: '2026-06-05',
  cost: '700.00',
  why: 'GOODS_WENT_OUT',
  went: 'SOLD',
  costWithout: '820.00',
  off: '-120.00',
};

const cancelOf = (o: Record<string, unknown>) => ({
  id: 'APR-0440',
  kind: 'single',
  schemaName: 'Shipment',
  name: 'SHPM-1001',
  action: 'cancel',
  status: 'pending',
  effectiveStatus: 'pending',
  current: true,
  snapshotValid: true,
  contentHash: 'f'.repeat(64),
  currentContentHash: 'f'.repeat(64),
  documentStatus: 'Submitted',
  requestedBy: 'sample-agent',
  requestReason: 'Entered by mistake (sample)',
  requestedAt: '2026-06-06T02:00:00.000Z',
  draftedBy: null,
  selfApproved: false,
  decision: null,
  posted: null,
  lapsed: null,
  imbalance: null,
  postsDifferently: null,
  submitRefusals: [],
  snapshot: {
    schemaName: 'Shipment',
    name: 'SHPM-1001',
    date: '2026-06-04',
    items: [{ item: 'Tea', quantity: 1, rate: '900.00', amount: '900.00' }],
  },
  posting: [],
  postingChecked: true,
  overview: {
    kind: 'stock',
    documents: 1,
    postedCount: 0,
    byType: [],
    total: null,
    parties: { first: null, more: 0 },
    dateRange: { from: '2026-06-04', to: '2026-06-04' },
  },
  ...o,
});

async function open(row: Record<string, unknown>) {
  Object.assign(session, { role: 'approver', name: 'Lan Sample', lang: 'en' });
  const api = {
    getApproval: () => Promise.resolve({ approval: cancelOf(row) }),
    approvalSettings: () =>
      Promise.resolve({ settings: { requireSecondApprover: false } }),
    view: () => Promise.resolve({ rows: [], actions: [] }),
    waitingCount: () => Promise.resolve(0),
  };
  const page = await mountPage(path.join(src, 'pages/ApprovalDetail.vue'), {
    route: '/a/APR-0440',
    props: { id: 'APR-0440' },
    mocks: {
      'lib/useApi': {
        api,
        token: () => 'synthetic-token',
        handleError: (e: unknown) => String(e),
      },
      'lib/build': { checkBuild: () => Promise.resolve(false) },
      'lib/download': { ...download },
      'lib/focusHeading': { ...focusHeading },
      'lib/agentAccess': { ...agentAccess },
    },
  });
  await settle(8);
  return page;
}

test('issue 440: the warning is first, what asks for nothing folds below it', async (t) => {
  const was = { ...session };
  try {
    const page = await open({ restStays: OTHERS, keepsCost: [WENT] });
    const all = allNodes(page.root);
    const at = (name: string) => all.indexOf(page.one(name)!);
    t.ok(at('rest-stays') > 0 && at('rest-stays') < at('keeps-cost'), 'order');
    const warning = page.one('rest-stays')!;
    t.ok(flat(warning).includes(OTHERS_TITLE.en), 'its title');
    t.ok(flat(warning).includes('Tea: other sales'), 'its line');
    const more = page.one('rest-stays-more')!;
    t.ok(flat(more).includes('Show details'));
    t.notOk(flat(more).includes('ask your accountant before cancelling'));
    t.ok(flat(more).includes('Pacioli recorded a cost difference'));
    const fold = page.one('keeps-cost-fold')!;
    t.equal(fold.tag, 'details');
    t.notOk((fold as unknown as { open?: boolean }).open, 'shut at first');
    t.ok(flat(fold).startsWith('Later documents that keep their cost'));
    t.ok(flat(fold).includes('SHPM-1002'), 'still named');
    t.ok(flat(fold).includes('nothing has to be done again'));
    page.unmount();

    const alone = await open({ keepsCost: [WENT] });
    t.ok(alone.one('keeps-cost'), 'without a warning');
    t.equal(alone.byTest('keeps-cost-fold').length, 0, 'it stands open');
    alone.unmount();

    const USED = { lines: [line('6422')], words: USED_STAYS.amounts.asked };
    const invoiced = { ...WENT, why: 'INVOICED', invoices: ['SINV-1004'] };
    const both = await open({ usedStays: USED, keepsCost: [invoiced] });
    t.ok(both.one('used-stays') && both.one('keeps-cost'));
    t.equal(both.byTest('keeps-cost-fold').length, 0, 'nor a warning itself');
    both.unmount();

    const own = { lines: [line('Tea')], words: REST_STAYS.amounts };
    const sale = await open({ restStays: own });
    t.equal(sale.byTest('rest-stays-more').length, 0, 'an amount: all of it');
    sale.unmount();
  } finally {
    Object.assign(session, was);
  }
  t.end();
});

test('issue 440: at Month end other sales fold too, with the year end in sight', (t) => {
  const page = fs.readFileSync(path.join(src, 'pages/MonthEnd.vue'), 'utf8');
  t.ok(page.includes(':folds="!!check.data.value.restStays.title"'));
  const batch = fs.readFileSync(
    path.join(src, 'pages/BatchDetail.vue'),
    'utf8'
  );
  t.ok(batch.includes(':folds="!!item.restStays.title"'), 'in a batch too');
  const YEAR_END = {
    en: 'If any quantity or value remains at year end, ask your accountant',
    vi: 'Nếu cuối năm còn hàng hoặc còn giá trị trong kho, hãy hỏi kế toán',
    pl: 'Jeśli na koniec roku zostanie jakaś ilość albo wartość, zapytaj',
  };
  for (const lang of LANGS)
    for (const [words, name] of [
      [REST_STAYS.others.cancelled, 'sale'],
      [USED_STAYS.others.cancelled, 'use'],
    ] as const) {
      const [seen, ...rest] = words[lang].split('\n');
      t.ok(seen.includes(YEAR_END[lang]), `${lang} ${name}: in sight`);
      t.notOk(rest.join(' ').includes(YEAR_END[lang]), 'and once');
    }
  t.end();
});

test('issue 480: the stop comes first, the steps come last', (t) => {
  const STOP = { en: 'Don’t cancel', vi: 'Đừng hủy', pl: 'Niczego nie' };
  const CREDIT = {
    en: 'If the supplier hasn’t credited all those units',
    vi: 'Nếu nhà cung cấp chưa điều chỉnh giảm',
    pl: 'Jeśli dostawca nie objął korektą',
  };
  const NEVER = {
    en: 'only for units the supplier never billed.',
    vi: 'chỉ áp dụng cho hàng chưa từng có hóa đơn.',
    pl: 'którego dostawca nigdy nie zafakturował.',
  };
  for (const lang of LANGS) {
    const stop = MADE_STAYS.stop[lang].split('\n');
    const route = MADE_STAYS.route[lang].split('\n');
    t.deepEqual([stop.length, route.length], [4, 5], lang);
    t.deepEqual(stop.slice(1), route.slice(0, 3), 'the same cautions');
    t.ok(stop[0].startsWith(STOP[lang]), stop[0].slice(0, 40));
    t.ok(route[3].includes(CREDIT[lang]), 'the credit before the steps');
    t.ok(route[3].endsWith(NEVER[lang]), 'and what they are for');
    t.ok(route[4].includes('{return}'), 'the goods return to cancel');
  }
  t.end();
});
