/**
 * Task lp1 (Refs issue 180): the till's return screen says a sale paid with
 * loyalty points can't be returned yet as soon as it is picked, posted or
 * not, with no quantities to fill in and nothing to send. Synthetic data.
 */
import path from 'path';
import test from 'tape';
import type { ReturnSource } from '../src/lib/till';
import { translate } from '../src/lib/i18n';
import { session } from '../src/lib/session';
import { allNodes, mountPage, settle, textOf } from './sfc';

const form = path.resolve(__dirname, '../src/components/till/ReturnForm.vue');
const SOURCE: ReturnSource = {
  invoice: 'SINV-1002',
  customer: 'Sample member',
  sameSession: false,
  posted: true,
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

for (const [label, extra, shown] of [
  ['paid with points', { redeemedPoints: true }, 'points'],
  [
    'paid with points, not posted',
    { redeemedPoints: true, posted: false },
    'points',
  ],
  [
    'of this session, with points',
    { redeemedPoints: true, sameSession: true },
    'same',
  ],
  ['no points', {}, null],
] as const)
  test(`issue 180: the return screen, a sale ${label}`, async (t) => {
    const page = await mountPage(form, {
      props: {
        session: 'TILL-0002',
        currency: 'USD',
        methods: [],
        sending: false,
      },
      mocks: {
        'lib/useApi': {
          api: {
            view: () => Promise.resolve({ source: { ...SOURCE, ...extra } }),
          },
          token: () => 'synthetic',
          handleError: String,
        },
      },
    });
    const input = page.where('id', 'till-return-invoice')[0];
    for (const h of [input?.props['onUpdate:modelValue'], input?.props.onInput])
      if (typeof h === 'function')
        (h as (v: unknown) => unknown)({ target: { value: 'SINV-1002' } });
    await settle(2);
    const lookup = allNodes(page.byTest('till-return')[0]).find(
      (n) => n.tag === 'form'
    );
    (lookup!.props.onSubmit as (e: unknown) => unknown)({
      preventDefault() {},
    });
    await settle(4);
    for (const kind of ['points', 'same'])
      t.equal(
        page.byTest(`till-return-${kind}`).length,
        kind === shown ? 1 : 0,
        `${kind}: ${kind === shown ? 'shown' : 'not shown'}`
      );
    if (shown === 'points')
      for (const role of ['cashier', 'approver'] as const) {
        session.role = role;
        await settle(2);
        const [why, act] = allNodes(
          page.byTest('till-return-points')[0]
        ).filter((n) => n.tag === 'p');
        t.deepEqual(
          [
            textOf(why).trim(),
            textOf(act).trim(),
            /bold/.test(String(act.props.class)),
          ],
          [
            translate('en', 'till.return.redeemedPoints', {
              invoice: 'SINV-1002',
            }),
            translate(
              'en',
              `till.return.redeemedPointsDo${role === 'cashier' ? '' : 'Owner'}`
            ),
            true,
          ],
          `why, then what to do on its own bold line, for the ${role}`
        );
      }
    t.equal(
      page.byTest('till-return-qty').length,
      shown ? 0 : 1,
      shown ? 'no quantity to fill in' : 'returned as before'
    );
    page.unmount?.();
  });
