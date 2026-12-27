/**
 * Task lp1 (Refs issues 179, 180): the notice for a return the session holds
 * and can't post: the figures, the step for the session as it stands, the
 * discard only where it is allowed and never for a cashier; and the approver's
 * line once it is discarded. Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { translate } from '../src/lib/i18n';
import { allNodes, mountPage, settle, textOf } from './sfc';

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

test('issue 408: approved with a sign-in the owner’s key hasn’t signed', async (t) => {
  for (const cashier of [false, true]) {
    const page = await mountPage(path.join(dir, 'HeldPointsReturn.vue'), {
      props: {
        held: { ...HELD, canDiscard: false, step: 'signIn', signIn: 'Bea' },
        batch: 'APB-0003',
        status: 'approved',
        currency: 'USD',
        cashier,
        sending: false,
        error: '',
      },
    });
    await settle(2);
    const step = textOf(page.byTest('till-held-step')[0]);
    t.ok(
      step.includes(
        cashier
          ? translate('en', 'till.held.askOwner')
          : translate('en', 'till.held.signIn')
      ),
      cashier ? 'a cashier asks the owner' : 'why nothing posts'
    );
    const at = [
      translate('en', 'till.held.signInFirst', { name: 'Bea' }),
      translate('en', 'till.held.signInCost'),
      translate('en', 'credentials.unverified.open'),
      translate('en', 'till.held.signInThen', { invoice: 'SINV-1005' }),
    ].map((words) => step.replace(/\s+/g, ' ').indexOf(words));
    t.equal(
      at.every((n, i) => n > (at[i - 1] ?? -1)),
      !cashier,
      cashier
        ? 'and sees no steps'
        : 'first the sign-in, its cost, the link, and then the discard'
    );
    t.equal(page.byTest('till-held-discard').length, 0, 'no discard yet');
    t.equal(page.byTest('till-held-batch').length, 0, 'and nothing to post');
    page.unmount?.();
  }
});

test('issue 192: a held return whose discard opens nothing else', async (t) => {
  const page = await mountPage(path.join(dir, 'HeldPointsReturn.vue'), {
    props: {
      held: {
        ...HELD,
        canDiscard: true,
        step: 'discard',
        endsApproval: true,
        keyReplaced: true,
        leavesLocked: 'SINV-1009',
      },
      batch: 'APB-0003',
      status: 'approved',
      currency: 'USD',
      cashier: false,
      sending: false,
      error: '',
    },
  });
  await settle(2);
  const step = textOf(page.byTest('till-held-step')[0]).trim();
  t.equal(
    step,
    translate('en', 'till.held.discardLeavesLocked', {
      invoice: 'SINV-1005',
      other: 'SINV-1009',
    }),
    'said before the button is pressed'
  );
  t.doesNotMatch(
    step,
    /ask for approval again|revok/i,
    'and no way is promised'
  );
  (page.byTest('till-held-discard')[0].props.onClick as () => void)();
  await settle(2);
  t.match(
    textOf(page.byTest('till-held-confirm')[0]),
    /doesn’t open SINV-1009, so the session can’t be finished yet/,
    'and in the dialog'
  );
  page.unmount?.();
});

for (const [step, canDiscard, cashier, words] of [
  ['discard', true, false, 'discardAsk'],
  ['post', false, false, 'post'],
  ['keyReplaced', false, false, 'overKeyReplaced'],
  ['discard', true, true, 'askOwner'],
] as const)
  test(`issue 192: a held return that gave back too much: ${step}, ${
    cashier ? 'a cashier' : 'the owner'
  }`, async (t) => {
    const page = await mountPage(path.join(dir, 'HeldPointsReturn.vue'), {
      props: {
        held: { ...HELD, overSale: true, canDiscard, step },
        batch: 'APB-0003',
        status: 'approved',
        currency: 'USD',
        cashier,
        sending: false,
        error: '',
      },
    });
    await settle(2);
    const all = textOf(page.byTest('till-held-return')[0]);
    t.ok(/more than was paid/.test(all) && !/points/.test(all), 'says why');
    t.equal(
      textOf(page.byTest('till-held-step')[0]).trim(),
      translate('en', `till.held.${words}`, { invoice: 'SINV-1005' }),
      `the step: ${words}`
    );
    t.deepEqual(
      [
        page.byTest('till-held-discard').length,
        page.byTest('till-held-then').length,
      ],
      [
        canDiscard && !cashier ? 1 : 0,
        step !== 'keyReplaced' && !cashier ? 1 : 0,
      ],
      'the discard, and what to do after it, only where they apply'
    );
    page.unmount?.();
  });

test('issue 192: after the discard: make the return again once, hand over nothing', async (t) => {
  const row = {
    invoice: 'SINV-1005',
    returnAgainst: 'SINV-1002',
    method: 'Transfer',
    amount: '218.18',
  };
  const says = async (rows: unknown[]) => {
    const page = await mountPage(path.join(dir, 'OutsideBooks.vue'), {
      props: { rows, currency: 'USD' },
    });
    await settle(2);
    const words = textOf(page.byTest('till-outside-books')[0]);
    page.unmount?.();
    return words;
  };
  const record = translate('en', 'till.outsideBooks.record');
  const over = await says([{ ...row, tooMuch: '8.18' }]);
  const step =
    /If it hasn’t been made again yet, make the return again once.* Hand over nothing: the customer already has the money/;
  t.match(over, step, 'by bank: the step');
  t.match(over, /Record the other .*8\.18/, 'and the rest is recorded');
  const cash = await says([
    { ...row, method: 'Cash', tooMuch: '8.18', cash: true },
  ]);
  t.match(cash, step, 'in cash: the same step');
  t.match(cash, /next count will be over/, 'and what the next count shows');
  t.doesNotMatch(cash, /Record the other/, 'nothing to record by hand');
  t.notOk(over.includes(record), 'not the whole 218.18 as well');
  const points = await says([row]);
  t.ok(points.includes(record), 'a points return: as before');
  t.doesNotMatch(points, /again|Hand over/, 'it is not made again');

  // Made again: what is left, and how loudly.
  const bank = { ...row, tooMuch: '8.18', madeAgain: 'SINV-1009' };
  const inCash = {
    ...bank,
    invoice: 'SINV-1006',
    method: 'Cash',
    cash: true,
    madeAgain: 'SINV-1010',
  };
  const look = async (rows: unknown[]) => {
    const page = await mountPage(path.join(dir, 'OutsideBooks.vue'), {
      props: { rows, currency: 'USD' },
    });
    await settle(2);
    const out = {
      tone: allNodes(page.root).find((n) => n.props['data-tone'])?.props[
        'data-tone'
      ],
      words: textOf(page.byTest('till-outside-books')[0])
        .replace(/\s+/g, ' ')
        .trim(),
    };
    page.unmount?.();
    return out;
  };
  const line = 'SINV-1006 was made again as SINV-1010.';
  t.deepEqual(
    await look([inCash]),
    { tone: undefined, words: line },
    'in cash: one plain line'
  );
  const left = await look([inCash, bank]);
  t.equal(left.tone, 'info', 'only the rest by bank is left: a note');
  t.ok(left.words.endsWith(line), 'and the line under it');
  t.match(left.words, /again as SINV-1009\. If the other .*8\.18/, 'the rest');
  const other = await look([{ ...inCash, otherWay: true }]);
  t.equal(other.tone, 'warn', 'recorded another way: a warning');
  t.match(
    other.words,
    /again as SINV-1010, but recorded with another payment method .* has to correct it/,
    'and who corrects it'
  );
  for (const madeAgain of [undefined, 'SINV-1009']) {
    const none = await look([{ ...bank, tooMuch: '0.00', madeAgain }]);
    t.doesNotMatch(none.words, /other/, 'no amount known: none is said');
  }
  const mixed = await look([bank, { ...row, invoice: 'X-1', tooMuch: '8.18' }]);
  t.equal(mixed.tone, 'warn', 'one still to be made again: a warning');
  t.ok(
    mixed.words.indexOf('X-1') < mixed.words.indexOf('SINV-1005'),
    'and that one first'
  );
});

test('issue 213: a held return saved with a positive quantity says that, in every language', async (t) => {
  const held = {
    ...HELD,
    tooMuch: '0.00',
    overSale: true,
    positive: true,
    canDiscard: true,
    step: 'discard',
    outsideDrawer: [{ method: 'Transfer', amount: '218.18' }],
  };
  const page = await mountPage(path.join(dir, 'HeldPointsReturn.vue'), {
    props: {
      held,
      batch: 'APB-0003',
      status: 'approved',
      currency: 'USD',
      cashier: false,
      sending: false,
      error: '',
    },
  });
  await settle(2);
  const words = textOf(page.byTest('till-held-return')[0]);
  t.match(words, /saved with a positive quantity/, 'says why');
  t.match(
    words,
    /hand over only what the new return gives back beyond/,
    'next'
  );
  t.doesNotMatch(
    words,
    /more than was paid|too much|Hand over nothing|0\.00/,
    'not that it gave back too much'
  );
  await (page.byTest('till-held-discard')[0].props.onClick as () => unknown)();
  await settle(2);
  const asked = textOf(page.byTest('till-held-outside')[0]);
  t.match(asked, /218\.18.* paid back by/, 'what is not recorded');
  t.match(asked, /hand over only what the new return gives back beyond/);
  page.unmount?.();

  const books = await mountPage(path.join(dir, 'OutsideBooks.vue'), {
    props: {
      rows: ['Transfer', 'Cash'].map((method) => ({
        invoice: 'SINV-1005',
        returnAgainst: 'SINV-1002',
        method,
        amount: '218.18',
        tooMuch: '0.00',
        positive: true,
        ...(method === 'Cash' ? { cash: true } : {}),
      })),
      currency: 'USD',
    },
  });
  await settle(2);
  const left = textOf(books.byTest('till-outside-books')[0]);
  t.equal(left.match(/already has the .*?218\.18/g)?.length, 2, 'both rows');
  t.doesNotMatch(left, /Hand over nothing|the other|by the new return/);
  books.unmount?.();

  for (const lang of ['en', 'vi', 'pl'] as const)
    for (const key of [
      'till.held.whatPositive',
      'till.held.positiveThen',
      'till.held.inBatchPositive',
      'till.held.outsidePositive',
      'till.outsideBooks.againPositive',
      'till.outsideBooks.againPositiveCash',
    ]) {
      const out = translate(lang, key, {
        invoice: 'A',
        sale: 'B',
        paid: '1',
        amount: '1',
        method: 'C',
      });
      t.ok(out !== key && !/[{}]/.test(out), `${lang} ${key}`);
    }

  const { tillRefusalText } = await import('../src/lib/useTillSend');
  const { ApiError } = await import('../src/lib/api');
  t.match(
    tillRefusalText(
      new ApiError(409, 'SESSION_HOLDS_POINTS_RETURN', 'x', { ...held })
    ) ?? '',
    /saved with a positive quantity/,
    'and so does a close'
  );
});

test('issue 192: a return refused at the till says what to do with the customer there', async (t) => {
  const { tillRefusalText } = await import('../src/lib/useTillSend');
  const { ApiError } = await import('../src/lib/api');
  const refusal = (details: Record<string, unknown>) =>
    tillRefusalText(
      new ApiError(409, 'RETURN_OVER_SALE', 'x', {
        returnAgainst: 'SINV-1002',
        gives: '109.99',
        most: '54.99',
        ...details,
      })
    ) ?? '';
  const earlier = { earlier: 'SINV-1004', gave: '109.99', paid: '55.00' };
  for (const [what, details, says, not] of [
    ['an earlier one', earlier, /Return everything .* 54\.99/, /owner/],
    [
      'all that is left',
      { after: ['SINV-1004'] },
      /accountant/,
      /in one|owner/,
    ],
    [
      'nothing is left',
      { after: ['SINV-1004'], most: '0.00' },
      /already gave back its whole price/,
      /0\.00|yet/,
    ],
    ['one item', {}, /everything that is left/, /owner/],
  ] as [string, Record<string, unknown>, RegExp, RegExp][]) {
    const words = refusal(details);
    t.ok(words.startsWith('Pay nothing back'), `${what}: first, no cash`);
    t.match(words, says, 'then what to do');
    t.doesNotMatch(words, not, 'and nothing that can’t work');
  }
  for (const part of ['SINV-1004', 'SINV-1002', '109.99', '55.00'])
    t.ok(refusal(earlier).includes(part), `the earlier return: ${part}`);
});
