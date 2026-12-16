/**
 * Task lp1 (Refs issues 179, 180): the notice for a return the session holds
 * and can't post: the figures, the step for the session as it stands, the
 * discard only where it is allowed and never for a cashier; and the approver's
 * line once it is discarded. Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { translate } from '../src/lib/i18n';
import { mountPage, settle, textOf } from './sfc';

const dir = path.resolve(__dirname, '../src/components/till');
const HELD = {
  invoice: 'SINV-1005',
  returnAgainst: 'SINV-1002',
  paidBack: '218.18',
  tooMuch: '8.18',
};

for (const [label, status, canDiscard, cashier, step, button] of [
  ['open', 'open', true, false, 'discard', 1],
  ['rejected', 'rejected', true, false, 'discardAsk', 1],
  ['counted', 'closingRequested', false, false, 'reject', 0],
  ['approved, not posted yet', 'approved', false, false, 'post', 0],
  ['approved, refused at posting', 'approved', true, false, 'discardAsk', 1],
  ['approved, refused, a cashier', 'approved', true, true, 'askOwner', 0],
  ['open, a cashier', 'open', true, true, 'askOwner', 0],
] as const)
  test(`issue 180: a held return, session ${label}`, async (t) => {
    const page = await mountPage(path.join(dir, 'HeldPointsReturn.vue'), {
      props: {
        held: {
          ...HELD,
          canDiscard,
          step: canDiscard
            ? 'discard'
            : status === 'approved'
            ? 'post'
            : 'reject',
        },
        batch: 'APB-0003',
        status,
        currency: 'USD',
        cashier,
        sending: false,
        error: '',
      },
    });
    await settle(2);
    const words = textOf(page.byTest('till-held-return')[0]);
    for (const part of ['SINV-1005', 'SINV-1002', '218.18', '8.18'])
      t.ok(words.includes(part), `says ${part}`);
    t.equal(
      textOf(page.byTest('till-held-step')[0]).trim(),
      translate('en', `till.held.${step}`, { invoice: 'SINV-1005' }),
      `the step: ${step}`
    );
    t.equal(
      page.byTest('till-held-discard').length,
      button,
      button ? 'with the discard' : 'no discard'
    );
    t.equal(
      page.byTest('till-held-batch').length,
      canDiscard ? 0 : 1,
      'the batch opens from here while it goes first'
    );
    page.unmount?.();
  });

for (const [step, first, cashier, button] of [
  ['after', 'SINV-1004', false, 0],
  ['keyReplaced', '', false, 0],
  ['keyReplaced', '', true, 0],
] as const)
  test(`issue 180: a held return that has to wait: ${step}, ${
    cashier ? 'a cashier' : 'the owner'
  }`, async (t) => {
    const page = await mountPage(path.join(dir, 'HeldPointsReturn.vue'), {
      props: {
        held: { ...HELD, canDiscard: false, step, first },
        batch: 'APB-0003',
        status: 'approved',
        currency: 'USD',
        cashier,
        sending: false,
        error: '',
      },
    });
    await settle(2);
    t.equal(
      textOf(page.byTest('till-held-step')[0]).trim(),
      translate('en', `till.held.${step}`, { invoice: 'SINV-1005', first }),
      'the step'
    );
    t.deepEqual(
      [
        page.byTest('till-held-discard').length,
        page.byTest('till-held-batch').length,
      ],
      [button, 0],
      'nothing to press'
    );
    page.unmount?.();
  });

test('issue 182: a held return approved with a key replaced since', async (t) => {
  const HERE = {
    ...HELD,
    canDiscard: true,
    step: 'discard',
    endsApproval: true,
    keyReplaced: true,
    outsideDrawer: [{ method: 'Transfer', amount: '218.18' }],
  };
  const page = await mountPage(path.join(dir, 'HeldPointsReturn.vue'), {
    props: {
      held: HERE,
      batch: 'APB-0003',
      status: 'approved',
      currency: 'USD',
      cashier: false,
      sending: false,
      error: '',
    },
  });
  await settle(2);
  t.equal(
    textOf(page.byTest('till-held-step')[0]).trim(),
    translate('en', 'till.held.discardKeyReplaced', { invoice: 'SINV-1005' }),
    'what it ends is said before the button is pressed'
  );
  t.equal(page.byTest('till-held-discard').length, 1, 'with the discard');
  (page.byTest('till-held-discard')[0].props.onClick as () => void)();
  await settle(2);
  t.ok(
    textOf(page.byTest('till-held-confirm')[0]).includes(
      translate('en', 'till.held.bodyKeyReplaced', { paid: '218.18' })
    ),
    'and the dialog says it ends for good'
  );
  page.unmount?.();
});
