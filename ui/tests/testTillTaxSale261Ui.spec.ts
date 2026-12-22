/**
 * Issue 261: the notice for a sale the session holds on a tax for purchases:
 * what to set, the step for the session as it stands, how it is rung up again
 * and what the counts then show; the discard only where it is allowed, never
 * for a cashier, and what it ends said before it. Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { translate } from '../src/lib/i18n';
import { mountPage, settle, textOf } from './sfc';

const HELD = {
  invoice: 'SINV-1005',
  item: 'Iced Tea',
  tax: 'Own 10 on 1331',
  takes: 'VAT-10-OUT',
  paid: [
    { method: 'Cash', amount: '30', cash: true },
    { method: 'Bank', amount: '25', cash: false },
  ],
  waiting: ['SINV-1004', 'SINV-1006'],
  canDiscard: true,
  step: 'discard',
};
const mount = async (
  status: string,
  held: Record<string, unknown> = {},
  cashier = false
) => {
  const page = await mountPage(
    path.resolve(__dirname, '../src/components/till/HeldTaxSale.vue'),
    {
      props: {
        held: { ...HELD, ...held },
        batch: 'APB-0003',
        status,
        currency: 'USD',
        cashier,
        sending: false,
        error: '',
      },
    }
  );
  await settle(2);
  const has = (name: string) => page.byTest(name).length;
  const text = (name: string) =>
    has(name) ? textOf(page.byTest(name)[0]).replace(/\s+/g, ' ').trim() : '';
  return { page, has, text };
};
const say = (key: string) =>
  translate('en', key, { invoice: 'SINV-1005', first: 'SINV-1004' });

for (const [status, held, cashier, step, discard, batch, then] of [
  ['open', {}, false, 'till.taxSale.open', 0, 0, 'here'],
  ['rejected', {}, false, 'till.taxSale.discard', 1, 0, 'next'],
  [
    'closingRequested',
    { canDiscard: false, step: 'reject' },
    false,
    'till.held.reject',
    0,
    1,
    'next',
  ],
  [
    'approved',
    { canDiscard: false, step: 'post' },
    false,
    'till.held.post',
    0,
    1,
    'next',
  ],
  ['approved', {}, false, 'till.taxSale.discard', 1, 0, 'next'],
  [
    'approved',
    { canDiscard: false, step: 'after', first: 'SINV-1004' },
    false,
    'till.held.after',
    0,
    0,
    'next',
  ],
  [
    'approved',
    { canDiscard: false, step: 'keyReplaced' },
    false,
    'till.held.overKeyReplaced',
    0,
    0,
    '',
  ],
  ['approved', {}, true, 'till.held.askOwner', 0, 0, 'next'],
] as const)
  test(`issue 261: a held sale, ${status}: ${step}`, async (t) => {
    const { page, has, text } = await mount(status, held, cashier);
    const all = text('till-held-tax-sale');
    for (const part of ['SINV-1005', 'Iced Tea', 'Own 10 on 1331'])
      t.ok(all.includes(part), `says ${part}`);
    t.equal(
      /update_item/.test(all),
      !cashier,
      cashier ? 'the fix is the owner’s' : 'and what to set'
    );
    t.equal(text('till-held-step'), say(step), 'the step');
    t.deepEqual(
      [has('till-held-discard'), has('till-held-batch')],
      [discard, batch],
      'the discard, or the batch to open first'
    );
    const again = text('till-held-then');
    if (then === 'here') {
      t.match(again, /ring it up with the same lines, day and payments/);
      t.doesNotMatch(again, /over by/, 'nothing was counted yet');
    } else if (then) {
      t.match(again, /in the next session/, 'the till was counted');
      t.match(again, /over by .*30/, 'only the cash is over');
    } else t.equal(again, '', 'nothing to ring up yet');
    if (then)
      t.match(again, /30.* by Cash.*25.* by Bank/, 'each way of paying');
    page.unmount?.();
  });

test('issue 261: what the discard ends is said before it', async (t) => {
  const ask = async (held: Record<string, unknown>) => {
    const { page, text } = await mount('approved', held);
    (page.byTest('till-held-discard')[0].props.onClick as () => void)();
    await settle(2);
    const words = text('till-held-confirm');
    page.unmount?.();
    return words;
  };
  const ends = await ask({ endsApproval: true });
  t.match(ends, /ends the session’s approval/);
  t.match(ends, /SINV-1004, SINV-1006/, 'and which sales wait with it');
  t.doesNotMatch(await ask({}), /approval|SINV-1004/, 'only where it does');
  const { page, text } = await mount('rejected', {
    takes: null,
    paid: [HELD.paid[1]],
  });
  t.match(text('till-held-tax-sale'), /set a sales tax on Iced Tea/);
  t.doesNotMatch(text('till-held-tax-sale'), /over by/, 'paid by card only');
  page.unmount?.();
});

test('issue 261: every word in every language', (t) => {
  for (const lang of ['en', 'vi', 'pl'] as const)
    for (const key of [
      ...[
        'what',
        'fix',
        'fixPick',
        'open',
        'discard',
        'againHere',
        'againNext',
        'counts',
        'paidBy',
        'button',
        'title',
        'body',
        'endsApproval',
        'waiting',
      ].map((k) => `till.taxSale.${k}`),
      'till.refusal.SESSION_HOLDS_TAX_SALE',
    ]) {
      const out = translate(lang, key, {
        invoice: 'A',
        item: 'B',
        tax: 'C',
        takes: 'D',
        paid: 'E',
        cash: 'F',
        amount: '1',
        method: 'G',
        sales: 'H',
      });
      t.ok(out !== key && !/[{}]/.test(out), `${lang} ${key}`);
    }
  t.end();
});
