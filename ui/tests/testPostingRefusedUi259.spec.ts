/**
 * Issue 259: approving tries the posting. The page says that it is checking,
 * what was refused and why, and fills the reason in for a rejection. Names
 * and amounts are made up.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { noAnswerOf } from '../src/lib/noAnswer';
import { postingRefusedOf } from '../src/lib/postingRefused';
import { mountPage, settle } from './sfc';

/** Signed in as an approver; the session needs a browser's language. */
function signIn() {
  if (typeof navigator === 'undefined')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en' },
    });
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { session } =
    require('../src/lib/session') as typeof import('../src/lib/session');
  Object.assign(session, {
    role: 'approver',
    name: 'Lan Sample',
    cashier: null,
    lang: 'en',
    companyView: null,
    company: { id: 'sample', name: 'Sample Roasters', currency: 'USD' },
  });
}

const PANEL = path.join(__dirname, '../src/components/DecidePanel.vue');
const WHY = 'The bill owes 5,000,000 and the payment takes 6,000,000.';
const refused = (
  place?: { at: number; of: number },
  waitsFor?: { schemaName: string; name: string }[]
) =>
  new ApiError(422, 'BUSINESS_RULE_VIOLATION', `the server's words`, {
    schemaName: 'Payment',
    name: 'PAY-0007',
    ...(waitsFor ? { waitsFor } : {}),
    postingRefused: { message: WHY, ...(place ? { place } : {}) },
  });
const BATCH = { kind: 'batch', documents: 12, debit: '9', credit: '9' };

async function panel(
  decide: (...args: unknown[]) => Promise<unknown>,
  props: Record<string, unknown> = {},
  reads: Record<string, unknown> = {}
) {
  signIn();
  const page = await mountPage(PANEL, {
    props: {
      id: 'APR-0007',
      status: 'pending',
      blockers: [],
      confirm: { kind: 'single', schemaName: 'Payment', name: 'PAY-0007' },
      quickReasons: ['decide.quick.checked'],
      ...props,
    },
    mocks: {
      'lib/useApi': {
        api: { decide, ...reads },
        token: () => 'made-up',
        handleError: String,
      },
    },
  });
  await page.click('quick-reason');
  return page;
}

test('259: while it is sent, the page says that it checks the posting', async (t) => {
  let calls = 0;
  let answer: (error: Error) => void = () => undefined;
  const page = await panel(() => {
    calls++;
    return new Promise((_, reject) => {
      answer = reject;
    });
  });
  await page.click('approve');
  t.equal(page.text('confirm-trying'), '', 'nothing before it is sent');
  // Not awaited: the answer comes further down.
  const sent = page.click('confirm-send');
  await settle(4);
  t.match(page.text('confirm-trying'), /^Checking that it posts\./, 'said');
  t.equal(
    page.one('confirm-trying')?.props.role,
    'status',
    'and announced to a screen reader'
  );
  t.deepEqual(
    [
      page.one('confirm-send')?.props['aria-disabled'],
      page.one('confirm-cancel')?.props.disabled,
    ],
    [true, true],
    'neither button is offered meanwhile'
  );
  const again = page.one('confirm-send')?.props.onClick;
  for (const press of Array.isArray(again) ? again : [again])
    void (press as (e: unknown) => unknown)({
      preventDefault: () => undefined,
      stopImmediatePropagation: () => undefined,
    });
  await settle(4);
  t.equal(calls, 1, 'and a second click sends nothing');

  answer(refused());
  await sent;
  await settle(6);
  const error = page.text('confirm-error');
  t.ok(error.includes('PAY-0007') && error.includes(WHY), 'which, and why');
  t.match(error, /Nothing was approved\./, 'and that nothing was approved');
  t.equal(page.text('confirm-trying'), '', 'no longer checking');
  t.deepEqual(
    [
      page.byTest('confirm-send').length,
      page.one('confirm-cancel')?.props['data-variant'],
    ],
    [0, 'primary'],
    'the one way on is to go back'
  );

  await page.click('confirm-cancel');
  await settle(4);
  t.equal(
    page.one('reason')?.props.value ?? page.one('reason')?.props.modelValue,
    `It can’t be posted: ${WHY}`,
    'going back fills in the reason'
  );
  t.deepEqual(
    ['approve', 'reject'].map((id) => page.one(id)?.props['data-variant']),
    ['outline', 'destructive'],
    'and rejecting is the clear next step'
  );
  page.unmount();
});

test('259: the reason filled in is sent with the rejection', async (t) => {
  const sent: { decision: string; reason: string }[] = [];
  const page = await panel(async (_token, _id, body) => {
    sent.push(body as { decision: string; reason: string });
    if (sent.length === 1) throw refused();
    return { replayed: false };
  });
  for (const step of [
    'approve',
    'confirm-send',
    'confirm-cancel',
    'reject',
    'confirm-send',
  ]) {
    await page.click(step);
    await settle(6);
  }
  t.deepEqual(
    sent.map(({ decision, reason }) => [decision, reason]),
    [
      ['approve', 'Checked against the source documents'],
      ['reject', `It can’t be posted: ${WHY}`],
    ],
    'the agent reads posting’s words'
  );
  page.unmount();
});

test('259: the reason filled in is never an approval’s', async (t) => {
  const sent: string[] = [];
  const page = await panel(async (_token, _id, body) => {
    sent.push((body as { decision: string }).decision);
    throw refused();
  });
  for (const step of ['approve', 'confirm-send', 'confirm-cancel']) {
    await page.click(step);
    await settle(6);
  }
  t.notOk(page.text('decide').includes('Nothing was approved'), 'error gone');
  await page.click('approve');
  await settle(6);
  t.equal(page.byTest('confirm-send').length, 0, 'nothing to confirm');
  t.match(
    page.text('decide'),
    /That reason is for rejecting\./,
    'and says why'
  );
  await page.click('quick-reason');
  await page.click('approve');
  await settle(6);
  t.equal(page.byTest('confirm-send').length, 1, 'with its own reason it can');
  t.deepEqual(sent, ['approve'], 'one was sent, the first');
  page.unmount();
});

test('259: the way out is on the page', async (t) => {
  for (const [waitsFor, way, reason] of [
    [undefined, /If it waits for another document, post that one first/, ''],
    [
      [{ schemaName: 'SalesInvoice', name: 'SINV-0003' }],
      /It may be waiting for: .*SINV-0003\. Post that first, then approve again/,
      /waiting for: .*SINV-0003\.$/,
    ],
  ] as const) {
    const page = await panel(() =>
      Promise.reject(refused(undefined, waitsFor && [...waitsFor]))
    );
    await page.click('approve');
    await page.click('confirm-send');
    await settle(6);
    t.match(page.text('confirm-error'), way, 'said');
    await page.click('confirm-cancel');
    await settle(4);
    if (reason)
      t.match(
        String(
          page.one('reason')?.props.value ??
            page.one('reason')?.props.modelValue
        ),
        reason,
        'and the agent reads it with the rejection'
      );
    page.unmount();
  }
});

test('259: a batch says which document it is', async (t) => {
  const page = await panel(() => Promise.reject(refused({ at: 3, of: 12 })), {
    id: 'APB-0007',
    confirm: BATCH,
  });
  await page.click('approve');
  await page.click('confirm-send');
  await settle(6);
  t.match(page.text('confirm-error'), /PAY-0007, number 3 of 12 in the batch/);
  page.unmount();
});

test('259: another error is no refusal of a posting', (t) => {
  t.equal(postingRefusedOf(new Error('x')), null, 'another error is not it');
  t.equal(
    postingRefusedOf(
      new ApiError(409, 'CONFLICT', 'x', { schemaName: 'Payment', name: 'A' })
    ),
    null,
    'nor another refusal that names a document'
  );
  t.end();
});

const CANCEL = {
  cancel: true,
  confirm: { kind: 'single', schemaName: 'Shipment', name: 'SHPM-1' },
};
const cancelRefused = (
  inTheWay?: { schemaName: string; name: string; status: string }[]
) =>
  new ApiError(422, 'BUSINESS_RULE_VIOLATION', `the server's words`, {
    action: 'cancel',
    schemaName: 'Shipment',
    name: 'SHPM-1',
    ...(inTheWay ? { inTheWay } : {}),
    postingRefused: { message: 'It has an invoice.' },
  });

test('328: a cancel that is refused is left waiting, not rejected', async (t) => {
  let answer: (error: Error) => void = () => undefined;
  const page = await panel(
    () =>
      new Promise((_, reject) => {
        answer = reject;
      }),
    CANCEL
  );
  await page.click('approve');
  t.equal(page.byTest('confirm-keep-final').length, 0, 'only at a rejection');
  const sent = page.click('confirm-send');
  await settle(4);
  t.match(page.text('confirm-trying'), /^Checking that it can be cancelled\./);
  answer(
    cancelRefused([
      { schemaName: 'SalesInvoice', name: 'SINV-1', status: 'posted' },
      { schemaName: 'Shipment', name: 'SHPM-2', status: 'draft' },
    ])
  );
  await sent;
  await settle(6);
  t.equal(
    page.text('confirm-error'),
    'Shipment SHPM-1 can’t be cancelled: It has an invoice. Nothing was approved. Ask your agent to discard each draft listed here first: Shipment SHPM-2. Ask your agent to cancel each posted document listed here first: Sales invoice SINV-1. Go back and leave this request waiting. Once that is put right, approve this same request.'
  );
  t.equal(page.byTest('confirm-send').length, 0, 'the one way on is back');
  const reason = () =>
    page.one('reason')?.props.value ?? page.one('reason')?.props.modelValue;
  const written = reason();
  const looks = () =>
    ['approve', 'reject'].map((id) => page.one(id)?.props['data-variant']);
  await page.click('confirm-cancel');
  await settle(4);
  t.equal(reason(), written, 'no reason is filled in for a rejection');
  t.deepEqual(looks(), ['destructive', 'outline'], 'nor is it the next step');
  await page.click('approve');
  await settle(4);
  t.deepEqual(
    [page.byTest('confirm-error').length, page.byTest('confirm-send').length],
    [0, 1],
    'it can be approved again'
  );
  page.unmount();
});

test('328: before a cancel is rejected, the page says what follows', async (t) => {
  const page = await panel(() => new Promise(() => undefined), CANCEL);
  await page.click('quick-reason-keep');
  await page.click('reject');
  t.equal(
    page.text('confirm-keep-final'),
    'If something else must go first, leave this request waiting. If you keep the document, your agent may ask again later. You will then see that it was rejected before.'
  );
  page.unmount();

  const draft = await panel(() => new Promise(() => undefined), {
    quickReasons: ['decide.quick.keep'],
  });
  await draft.click('reject');
  t.equal(draft.byTest('confirm-keep-final').length, 0, 'not for a draft');
  draft.unmount();
});

test('259: no answer: the page reads what was decided before anything else', async (t) => {
  for (const [what, err] of [
    ['the connection ended', new ApiError(0, 'NETWORK', 'Failed to fetch')],
    ['a proxy gave up', new ApiError(504, '504', 'Gateway Timeout')],
  ] as const) {
    let sent = 0;
    let read = 0;
    const decided: unknown[] = [];
    const page = await panel(
      () => {
        sent++;
        return Promise.reject(err);
      },
      {
        id: 'APB-0007',
        confirm: BATCH,
        onDecided: (...a: unknown[]) => decided.push(a),
      },
      {
        getBatchItems: () => {
          read++;
          return Promise.resolve({ batch: { status: 'approved' } });
        },
      }
    );
    await page.click('approve');
    await page.click('confirm-send');
    await settle(6);
    t.deepEqual(
      [sent, read, decided],
      [1, 1, [[false]]],
      `${what}: sent once, read once, and the page shows the decision`
    );
    page.unmount();
  }
});

test('259: no answer to the reading either: nothing can be sent until there is', async (t) => {
  const gone = new ApiError(0, 'NETWORK', 'Failed to fetch');
  let sent = 0;
  let status: string | null = null;
  const page = await panel(
    () => {
      sent++;
      return Promise.reject(gone);
    },
    {},
    {
      getApproval: () =>
        status
          ? Promise.resolve({ approval: { status } })
          : Promise.reject(gone),
    }
  );
  await page.click('approve');
  await page.click('confirm-send');
  await settle(6);
  t.match(
    page.text('confirm-error'),
    /isn’t known yet whether APR-0007 was decided/,
    'said'
  );
  t.deepEqual(
    ['confirm-send', 'confirm-cancel', 'read-decision'].map(
      (id) => page.byTest(id).length
    ),
    [0, 0, 1],
    'only the reading is offered'
  );
  status = 'pending';
  await page.click('read-decision');
  await settle(6);
  t.match(page.text('confirm-error'), /APR-0007 is still waiting/, 'read');
  t.deepEqual(
    [sent, page.byTest('confirm-send').length],
    [1, 1],
    'it can be sent again now, and wasn’t by itself'
  );
  page.unmount();
});

test('259: a refusal of Pacioli’s own is an answer', (t) => {
  t.deepEqual(
    [
      new ApiError(500, 'EXECUTION_ERROR', 'x'),
      new ApiError(503, 'COMPANY_CLOSED', 'x'),
      new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x'),
      new Error('x'),
    ].map(noAnswerOf),
    [false, false, false, false]
  );
  t.end();
});
