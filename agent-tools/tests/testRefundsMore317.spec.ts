/**
 * Issue 317: tax held until payment on a tied refund, the decision when a
 * note was refunded since, a call sent twice, a foreign note, and a party
 * that is a customer and a supplier.
 */
import test from 'tape';
import { closeTestFyo, setupTestFyo } from 'tests/helpers';
import { Any, codes, je, pay, refundRig, SIDES, TOTAL } from './refunds317';

const rig = refundRig();
const { fyo, run, ask, detail, post, view, note, refund, tie, onAccount } = rig;
setupTestFyo(fyo, __filename);

const HELD = 'Held 317';
const DUE = 'Due 317';

const balance = async (account: string) =>
  (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['debit', 'credit'],
      filters: { account, reverted: false },
    })) as Any[]
  ).reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0);

test('setup', async (t) => {
  await rig.setup();
  await rig.partial(true);
  for (const name of [HELD, DUE])
    await fyo.doc
      .getNewDoc('Account', {
        name,
        parentAccount: 'Duties and Taxes',
        rootType: 'Liability',
        isGroup: false,
      })
      .sync();
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Held 18',
      details: [{ account: HELD, payment_account: DUE, rate: 18 }],
    })
    .sync();
  t.pass('a tax held until payment');
});

for (const side of SIDES) {
  const s = side === 'SalesInvoice' ? 'credit note' : 'debit note';

  test(`${s}: a tie moves the tax held until payment`, async (t) => {
    const name = await rig.party(side, 'held');
    const n = await note(side, name, { tax: 'Held 18' });
    const due = await balance(DUE);
    t.equal(Math.abs(due), 90, 'paid, and the return not refunded: 90.00 due');
    const r = await onAccount(side, name);
    await post(r);
    t.equal(await balance(DUE), due, 'refunded on account: not moved');

    const d = await tie(n, name, r);
    t.deepEqual(codes(d), [], 'dated as the refund: nothing to say');
    const page = await detail(await ask(je(d)));
    t.equal(page.refundChecks[0].tie.heldTax, null, 'nor to the approver');
    await rig.decide(page.id, 'reject');
    await run('discard_draft', { ...je(d) });

    const late = await tie(n, name, r, { date: '2026-07-02' });
    t.deepEqual(codes(late), ['TIE_MOVES_TAX_LATER'], 'later: told');
    const approval = await ask(je(late));
    t.deepEqual(
      (await detail(approval)).refundChecks[0].tie.heldTax,
      { amount: '90.00', date: '2026-07-02', insteadOf: '2026-06-10' },
      'and the approver, with both days'
    );
    await rig.approve(approval);
    await rig.submit(je(late));
    t.equal(await balance(DUE), 0, 'posted: nothing due');
    t.equal(await balance(HELD), 0, 'and nothing held');
    t.equal((await view(n)).status, 'Refunded', 'the note is refunded');
    t.equal(await rig.ledger(name), 0, 'the account at 0');
  });

  test(`${s}: refunded between the request and the decision`, async (t) => {
    const name = await rig.party(side, 'since');
    const n = await note(side, name);
    const a = pay(await refund(n));
    const b = pay(await refund(n));
    const first = await ask(a);
    const second = await ask(b);
    await rig.approve(first);
    await rig.submit(a);
    const out = await rig.decide(second);
    const err = out.payload;
    t.equal(out.status, 422, 'the second is refused');
    t.deepEqual(
      [
        err.details?.reason,
        err.details?.isReturn,
        err.details?.invoice,
        err.details?.nothingLeft,
      ],
      ['SETTLED_SINCE', true, n.name, true],
      'with what the page words it from'
    );
    t.match(err.error, /refunds .* which has nothing left to refund/);
  });

  test(`${s}: a refund tied, or cancelled, since`, async (t) => {
    const name = await rig.party(side, 'tied since');
    const one = await note(side, name);
    const two = await note(side, name);
    const r = await onAccount(side, name);
    await post(r);
    const a = je(await tie(one, name, r));
    const b = je(await tie(two, name, r));
    const [first, second] = [await ask(a), await ask(b)];
    await rig.approve(first);
    await rig.submit(a);
    const gone = async () => {
      const out = await rig.decide(second);
      const err = out.payload;
      return [
        out.status,
        err.details?.reason,
        err.details?.refund,
        err.details?.invoice,
        err.error,
      ];
    };
    const tied = await gone();
    t.deepEqual(tied.slice(0, 4), [422, 'SETTLED_SINCE', true, r.name], 'tied');
    t.match(String(tied[4]), /ties .* of which nothing is left to tie/);
    await rig.cancel(a);
    await rig.cancel(r);
    const cancelled = await gone();
    t.deepEqual(
      cancelled.slice(0, 4),
      [422, 'SETTLED_SINCE', true, r.name],
      'cancelled'
    );
    t.match(String(cancelled[4]), /ties .*, which was cancelled/);
  });

  test(`${s}: only a draft refund beside it isn't "refunded"`, async (t) => {
    const name = await rig.party(side, 'only drafted');
    const inv = await rig.invoice(side, name);
    const paid = pay(await rig.payment(inv, inv.total));
    await post(paid);
    const n = await rig.draftReturn(inv);
    // As the desktop drafts it, while the note is a draft too.
    const refundOf = await onAccount(side, name, TOTAL, { as: 'Payment' });
    const draft = (await fyo.doc.getDoc('Payment', refundOf.name)) as Any;
    await draft.append('for', {
      referenceType: side,
      referenceName: n.name,
      amount: fyo.pesa(TOTAL),
    });
    await draft.sync();
    await rig.cancel(paid);
    await post(n);
    t.equal((await view(n)).status, 'Applied', 'taken off the unpaid invoice');
  });

  test(`${s}: the same call sent twice`, async (t) => {
    const name = await rig.party(side, 'resent');
    const n = await note(side, name);
    const r = await onAccount(side, name);
    await post(r);
    const idempotencyKey = `resent-317-${side}`;
    const once = await tie(n, name, r, { idempotencyKey });
    const again = await tie(n, name, r, { idempotencyKey });
    t.equal(again.name, once.name, 'one entry');
    const drafts = (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['parent'],
      filters: { referenceName: n.name },
    })) as Any[];
    t.equal(new Set(drafts.map((x) => x.parent)).size, 1, 'and no second');
  });

  test(`${s}: on a foreign invoice`, async (t) => {
    const name = `${s} abroad`;
    await run('create_party', {
      name,
      role: side === 'SalesInvoice' ? 'Customer' : 'Supplier',
      currency: 'USD',
    });
    const inv = await run(
      side === 'SalesInvoice'
        ? 'create_draft_sales_invoice'
        : 'create_draft_purchase_invoice',
      {
        party: name,
        date: '2026-06-01',
        exchangeRate: '80',
        items: [{ item: 'Repair', quantity: 5, rate: '100', tax: 'GST-18' }],
      }
    );
    const ref = { schemaName: side, name: inv.name as string };
    await post(ref);
    const n = await rig.draftReturn(ref);
    await post(n);
    await rig.refused(
      t,
      'a refund',
      'NOTE_FOREIGN',
      /nothing is owed back on it/,
      () => refund(n, TOTAL, { exchangeRate: '80' })
    );
  });
}

test('a party that is both: each side’s refunds apart', async (t) => {
  const name = 'Both 317';
  await run('create_party', { name, role: 'Both' });
  const credit = await note('SalesInvoice', name, {
    more: { receivableAccount: 'Debtors' },
  });
  const debit = await note('PurchaseInvoice', name, {
    more: { payableAccount: 'Creditors' },
  });
  const out = await onAccount('SalesInvoice', name);
  await post(out);
  t.deepEqual(
    codes(await refund(credit)),
    ['MAYBE_REFUNDED_ALREADY'],
    'as a customer: the money paid out is named'
  );
  t.deepEqual(codes(await refund(debit)), [], 'as a supplier: it isn’t');
});

closeTestFyo(fyo, __filename);
