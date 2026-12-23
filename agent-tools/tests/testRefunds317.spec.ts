/**
 * Issue 317: a refund by the agent's tools. create_draft_payment takes a
 * credit or debit note, create_draft_settlement ties a refund already posted
 * on account, and the note then says so with the refund's own number. Each
 * case runs for a customer and for a supplier.
 */
import test from 'tape';
import { closeTestFyo, setupTestFyo } from 'tests/helpers';
import { Any, je, pay, refundRig, SIDES, TOTAL } from './refunds317';

const rig = refundRig();
const { fyo, run, refused, post, view, note, refund, tie, onAccount } = rig;
setupTestFyo(fyo, __filename);

test('setup', async (t) => {
  await rig.setup();
  await rig.partial(false);
  t.pass('a company with one service');
});

for (const side of SIDES) {
  const sales = side === 'SalesInvoice';
  const s = sales ? 'credit note' : 'debit note';
  const back = sales ? 'pay back' : 'get back';

  test(`${s}: refunded by a payment that names it`, async (t) => {
    const name = await rig.party(side, 'paid back');
    const n = await note(side, name);
    t.equal((await view(n)).status, 'RefundDue', 'before: a refund is due');

    const d = await refund(n);
    t.deepEqual(
      [d.payment.paymentType, d.payment.amount, d.payment.cashAccount],
      [sales ? 'Pay' : 'Receive', TOTAL, 'Cash'],
      `the money goes ${sales ? 'out' : 'in'}`
    );
    t.notOk(d.warnings, 'nothing else could be this refund: no warning');
    t.equal((await view(n)).stillOwed, TOTAL, 'a draft changes nothing');

    const posted = await post(pay(d));
    t.deepEqual(
      [
        Number(posted.invoice.outstandingBefore),
        Number(posted.invoice.outstandingAfter),
        posted.invoice.status,
      ],
      [-590, 0, 'Refunded'],
      'the answer: owed before, nothing after'
    );
    const v = await view(n);
    t.deepEqual(
      [v.status, v.stillOwed, v.owedTies],
      ['Refunded', '0.00', true],
      'the note: refunded, and its rows add up'
    );
    t.deepEqual(
      v.settlements.map((r: { name: string }) => r.name),
      [d.payment.name],
      'by the payment'
    );
    t.equal(await rig.ledger(name), 0, `${name}'s account is at 0`);

    await refused(
      t,
      'a second refund',
      'NOTE_NOTHING_LEFT',
      new RegExp(
        `${n.name} has nothing left to ${back}: it was refunded by ${
          d.payment.name as string
        }\\.`
      ),
      () => refund(n)
    );

    await rig.cancel(pay(d));
    t.equal((await view(n)).status, 'RefundDue', 'cancelled: due again');
  });

  test(`${s}: what can't be refunded`, async (t) => {
    const name = await rig.party(side, 'refused');
    const n = await note(side, name);
    await refused(
      t,
      'a cent too much',
      'NOTE_AMOUNT_TOO_HIGH',
      new RegExp(`590\\.01 is more than the 590\\.00 still to ${back} on`),
      () => refund(n, '590.01')
    );
    await refused(
      t,
      'a part, partial payments off',
      'NOTE_PART_NOT_ALLOWED',
      /200\.00 is only part of the 590\.00 on .*enablePartialPayment: true/,
      () => refund(n, '200.00')
    );
    const unpaid = await note(side, name, { paid: false });
    t.equal((await view(unpaid)).status, 'Applied', 'one never paid: applied');
    await refused(
      t,
      'one taken off its invoice',
      'NOTE_NOTHING_LEFT',
      new RegExp(`: all of it was taken off ${unpaid.original}\\.`),
      () => refund(unpaid)
    );
    const inv = await rig.invoice(side, name);
    await post(pay(await rig.payment(inv, inv.total)));
    const draft = await rig.draftReturn(inv);
    await refused(t, 'a draft note', 'NOTE_NOT_POSTED', /is a draft/, () =>
      refund(draft)
    );
    if (sales)
      await refused(
        t,
        'a write-off on it',
        'WRITE_OFF_NOT_HERE',
        /is a credit note: writing off part of what you owe/,
        () => refund(n, TOTAL, { writeoff: '10.00' })
      );
    else {
      const other = await note(side, name);
      const before = await rig.ledger(name);
      await fyo.singles.AccountingSettings!.setAndSync(
        'writeOffAccount',
        'Write Off'
      );
      const d = await refund(other, TOTAL, { writeoff: '10.00' });
      t.equal(
        d.payment.amountPaid,
        '580.00',
        'a fee taken off: 580.00 came in'
      );
      await post(pay(d));
      const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit'],
        filters: { referenceName: d.payment.name },
      })) as Any[];
      t.deepEqual(
        Object.fromEntries(
          rows.map((r) => [r.account, Number(r.debit) - Number(r.credit)])
        ),
        { Cash: 580, 'Write Off': 10, Creditors: -590 },
        'the fee is a cost, and the whole note is settled'
      );
      t.equal(await rig.ledger(name), before - 590);
      t.equal((await view(other)).status, 'Refunded');
    }
  });

  test(`${s}: in two parts, and tied in two`, async (t) => {
    const name = await rig.party(side, 'parts');
    const n = await note(side, name);
    await rig.partial(true);
    await post(pay(await refund(n, '200.00')));
    let v = await view(n);
    t.deepEqual([v.status, v.stillOwed], ['RefundDue', '390.00'], 'after one');
    await rig.partial(false);

    // Two refunds on account of what is left. Each is used up by its tie, so
    // each may cover a part with partial payments off.
    const first = await onAccount(side, name, '150.00');
    await post(first);
    const second = await onAccount(side, name, '240.00');
    await post(second);
    const one = await tie(n, name, first);
    t.equal(one.ties.amount, '150.00', 'the amount defaults to the refund');
    await post(je(one));
    const two = await tie(n, name, second);
    t.equal(two.ties.owedBackAfterPosting, '0.00', 'the second closes it');
    await post(je(two));
    v = await view(n);
    t.deepEqual([v.status, v.owedTies], ['Refunded', true], 'all of it back');
    t.equal(v.settlements.length, 3, 'three rows');
    t.equal(await rig.ledger(name), 0, 'and the account is at 0');
  });

  for (const as of ['Payment', 'JournalEntry'])
    test(`${s}: a ${as} on account is tied`, async (t) => {
      const name = await rig.party(side, `tied ${as}`);
      const n = await note(side, name);
      const r = await onAccount(side, name, TOTAL, { as });
      await refused(
        t,
        'a draft refund',
        'JOURNAL_REFUND_NOT_POSTED',
        /is a draft; only a posted refund can be tied/,
        () => tie(n, name, r)
      );
      await post(r);
      t.equal((await view(n)).status, 'RefundDue', 'on account: still due');

      const d = await tie(n, name, r);
      t.deepEqual(
        [d.date, d.ties.amount, d.ties.owedBackAfterPosting, d.warnings],
        ['2026-06-10', TOTAL, '0.00', undefined],
        'dated as the refund, for all of it, nothing to ask the owner'
      );
      t.equal((await view(n)).status, 'RefundDue', 'a draft tie: still due');
      const twin = await tie(n, name, r);
      await post(je(d));

      const v = await view(n);
      t.deepEqual(
        [v.status, v.stillOwed, v.owedTies],
        ['Refunded', '0.00', true],
        'tied: refunded'
      );
      t.deepEqual(
        v.settlements.map((x: Record<string, unknown>) => [
          x.schemaName,
          x.name,
          x.date,
          x.tiedBy,
        ]),
        [[r.schemaName, r.name, '2026-06-10', d.name]],
        "the row is the refund's, with the tie after it"
      );
      t.equal(await rig.ledger(name), 0, 'the account stays at 0');

      await refused(
        t,
        'the twin tie',
        'SETTLED_SINCE',
        /which has nothing left to refund/,
        () => rig.ask(je(twin))
      );
      await refused(
        t,
        "the refund's cancel",
        'JOURNAL_REFUND_TIED',
        new RegExp(`Cancel ${d.name as string} first, then ${r.name}`),
        () => rig.ask(r, 'cancel')
      );
      await rig.cancel(je(d));
      t.equal((await view(n)).status, 'RefundDue', 'untied: due again');
    });

  test(`${s}: what can't be tied`, async (t) => {
    const name = await rig.party(side, 'not tied');
    const other = await rig.party(side, 'somebody else');
    const n = await note(side, name);
    const theirs = await onAccount(side, other);
    await post(theirs);
    await refused(
      t,
      "another party's",
      'JOURNAL_REFUND_PARTY',
      new RegExp(`is ${other}'s, not ${name}'s`),
      () => tie(n, name, theirs)
    );
    const advance = await onAccount(side, name, TOTAL, { back: false });
    await post(advance);
    await refused(
      t,
      'money that went the other way',
      'JOURNAL_REFUND_DIRECTION',
      /isn't a refund/,
      () => tie(n, name, advance)
    );
    const r = await onAccount(side, name, '100.00');
    await post(r);
    await refused(
      t,
      'more than the refund was',
      'JOURNAL_REFUND_LEFT',
      /only 100\.00 of .* isn't tied yet, less than 590\.00/,
      () => tie(n, name, r, { amount: TOTAL })
    );
    await refused(
      t,
      'a date before the refund',
      'JOURNAL_REFUND_DATE',
      new RegExp(`before ${r.name} \\(2026-06-10\\)`),
      () => tie(n, name, r, { date: '2026-06-07' })
    );
    const inv = await rig.invoice(side, name);
    await refused(t, 'an invoice', 'NOT_A_NOTE', /is an invoice/, () =>
      tie(inv, name, r)
    );
    await refused(
      t,
      'a note without `refund`',
      'NOTE_NEEDS_REFUND',
      /create_draft_settlement \{ refund: .*create_draft_payment \{/,
      () =>
        run('create_draft_settlement', {
          party: name,
          date: '2026-06-12',
          invoices: [{ schemaName: side, name: n.name }],
        })
    );
  });
}

closeTestFyo(fyo, __filename);
