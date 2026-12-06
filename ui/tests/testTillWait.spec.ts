/** #80: till waits, focus and customer guidance, on synthetic data only. */
import path from 'path';
import test from 'tape';
import { reactive } from 'vue';
import { ApiError } from '../src/lib/api';
import { translate, translateCount } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { allNodes, mountPage, settle } from './sfc';
import type { TestNode } from './sfc';

const pages = path.resolve(__dirname, '../src/pages');
const till = {
  name: 'Sample till',
  location: null,
  customer: null,
  cashAccount: 'Cash',
  currency: 'USD',
  denominations: ['10'],
  methods: [],
  canChangeRate: false,
  canEditDiscount: false,
  weightBarcode: null,
  cashBalance: '0.00',
  cashOutAccounts: [],
  openSession: 'TILL-0080',
  waitingSession: null,
};
const openSession = {
  name: 'TILL-0080',
  status: 'open',
  cashier: 'Sample cashier',
  cashierLogin: 'sample-login',
  openedAt: '2026-06-10T10:00:00Z',
  currency: 'USD',
  sales: [],
};
const customerWords = {
  en: 'Choose a customer: this till has no default one.',
  vi: 'Chọn khách hàng: quầy này chưa có khách hàng mặc định.',
  pl: 'Wybierz klienta: ta kasa nie ma klienta domyślnego.',
};

function mocks(lang: Lang, api: object, role = 'cashier') {
  return {
    'lib/session': {
      session: reactive({
        role,
        name: 'Sample cashier',
        cashier: { id: 'sample-login' },
        lang,
        companyView: null,
      }),
      t: (key: string, params = {}) => translate(lang, key, params),
      tn: (key: string, count: number, params = {}) =>
        translateCount(lang, key, count, params),
    },
    'lib/useApi': {
      api,
      token: () => 'synthetic-token',
      handleError: (e: unknown) =>
        e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
    },
  };
}

function fire(node: TestNode | undefined, event: string, arg: object) {
  const handlers = node?.props[event];
  for (const fn of Array.isArray(handlers) ? handlers : [handlers])
    if (typeof fn === 'function') fn(arg);
}

for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`#80 ${lang}: pricing without a default customer asks for a customer before sending`, async (t) => {
    const g = globalThis as unknown as { window: unknown };
    const before = g.window;
    g.window = { addEventListener() {}, removeEventListener() {} };
    let priced = 0;
    const page = await mountPage(path.join(pages, 'Till.vue'), {
      route: '/till',
      mocks: mocks(lang, {
        view: async (_tk: string, route: string) =>
          route === 'tills'
            ? { tills: [till] }
            : route === 'till-items'
            ? {
                items: [
                  {
                    item: 'Sample tea',
                    itemName: 'Sample tea',
                    unit: null,
                    rate: '5.00',
                    available: null,
                  },
                ],
              }
            : { session: openSession },
        till: {
          price: async () => {
            priced++;
            throw new ApiError(
              409,
              'BUSINESS_RULE_VIOLATION',
              'Value missing for Customer, Account'
            );
          },
        },
      }),
    });
    try {
      // A real cart line: add the scanner's answer through the page's controls.
      const scan = page.where('id', 'till-scan')[0];
      fire(scan, 'onInput', { target: { value: '123456' } });
      await settle();
      fire(scan, 'onKeydown', { key: 'Enter', preventDefault() {} });
      await settle();
      t.equal(
        page.byTest('till-cart-line').length,
        1,
        'the scanner added a valid cart line'
      );
      const price = page.one('till-price');
      t.ok(price, 'the sale form is available');
      await page.click('till-price');
      t.equal(priced, 0, 'no invalid pricing request sent');
      t.ok(
        allNodes(page.root).some(
          (n) => n.kind === 'text' && n.text.includes(customerWords[lang])
        ),
        customerWords[lang]
      );
    } finally {
      page.unmount();
      g.window = before;
    }
    await settle();
  });
}
