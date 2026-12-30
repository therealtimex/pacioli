/**
 * Task lp1 (Refs issue 201, Product/UX S3-1): on Sell, the return of a sale
 * paid with points. "Check what to pay back" disables itself while it
 * checks, and focus falls to the page; the figures (or the check's error)
 * then take focus, so Tab goes on to "Record the return". So too when the
 * figures changed before the return was recorded. Only while focus is still
 * on that button or on nothing (focusAfterIfStill): Enter in a quantity
 * keeps the cashier's place. Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { session } from '../src/lib/session';
import * as focusHeading from '../src/lib/focusHeading';
import type { ReturnPreview, ReturnSource } from '../src/lib/till';
import { allNodes, mountPage, settle, waitFor } from './sfc';

const page = path.resolve(__dirname, '../src/pages/Till.vue');
const TILL = {
  name: null,
  location: null,
  customer: null,
  cashAccount: 'Cash',
  currency: 'USD',
  denominations: ['10'],
  methods: [{ name: 'Cash', type: 'Cash', account: 'Cash' }],
  canChangeRate: false,
  canEditDiscount: false,
  weightBarcode: null,
  cashBalance: '0.00',
  cashOutAccounts: [],
  openSession: 'TILL-0002',
  waitingSession: null,
  lastClose: null,
};
const SOURCE: ReturnSource = {
  invoice: 'SINV-1002',
  customer: 'Sample member',
  sameSession: false,
  posted: true,
  pointsSale: true,
  lines: [
    {
      line: 1,
      item: 'Cup',
      itemName: 'Cup',
      unit: null,
      sold: 2,
      returnable: 2,
      rate: '100.00',
    },
  ],
};
const FIGURES: Omit<ReturnPreview, 'returnAgainst'> = {
  total: '105.00',
  refund: { method: 'Cash', amount: '105.00' },
  creditedToAccount: '0.00',
  pointsBack: { points: 5, value: '5.00' },
};
const FIGURES_BOX =
  '[data-test="till-return-check-error"], [data-test="till-return-figures"]';
const BUTTON = '[data-test="till-return-send"]';

async function sell(till: {
  returnPreview: () => Promise<unknown>;
  returnSale?: () => Promise<unknown>;
}) {
  const focused: [string, string][] = [];
  const mounted = await mountPage(page, {
    route: '/till',
    mocks: {
      'lib/focusHeading': {
        ...focusHeading,
        focusAfterIfStill: async (sel: string, from: string) => {
          focused.push([sel, from]);
          return true;
        },
      },
      'lib/useApi': {
        token: () => 'synthetic-token',
        handleError: (e: unknown) => String((e as Error)?.message ?? e),
        api: {
          view: async (_tk: string, r: string) =>
            r === 'tills'
              ? { tills: [TILL] }
              : r === 'till-items'
              ? { items: [] }
              : r === 'till-return-source'
              ? { source: SOURCE }
              : {
                  session: {
                    name: 'TILL-0002',
                    status: 'open',
                    cashier: 'Sample cashier',
                    cashierLogin: 'sample-login',
                    openedAt: '2026-12-18T03:00:00Z',
                    currency: 'USD',
                    sales: [],
                  },
                },
          till: {
            returnSale: async () => ({}),
            ...till,
          },
        },
      },
    },
  });
  await waitFor(() => mounted.byTest('till-return').length > 0);
  const forms = () =>
    allNodes(mounted.byTest('till-return')[0]).filter((n) => n.tag === 'form');
  const submit = async (i: number) => {
    (forms()[i].props.onSubmit as (e: unknown) => unknown)({
      preventDefault() {},
    });
    await settle(6);
  };
  const input = mounted.where('id', 'till-return-invoice')[0];
  for (const h of [input?.props['onUpdate:modelValue'], input?.props.onInput])
    if (typeof h === 'function')
      (h as (v: unknown) => unknown)({ target: { value: 'SINV-1002' } });
  await settle(2);
  await submit(0);
  const q = mounted.byTest('till-return-qty')[0];
  (q.props['onUpdate:modelValue'] as (v: unknown) => unknown)('1');
  await settle(2);
  return { mounted, focused, submit };
}

test('issue 201 (Product/UX S3-1): after the button, the figures or the error take focus', async (t) => {
  const before = { ...session };
  const g = globalThis as unknown as { window: unknown };
  const windowBefore = g.window;
  g.window = { addEventListener() {}, removeEventListener() {} };
  Object.assign(session, {
    role: 'cashier',
    name: 'Sample cashier',
    cashier: { id: 'sample-login', fullName: 'Sample cashier' },
    lang: 'en',
    companyView: null,
  });
  try {
    // The check: the figures come back.
    const ok = await sell({
      returnPreview: async () => ({
        preview: { returnAgainst: 'SINV-1002', ...FIGURES },
      }),
    });
    await ok.submit(1);
    t.deepEqual(
      [ok.mounted.byTest('till-return-figures').length, ok.focused],
      [1, [[FIGURES_BOX, BUTTON]]],
      'the check: the figures are shown and take focus from the button'
    );
    // Recorded on them, but they changed meanwhile: shown again, focused.
    ok.focused.length = 0;
    ok.mounted.unmount?.();

    const changed = await sell({
      returnPreview: async () => ({
        preview: { returnAgainst: 'SINV-1002', ...FIGURES },
      }),
      returnSale: async () => {
        throw new ApiError(409, 'RETURN_PREVIEW_CHANGED', 'changed', {
          now: { ...FIGURES, pointsBack: { points: 6, value: '6.00' } },
        });
      },
    });
    await changed.submit(1);
    changed.focused.length = 0;
    await changed.submit(1);
    t.deepEqual(
      changed.focused,
      [[FIGURES_BOX, BUTTON]],
      'figures changed before recording: shown again, and they take focus'
    );
    changed.mounted.unmount?.();

    // The check refused: its error takes focus.
    const refused = await sell({
      returnPreview: async () => {
        throw new ApiError(409, 'RETURN_POINTS_SALE_TWICE', 'not now', {});
      },
    });
    await refused.submit(1);
    t.deepEqual(
      [
        refused.mounted.byTest('till-return-check-error').length,
        refused.focused,
      ],
      [1, [[FIGURES_BOX, BUTTON]]],
      'the check refused: its error is shown and takes focus'
    );
    refused.mounted.unmount?.();
  } finally {
    Object.assign(session, before);
    g.window = windowBefore;
  }
});
