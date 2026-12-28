/**
 * The VAT lists of a Vietnamese company whose chart has no account with the
 * number 33311 or 1331, as in a file from Frappe Books: the page says why there
 * is no list and leads to the trial balance, instead of a table with VAT 0 or
 * an error. All data synthetic.
 */
import path from 'path';
import test from 'tape';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsAtLoad, takeBack } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const before = globalsAtLoad();
let shared: typeof import('../src/lib/session') | null = null;
const VAT = path.resolve(__dirname, '../src/pages/Vat.vue');
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;

function signIn(lang: Lang) {
  const g = globalThis as Any;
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
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  shared = require('../src/lib/session') as typeof import('../src/lib/session');
  const { session } = shared;
  before.lang ??= session.lang;
  Object.assign(session, {
    lang,
    role: 'approver',
    company: { id: 'sample', name: 'Sample', currency: 'VND' },
  });
}
const refusal = (reason?: string) =>
  Object.assign(new Error('for the agent'), {
    status: 422,
    code: 'BUSINESS_RULE_VIOLATION',
    details: { field: 'kind', reason },
  });
const open = async (kind: string, answer: () => Any) => {
  const page = await mountPage(VAT, {
    route: `/vat?kind=${kind}&from=2026-10-01&to=2026-10-31`,
    mocks: {
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': {
        api: { view: async () => answer() },
        token: () => 'synthetic-owner-key',
        handleError: (e: unknown) => String(e),
      },
    },
  });
  await settle();
  return page;
};
const flat = (n: TestNode) => textOf(n).replace(/\s+/g, ' ').trim();

test('no VAT account by its number: said, with the way to the books', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[])
    for (const [kind, number, other] of [
      ['sales', '33311', ' 1331'],
      ['purchase', '1331', '33311'],
    ]) {
      signIn(lang);
      const page = await open(kind, () => {
        throw refusal('VAT_LIST_NO_ACCOUNT');
      });
      const at = `${lang} ${kind}`;
      const notice = page.one('vat-no-account') as TestNode | null;
      const text = notice ? flat(notice) : '';
      t.ok(text.startsWith(words(lang)[`vat.noAccount.${kind}`]), `${at}: why`);
      t.ok(text.includes(number) && !text.includes(other), `${at}: ${number}`);
      const link = page.one('vat-no-account-books') as Any;
      t.equal(
        link?.props?.href,
        '/tb?from=2026-10-01&to=2026-10-31',
        `${at}: the trial balance of the same days`
      );
      // Issue 419: where the owner gives the account its number.
      t.equal(
        (page.one('vat-no-account-give') as Any)?.props?.href,
        '/vat-return',
        `${at}: the way on`
      );
      t.notOk(page.one('vat-rates'), `${at}: no table`);
      t.notOk(flat(page.root).includes('for the agent'), `${at}: no error`);
      t.notOk(
        allNodes(page.root).some(
          (n) => n.props?.['aria-controls'] === 'vat-panel'
        ),
        `${at}: the tabs lead to nothing that isn't there`
      );
      page.unmount();
    }
  t.end();
});

test('another refusal is an error as before, and a list is a list', async (t) => {
  signIn('en');
  const refused = await open('sales', () => {
    throw refusal();
  });
  t.notOk(refused.one('vat-no-account'), 'another refusal: not this notice');
  t.notOk(refused.one('vat-rates'), 'and no table');
  t.ok(/Try again|Retry/.test(flat(refused.root)), 'but the error');
  refused.unmount();
  const list = await open('sales', () => ({
    vatInvoices: {
      kind: 'sales',
      currency: 'VND',
      vatAccounts: ['33311'],
      rows: [
        {
          invoice: 'SINV-9001',
          date: '2026-10-03',
          party: 'Sample',
          rate: '10',
          net: '1000000',
          vat: '100000',
        },
      ],
      byRate: [{ rate: '10', invoices: 1, net: '1000000', vat: '100000' }],
      total: { invoices: 1, net: '1000000', vat: '100000' },
    },
  }));
  t.ok(list.one('vat-rates'), 'the table');
  t.notOk(list.one('vat-no-account'), 'and no notice');
  list.unmount();
  t.end();
});

test('tax on an account that the list doesn’t read: named, with its invoices', async (t) => {
  const row = { party: 'Sample', date: '2026-10-03', rate: 'VAT 10' };
  const account = '33311 - Thuế GTGT đầu ra';
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signIn(lang);
    const page = await open('sales', () => ({
      vatInvoices: {
        kind: 'sales',
        currency: 'VND',
        vatAccounts: [],
        rows: [
          { ...row, invoice: 'SINV-9001', net: '1000000', vat: '0' },
          { ...row, invoice: 'SINV-9002', net: '2000000', vat: '0' },
        ],
        byRate: [{ rate: 'VAT 10', invoices: 2, net: '3000000', vat: '0' }],
        total: { invoices: 2, net: '3000000', vat: '0' },
        vatElsewhere: {
          note: 'for the agent',
          vat: '300000.00',
          invoices: [
            { invoice: 'SINV-9001', account, vat: '100000' },
            { invoice: 'SINV-9002', account, vat: '200000' },
          ],
        },
      },
    }));
    const notice = page.one('vat-elsewhere') as TestNode | null;
    const text = notice ? flat(notice) : '';
    t.equal(text.split(account).length, 2, `${lang}: the account, once`);
    t.ok(/300[ ,.\u00a0\u202f]000/.test(text), `${lang}: how much`);
    t.ok(/SINV-9001.*SINV-9002/.test(text), `${lang}: the invoices`);
    t.notOk(text.includes('for the agent'), `${lang}: not the agent’s words`);
    t.notOk(page.one('vat-accounts'), `${lang}: no account is named as read`);
    t.ok(page.one('vat-rates'), `${lang}: the list stays`);
    page.unmount();
  }
  t.end();
});

test('such tax where VAT can’t be deducted: it belongs in the cost', async (t) => {
  const account = '1331 cũ';
  const bill = (invoice: string, cost: boolean) => ({
    invoice,
    account,
    vat: '20000',
    ...(cost ? { vatInCost: true } : {}),
  });
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signIn(lang);
    const say = async (invoices: Any[]) => {
      const page = await open('purchase', () => ({
        vatInvoices: {
          kind: 'purchase',
          currency: 'VND',
          vatAccounts: ['1331'],
          rows: ['PINV-9001', 'PINV-9002'].map((invoice) => ({
            invoice,
            date: '2026-10-03',
            party: 'Sample',
            rate: '8',
            net: '1000000',
            vat: '80000',
          })),
          byRate: [{ rate: '8', invoices: 2, net: '2000000', vat: '160000' }],
          total: { invoices: 2, net: '2000000', vat: '160000' },
          vatElsewhere: { note: 'for the agent', vat: '20000', invoices },
        },
      }));
      const text = flat(page.one('vat-elsewhere') as TestNode);
      page.unmount();
      return text;
    };
    const start = (key: string) => words(lang)[key].split('{')[0];
    const filled = (key: string, invoices: string) =>
      words(lang)[key].replace('{invoices}', invoices);
    // From the last value on: the words that only this sentence has.
    const end = (key: string) => words(lang)[key].split('}').pop() as string;
    const all = await say([bill('PINV-9001', true), bill('PINV-9002', true)]);
    t.ok(all.includes(end('vat.elsewhereInCost')), `${lang}: every bill`);
    t.notOk(all.includes(end('vat.elsewhere')), `${lang}: and no return`);
    const some = await say([bill('PINV-9001', true), bill('PINV-9002', false)]);
    t.ok(
      some.includes(end('vat.elsewhere')) &&
        some.includes(filled('vat.elsewhereInCostSome', 'PINV-9001')),
      `${lang}: one of two, by its name`
    );
    const none = await say([bill('PINV-9001', false)]);
    t.ok(
      none.includes(end('vat.elsewhere')) &&
        !none.includes(start('vat.elsewhereInCostSome')),
      `${lang}: none, as before`
    );
  }
  t.end();
});

test('cleanup', (t) => {
  takeBack(t, before, shared);
});
