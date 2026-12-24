/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 293, part 2: each of the three pages that name purchases not paid by
 * bank sends an answer in the name signed in, and reads its return again.
 * The form itself: testPurchaseAnswer293. Synthetic samples, server mocked.
 */
import path from 'path';
import test from 'tape';
import { HOUSEHOLD_S2A } from '../gallery/sample/household';
import { OWNER_NONE } from '../gallery/sample/householdOwner';
import { RETURNS_QTT_CASH } from '../gallery/sample/householdReturns';
import { TAX_CARD_CROSSING } from '../gallery/sample/householdTax';
import { CIT_RETURN_PAYABLE } from '../gallery/sample/citReturn';
import { ASK_PAID, NOT_BY_BANK } from '../gallery/sample/notByBank';
import { VAT_RETURN_OCTOBER } from '../gallery/sample/vatReturn';
import * as build from '../src/lib/build';
import { mountPage, settle } from './sfc';

type Any = any;
const g = globalThis as Any;
if (typeof navigator === 'undefined')
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { language: 'en', clipboard: { writeText: async () => {} } },
  });
g.window ??= {
  addEventListener() {},
  removeEventListener() {},
  matchMedia: () => ({ matches: false }),
};
const NOTICE = {
  ...NOT_BY_BANK,
  off: { rows: [], total: '0' },
  back: { rows: [], total: '0' },
  toCheck: [ASK_PAID],
};
const PAGES = [
  {
    file: 'VatReturn.vue',
    route: '/vat-return?period=2026-10',
    view: 'vat-return',
    answer: { vatReturn: { ...VAT_RETURN_OCTOBER, notByBank: NOTICE } },
  },
  {
    file: 'CitReturn.vue',
    route: '/cit-return?year=2026',
    view: 'cit-return',
    answer: {
      citReturn: {
        ...CIT_RETURN_PAYABLE,
        indicators: CIT_RETURN_PAYABLE.indicators.map((i) =>
          i.id === 'B4' ? { ...i, notByBank: NOTICE } : i
        ),
      },
    },
  },
  {
    file: 'Household.vue',
    route: '/household?from=2026-01-01&to=2026-12-31',
    view: 'household',
    answer: {
      household: {
        ...HOUSEHOLD_S2A,
        taxCard: TAX_CARD_CROSSING,
        ownerMoney: OWNER_NONE,
        returns: {
          ...RETURNS_QTT_CASH,
          settlement: { ...RETURNS_QTT_CASH.settlement!, notByBank: [NOTICE] },
        },
      },
    },
  },
];

for (const p of PAGES)
  test(`293: ${p.file} sends an answer and reads again`, async (t) => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { session, signIn } =
      require('../src/lib/session') as typeof import('../src/lib/session');
    signIn('synthetic-key', 'Lan Mẫu', 'approver', null, 'owner');
    Object.assign(session, {
      lang: 'en',
      company: { id: 'sample-vn', name: 'Mẫu', currency: 'VND' },
      companyView: { companyName: 'Mẫu', currency: 'VND', country: 'Vietnam' },
    });
    const sent: Any[] = [];
    let reads = 0;
    const page = await mountPage(
      path.resolve(__dirname, '../src/pages', p.file),
      {
        route: p.route,
        mocks: {
          'lib/build': { ...build, checkBuild: async () => false },
          'lib/useApi': {
            api: {
              view: async (_token: string, name: string) => {
                if (name === 'cit-return-choices')
                  return {
                    citReturnChoices: null,
                    cooperativeRevenueMethodAttested: false,
                  };
                if (name === 'accounts') return { accounts: [] };
                if (name === 'tax-filing')
                  return { taxFiling: { stretches: [], today: '2026-12-23' } };
                if (name !== p.view) return {};
                reads++;
                return p.answer;
              },
              purchasePaymentAnswer: async (_token: string, body: Any) => {
                sent.push(body);
                return { changed: true, bills: [ASK_PAID.bill] };
              },
            },
            token: () => 'synthetic-key',
            handleError: String,
          },
        },
      }
    );
    await settle(8);
    if (page.one('not-by-bank-toggle')) await page.click('not-by-bank-toggle');
    const ask = page.where('type', 'button').find((n) => n.props['data-ask']);
    t.ok(ask, 'the bill can be answered');
    const before = reads;
    await page.clickWhere('data-ask', ask?.props['data-ask']);
    const bank = page.where('data-answer', 'bank')[0];
    (bank.props['onUpdate:modelValue'] as Any)('bank');
    (page.one('purchase-answer')!.props.onSubmit as Any)({
      preventDefault() {},
    });
    await settle(8);
    t.same(
      sent,
      [
        {
          about: 'payment',
          answer: 'bank',
          bills: [{ invoice: ASK_PAID.bill, day: ASK_PAID.day }],
          payment: ASK_PAID.paidBy[0],
          approverId: 'Lan Mẫu',
          approverKind: 'human',
        },
      ],
      'once, in the name signed in'
    );
    t.equal(reads, before + 1, 'and the return is read again');
    page.unmount();
    t.end();
  });
