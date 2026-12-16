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
        held: { ...HELD, canDiscard },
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
    page.unmount?.();
  });
