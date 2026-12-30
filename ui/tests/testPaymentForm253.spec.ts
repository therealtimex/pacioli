/** Issue 253, step 3: what the payment form asks, says and sends. */
import test from 'tape';
import {
  cameSince,
  isStuck,
  newPaymentForm,
  paymentBody,
  paymentIssues,
  paymentParts,
} from '../src/lib/paymentForm';
import { allNodes, mountSfc, renderSfc, settle } from './sfc';
import path from 'path';

const file = path.resolve(__dirname, '../src/components/PaymentForm.vue');
const ON = { enablePartialPayment: true, writeOffAccount: 'Write Off' };
const OFF = { enablePartialPayment: false, writeOffAccount: null };
const METHODS = [
  { name: 'Cash', type: 'Cash', account: 'Cash' },
  { name: 'Transfer', type: 'Bank', account: 'Bank' },
];
const start = newPaymentForm('2026-12-30', ON, ['Cash', 'Bank'], METHODS);
const filled = {
  ...{ ...start, money: '971.35' },
  ...{ paymentMethod: 'Cash', cashAccount: 'Cash' },
};
const invoice = { schemaName: 'SalesInvoice', name: 'S1', open: '1000.00' };
const send = (form: typeof filled, open = '1000.00') =>
  paymentBody(form, { ...invoice, open }, METHODS, 2, 'Lan', 'pay-1') as Record<
    string,
    unknown
  >;
const fields = (form: typeof filled, settings: object = ON) =>
  paymentIssues(form, '1000.00', settings as typeof ON, METHODS, 2).map(
    (i) => i.field
  );

test('the money that moved becomes what is settled', (t) => {
  t.equal(start.rest, 'keep', 'never a write-off that nobody chose');
  t.equal(newPaymentForm('2026-12-30', OFF, [], METHODS).rest, '');
  const kept = send(filled);
  t.deepEqual([kept.amount, kept.writeoff], ['971.35', undefined]);
  const off = send({ ...filled, rest: 'writeoff' });
  t.deepEqual([off.amount, off.writeoff], ['1000.00', '28.65']);
  t.equal(off.open, '1000.00', 'as it was shown');
  // For a bill the choice isn't there: `keep`, or none before one is made.
  for (const rest of ['keep', ''] as const) {
    const of = { ...invoice, schemaName: 'PurchaseInvoice' };
    const bill = paymentBody({ ...filled, rest }, of, METHODS, 2, 'Lan', 'p');
    t.notOk('writeoff' in bill, 'a bill: no write-off is sent, not even 0');
  }
  const all = send({ ...filled, money: '1000', rest: 'writeoff' });
  t.deepEqual([all.amount, all.writeoff], ['1000.00', undefined], 'no rest');
  t.notOk('referenceId' in send({ ...filled, referenceId: 'x' }), 'cash');
  const bank = send({
    ...{ ...filled, paymentMethod: 'Transfer', referenceId: ' FT-1 ' },
    clearanceDate: '2026-12-30',
  });
  t.deepEqual([bank.referenceId, bank.clearanceDate], ['FT-1', '2026-12-30']);
  t.end();
});

test('what is missing is said at its field', (t) => {
  t.deepEqual(fields(filled), []);
  t.deepEqual(fields(start), ['amount', 'cashAccount', 'paymentMethod']);
  t.deepEqual(fields({ ...filled, money: '1000.01' }), ['amount']);
  t.deepEqual(fields({ ...filled, money: '-5' }), ['amount']);
  t.deepEqual(fields({ ...filled, money: '0' }), ['amount']);
  t.deepEqual(fields({ ...filled, money: '1.005' }), ['amount']);
  t.deepEqual(fields({ ...filled, rest: '' }), ['rest']);
  t.deepEqual(fields({ ...filled, date: '' }), ['date']);
  t.deepEqual(fields(filled, { ...ON, lockDate: '2026-12-30' }), ['date']);
  t.deepEqual(fields(filled, { ...ON, lockDate: '2026-12-29' }), []);
  t.deepEqual(fields({ ...filled, paymentMethod: 'Transfer' }), [
    'referenceId',
  ]);
  t.equal(start.clearanceDate, '2026-12-30', 'mostly the same day');
  const parts = paymentParts(filled, '1000.00', 2);
  t.ok(isStuck(parts, OFF));
  t.notOk(
    isStuck(paymentParts({ ...filled, money: '1000' }, '1000.00', 2), OFF)
  );
  t.end();
});

test('issue 420: open by a fraction of a cent, as the server settles it', async (t) => {
  const OLD = '177.87275';
  const of = (money: string, open = OLD, rest: 'keep' | 'writeoff' = 'keep') =>
    paymentParts({ ...filled, money, rest }, open, 2);
  t.equal(of('177.87')?.hasRest, false, 'all of it: nothing is asked');
  t.equal(of('177.87')?.openAfter, '0.00');
  const all = send({ ...filled, money: '177.87', rest: 'writeoff' }, OLD);
  t.deepEqual([all.amount, all.writeoff, all.open], ['177.87', undefined, OLD]);
  const off = send({ ...filled, money: '100', rest: 'writeoff' }, OLD);
  t.deepEqual([off.amount, off.writeoff], ['177.87', '77.87'], 'whole cents');
  t.equal(of('177.86')?.left, '0.01', 'a real cent stays one');
  t.equal(of('177.88'), null);
  t.equal(of('177.88', '177.8783')?.hasRest, false, 'the nearest is above');
  for (const half of ['177.87', '177.88'])
    t.equal(of(half, '177.875')?.hasRest, false, `${half}: half, both pay it`);
  t.equal(of('999.99', '1000.00')?.left, '0.01', 'whole cents as ever');
  const page = await shown({ open: OLD }, { ...filled, money: '177.87' });
  t.ok(/177\.87275.USD/.test(page), 'what is open is said exactly');
  t.notOk(page.includes('data-test="pay-rest"'), 'and no rest is asked');
});

const shown = (more: object = {}, form: object = filled) =>
  renderSfc(file, {
    ...{ invoice: { ...invoice, party: 'An' }, open: '1000.00' },
    ...{ currency: 'USD', accounts: ['Cash', 'Bank'], methods: METHODS },
    ...{ settings: ON, today: '2026-12-30', waiting: [], start: form, ...more },
  });

const WAITING = [
  ...[{ kind: 'creditNote', schemaName: 'SalesInvoice', name: 'SINV-9' }],
].map((w) => ({ ...w, date: null, amount: '50.00', approval: null }));

test('something waits: a further payment is a decision', async (t) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const g = globalThis as any;
  const had = g.document;
  let focused = 0;
  g.document = {
    getElementById: (id: string) =>
      id === 'pay-money' ? { focus: () => focused++ } : null,
  };
  const page = mountSfc(file, {
    ...{ invoice: { ...invoice, party: 'An' }, open: '1000.00' },
    ...{ currency: 'USD', accounts: ['Cash', 'Bank'], methods: METHODS },
    ...{ settings: ON, today: '2026-12-30', waiting: WAITING },
  });
  try {
    const all = () => allNodes(page.root);
    const by = (id: string) => all().find((n) => n.props['data-test'] === id);
    const says = all()
      .filter((n) => n.kind === 'text')
      .map((n) => n.text)
      .join(' ');
    t.notOk(by('pay-money'), 'no field yet');
    t.ok(by('pay-waiting-open'), 'the waiting document opens');
    t.ok(/Open [^.]*SINV-9/.test(says), 'by its name');
    (by('pay-another')!.props.onClick as () => void)();
    await settle();
    t.ok(by('pay-money'), 'then the form');
    t.ok(by('pay-waiting'), 'and what waits stays above it');
    t.notOk(by('pay-another'), 'decided');
    t.equal(focused, 1, 'the first field has the focus');
  } finally {
    page.unmount();
    g.document = had;
  }
});

test('the page: the rest, the preview, a waiting draft', async (t) => {
  const kept = await shown();
  t.ok(/28\.65.USD that is left/.test(kept), 'asks about the rest');
  t.ok(/Still owed[\s\S]*?28\.65.USD/.test(kept), 'and what stays open');
  t.notOk(kept.includes('pay-reference'), 'cash has no bank reference');
  const all = await shown({}, { ...filled, money: '1000' });
  t.notOk(all.includes('data-test="pay-rest"'), 'nothing is left');
  const off = await shown({ settings: OFF }, { ...filled, rest: '' });
  t.ok(
    /<button[^>]*disabled[^>]*data-test="pay-save"|data-test="pay-save"[^>]*disabled/.test(
      off
    )
  );
  t.ok(off.includes('pay-stuck') && off.includes('pay-keep-off'));
  const waits = await shown({ waiting: WAITING, startAnother: true });
  t.ok(waits.includes('pay-writeoff-waits'), 'no write-off meanwhile');
  t.notOk(waits.includes('pay-rest-writeoff'));
  const chosen = await shown({}, { ...filled, rest: 'writeoff' });
  t.ok(chosen.includes('pay-writeoff-not'), 'not for a discount');
  const bill = { schemaName: 'PurchaseInvoice', name: 'P1', party: 'Cung' };
  const owed = await shown({ invoice: bill }, { ...filled, rest: 'writeoff' });
  t.ok(owed.includes('pay-writeoff-bill'), 'a bill: ask the agent');
  t.notOk(owed.includes('pay-rest-writeoff'));
  t.ok(/Written off[\s\S]{0,120}>0\.00.USD/.test(owed), 'never kept chosen');
  t.ok(/pay-waiting-row[\s\S]*SINV-9[\s\S]*50\.00/.test(waits), 'a note too');
  t.ok(/already waiting/.test(waits), 'it was there');
  const came = await shown({
    ...{ waiting: WAITING, startAnother: true, cameSince: true },
  });
  t.ok(/something new came for this invoice/.test(came), 'it came since');
  t.ok(/Then don’t save[^<]*Save again/.test(came), 'and what to do');
  t.notOk(/Record another payment only/.test(came));
  const changed = await shown({ open: '990.00', openBefore: '1000.00' });
  t.ok(/990\.00.USD is open now, not 1,000\.00.USD/.test(changed));
});

test('an amount with thousands set apart is never a small one', async (t) => {
  const of = (money: string, decimals: number) => {
    const form = { ...filled, money, rest: 'keep' as const };
    const its = paymentIssues(form, '900000.00', ON, METHODS, decimals);
    const { key } = its.find((x) => x.field === 'amount') ?? {};
    return [key ?? null, paymentParts(form, '900000.00', decimals)?.money];
  };
  const format = 'draft.issue.amountFormat';
  for (const [money, decimals] of [
    ...[
      ['500.000', 0],
      ['1.000', 0],
      ['500.500', 0],
    ],
    ...[
      ['1.000', 2],
      ['1.234', 2],
      ['1.0000', 2],
      ['12.345.678', 0],
    ],
  ] as [string, number][])
    t.deepEqual(of(money, decimals), [format, undefined], money);
  t.deepEqual(of('971.35', 2), [null, '971.35']);
  t.deepEqual(of('1000.00', 2), [null, '1000.00']);
  t.deepEqual(of('500000', 0), [null, '500000.00']);
  t.deepEqual(of('1.250', 3)[0], null, 'a currency with three decimals');
  t.equal(of('1971.355', 2)[0], 'draft.issue.amountDecimals');
  const page = await shown({}, { ...filled, money: '500.000' });
  t.notOk(page.includes('pay-preview'), 'and no preview of another amount');
  t.end();
});

test('what came while the form was filled in', (t) => {
  const was = { open: '1000.00', waiting: ['PAY-1'] };
  const since = (now: object) => cameSince(was, { ...was, ...now });
  t.equal(since({}), null, 'nothing');
  t.equal(since({ waiting: [] }), null, 'one was posted or discarded');
  t.equal(since({ open: '950.00' }), null, 'the amount: the server says it');
  const waiting = ['PAY-1', 'PAY-2'];
  t.deepEqual(since({ waiting }), { openBefore: null });
  t.deepEqual(
    since({ waiting, open: '950.00' }),
    { openBefore: '1000.00' },
    'both: the amount is said with it'
  );
  t.end();
});

test('a message goes when its field is filled in', async (t) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const g = globalThis as any;
  const had = g.document;
  g.document = { getElementById: () => null };
  const saved: unknown[] = [];
  const page = mountSfc(file, {
    ...{ invoice: { ...invoice, party: 'An' }, open: '1000.00' },
    ...{ currency: 'USD', accounts: ['Cash', 'Bank'], methods: METHODS },
    ...{ settings: ON, today: '2026-12-30', waiting: [] },
    start: { ...filled, money: '' },
    refused: [{ field: 'form', message: 'The server said no' }],
    onSave: (f: unknown) => saved.push(f),
  });
  try {
    const all = () => allNodes(page.root);
    const says = () =>
      all()
        .filter((n) => n.kind === 'text')
        .map((n) => n.text)
        .join(' ');
    const submit = async () => {
      const form = all().find((n) => n.tag === 'form')!;
      (form.props.onSubmit as (e: unknown) => void)({
        preventDefault: () => undefined,
      });
      await settle();
    };
    t.notOk(/Enter the money/.test(says()), 'not before a try to save');
    t.ok(/The server said no/.test(says()));
    await submit();
    t.ok(/Enter the money that moved/.test(says()), 'said at the field');
    t.equal(saved.length, 0);
    const input = all().find((n) => n.props.id === 'pay-money')!;
    const target = { value: '1000' };
    const type = input.props.onInput ?? input.props['onUpdate:modelValue'];
    (type as (e: unknown) => void)({ target });
    await settle();
    t.notOk(/Enter the money/.test(says()), 'gone once it is entered');
    t.notOk(/The server said no/.test(says()), 'that was of the old entries');
    await submit();
    t.equal(saved.length, 1, 'and it saves');
  } finally {
    page.unmount();
    g.document = had;
  }
});
