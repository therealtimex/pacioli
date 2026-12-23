/**
 * Issue 317: what is told about a refund before it posts
 * (agent-tools/refunds.ts), to the agent as it drafts and to the approver:
 * the note's figures the right way round, every other refund that could be
 * this one, and how strongly. Each case runs for a customer and a supplier.
 */
import test from 'tape';
import { closeTestFyo, setupTestFyo } from 'tests/helpers';
import { describeBatch, getBatch } from '../batches';
import { refundChecks } from '../refunds';
import { Any, codes, je, pay, refundRig, SIDES, TOTAL } from './refunds317';

const rig = refundRig();
const { fyo, run, ask, detail, post, note, refund, tie, onAccount } = rig;
setupTestFyo(fyo, __filename);

const told = (view: Any) =>
  ((view.refundChecks ?? []) as Any[]).map((c) => ({
    kind: c.kind,
    strong: c.strong,
    others: c.others.map((o: Any) => [o.name, o.state, o.left ?? o.amount]),
  }));

test('setup', async (t) => {
  await rig.setup();
  await rig.partial(true);
  t.pass('a company with one service');
});

for (const side of SIDES) {
  const s = side === 'SalesInvoice' ? 'credit note' : 'debit note';

  test(`${s}: the approval's figures`, async (t) => {
    const name = await rig.party(side, 'figures');
    const n = await note(side, name);
    const first = await refund(n, '200.00');
    const id = await ask(pay(first));
    const [row] = (await detail(id)).settles;
    t.deepEqual(
      [
        row.ties,
        row.isReturn,
        row.outstandingNow,
        row.thisPayment,
        row.outstandingAfter,
        row.overpayment,
        row.refundedBefore,
      ],
      [undefined, true, '590.00', '200.00', '390.00', null, []],
      'above zero, and nothing "more than is owed"'
    );
    await rig.approve(id);
    await rig.submit(pay(first));

    const second = await detail(await ask(pay(await refund(n, '390.00'))));
    t.deepEqual(
      second.settles[0].refundedBefore.map((r: Any) => [
        r.name,
        r.date,
        r.amount,
        r.tiedBy,
      ]),
      [[first.payment.name, '2026-06-12', '200.00', null]],
      'what was refunded before'
    );
  });

  for (const as of ['Payment', 'JournalEntry'])
    test(`${s}: refunded on account by a ${as}, then again`, async (t) => {
      const name = await rig.party(side, `twice ${as}`);
      const n = await note(side, name);
      const r = await onAccount(side, name, TOTAL, { as });
      const first = await ask(r);
      const draft = await detail(first);
      t.deepEqual(told(draft), [
        { kind: 'onAccount', strong: false, others: [] },
      ]);
      t.deepEqual(
        draft.refundChecks[0].notes,
        [{ name: n.name, amount: TOTAL }],
        'the one on account: which note is still to refund'
      );
      await rig.approve(first);
      await rig.submit(r);

      const d = await refund(n);
      t.deepEqual(codes(d), ['MAYBE_REFUNDED_ALREADY'], 'the agent is told');
      t.match(
        d.warnings[0].message,
        new RegExp(`${r.name} of 2026-06-10.*create_draft_settlement \\{`),
        'which one, and the call that ties it'
      );
      t.match(
        d.warnings[0].message,
        side === 'SalesInvoice'
          ? /shows INR 0\.00 to pay back/
          : /shows INR 0\.00 to get back/,
        'whose turn it is to pay'
      );
      const page = await detail(await ask(pay(d)));
      t.deepEqual(
        told(page),
        [{ kind: 'refund', strong: true, others: [[r.name, 'posted', TOTAL]] }],
        'and the approver, strongly'
      );
      t.deepEqual(
        [page.refundChecks[0].owed, page.refundChecks[0].notesOwe],
        ['0.00', TOTAL],
        'the account owes 0, the note says 590.00'
      );
      t.equal(page.refundChecks[0].toCheck, true, 'to check first');
    });

  test(`${s}: two refunds, neither posted`, async (t) => {
    const name = await rig.party(side, 'unposted');
    const n = await note(side, name);
    const other = await onAccount(side, name);
    const d = await refund(n);
    t.deepEqual(codes(d), ['OTHER_REFUND_NOT_POSTED'], 'drafted: told');
    const id = await ask(pay(d));
    const states = async () => told(await detail(id))[0].others;
    t.deepEqual(await states(), [[other.name, 'drafted', TOTAL]]);
    const otherId = await ask(other);
    t.deepEqual(await states(), [[other.name, 'waiting', TOTAL]]);
    t.deepEqual(
      told(await detail(otherId))[0].others,
      [[d.payment.name, 'waiting', TOTAL]],
      'and the other names this one'
    );
    await rig.approve(otherId);
    t.deepEqual(await states(), [[other.name, 'approved', TOTAL]]);
    t.equal(told(await detail(id))[0].strong, false, 'plain: nothing posted');
    await rig.submit(other);
    t.deepEqual(
      told(await detail(id))[0],
      { kind: 'refund', strong: true, others: [[other.name, 'posted', TOTAL]] },
      'posted between: now strongly'
    );
    t.deepEqual(told(await detail(otherId)), [], 'a posted one: nothing left');
  });

  test(`${s}: a tie beside a second refund on account`, async (t) => {
    const name = await rig.party(side, 'tie of two');
    const n = await note(side, name);
    const one = await onAccount(side, name);
    await post(one);
    const two = await onAccount(side, name, TOTAL, { date: '2026-06-11' });
    await post(two);
    const d = await tie(n, name, one);
    t.deepEqual(
      codes(d),
      ['OTHER_REFUND_ON_ACCOUNT'],
      'plain words: a tie pays nothing back again'
    );
    t.deepEqual(told(await detail(await ask(je(d)))), [
      { kind: 'tie', strong: false, others: [[two.name, 'posted', TOTAL]] },
    ]);
  });

  test(`${s}: the strength follows the notes, not this refund`, async (t) => {
    // The verifier's B8.
    const name = await rig.party(side, 'strength');
    await post(
      await onAccount(side, name, '300.00', { back: false, date: '2026-06-06' })
    );
    const deposit = await onAccount(side, name, '300.00');
    await post(deposit);
    const n = await note(side, name);
    await rig.invoice(side, name, { quantity: 50, date: '2026-06-09' });
    const plain = await refund(n);
    t.deepEqual(
      codes(plain),
      ['OTHER_REFUND_ON_ACCOUNT'],
      'a deposit given back, and an unpaid invoice: plain words'
    );
    await run('discard_draft', { ...pay(plain) });

    const two = await rig.party(side, 'half');
    const m = await note(side, two);
    await post(await onAccount(side, two, '200.00'));
    t.deepEqual(
      codes(await refund(m, '200.00')),
      ['MAYBE_REFUNDED_ALREADY'],
      'the account owes 390.00, enough for this 200.00, less than the note'
    );
  });

  test(`${s}: on account, after the note was refunded`, async (t) => {
    const name = await rig.party(side, 'after');
    const n = await note(side, name);
    const first = await refund(n);
    await post(pay(first));
    const again = await detail(await ask(await onAccount(side, name)));
    t.deepEqual(
      again.refundChecks[0].others.map((o: Any) => [o.name, o.note]),
      [[first.payment.name, n.name]],
      'the same amount again: the refund it repeats, and its note'
    );
    t.equal(again.refundChecks[0].toCheck, true, 'to check first');
    const less = await detail(
      await ask(await onAccount(side, name, '20.00', { date: '2026-06-13' }))
    );
    t.notOk(
      less.refundChecks[0].others.some((o: Any) => o.note),
      'another amount: not named'
    );
  });

  test(`${s}: on account, after a tied refund`, async (t) => {
    const name = await rig.party(side, 'after a tie');
    const n = await note(side, name);
    const first = await onAccount(side, name);
    await post(first);
    await post(je(await tie(n, name, first)));
    const again = await onAccount(side, name, TOTAL, { date: '2026-06-13' });
    const [check] = (await detail(await ask(again))).refundChecks;
    t.deepEqual(
      check.others.map((o: Any) => [o.name, o.amount, o.note]),
      [[first.name, TOTAL, n.name]],
      'the same amount again: the refund that was tied, and its note'
    );
  });

  test(`${s}: refunded by an entry, the agent is told too`, async (t) => {
    const name = await rig.party(side, 'by entry');
    const n = await note(side, name);
    const first = await onAccount(side, name);
    await post(first);
    const [back, forth] =
      side === 'SalesInvoice' ? ['debit', 'credit'] : ['credit', 'debit'];
    const account = side === 'SalesInvoice' ? 'Debtors' : 'Creditors';
    const entry = (party: Any) =>
      run('create_draft_journal_entry', {
        date: '2026-06-12',
        userRemark: 'refund by entry',
        lines: [
          { account, [back]: TOTAL, ...party },
          { account: 'Cash', [forth]: TOTAL },
        ],
      });
    const told317 = (d: Any) =>
      ((d.refundWarnings ?? []) as Any[]).map((w) => w.code);
    const d = await entry({
      party: name,
      against: { schemaName: side, name: n.name },
    });
    t.deepEqual(told317(d), ['MAYBE_REFUNDED_ALREADY'], 'on the note');
    t.ok(d.refundWarnings[0].message.includes(first.name), 'which one');
    await run('discard_draft', { ...je(d) });
    t.deepEqual(
      told317(await entry({ party: name })),
      ['MAYBE_REFUNDED_ALREADY'],
      'on account: the account already shows less than the note'
    );
    const alone = await rig.party(side, 'by entry, alone');
    t.notOk('refundWarnings' in (await entry({ party: alone })), 'else absent');
  });

  test(`${s}: a draft entry that pays two parties back`, async (t) => {
    const name = await rig.party(side, 'one of two');
    const other = await rig.party(side, 'two of two');
    const n = await note(side, name);
    const [back, forth] =
      side === 'SalesInvoice' ? ['debit', 'credit'] : ['credit', 'debit'];
    const account = side === 'SalesInvoice' ? 'Debtors' : 'Creditors';
    const both = await run('create_draft_journal_entry', {
      date: '2026-06-10',
      userRemark: 'two at once',
      lines: [
        { account, party: name, [back]: '100.00' },
        { account, party: other, [back]: '200.00' },
        { account: 'Cash', [forth]: '300.00' },
      ],
    });
    t.deepEqual(
      told(await detail(await ask(pay(await refund(n)))))[0].others,
      [[both.name, 'drafted', '100.00']],
      "only this party's part is named"
    );
  });

  test(`${s}: many earlier refunds, no more reads`, async (t) => {
    const name = await rig.party(side, 'many');
    const again = async () => post(pay(await refund(await note(side, name))));
    await again();
    const drafts = [
      pay(await refund(await note(side, name))),
      await onAccount(side, name, '30.00'),
    ];
    const reads = async () => {
      const db = fyo.db as Any;
      const read = db.getAllRaw;
      const out: number[] = [];
      try {
        for (const [i, ref] of drafts.entries()) {
          out[i] = 0;
          db.getAllRaw = (...args: Any[]) => {
            out[i]++;
            return read.apply(db, args);
          };
          await refundChecks(fyo, ref);
        }
      } finally {
        db.getAllRaw = read;
      }
      return out;
    };
    const before = await reads();
    for (let i = 0; i < 3; i++) await again();
    t.deepEqual(await reads(), before, 'four are read together, as one is');
  });

  test(`${s}: a tie of what may have been a deposit`, async (t) => {
    const name = await rig.party(side, 'deposit');
    await post(await onAccount(side, name, TOTAL, { back: false }));
    const n = await note(side, name);
    const given = await onAccount(side, name, TOTAL, { date: '2026-06-11' });
    await post(given);
    const d = await tie(n, name, given);
    t.deepEqual(codes(d), ['TIE_MAY_BE_DEPOSIT'], 'the agent is told');
    const page = await detail(await ask(je(d)));
    t.equal(page.refundChecks[0].tie.unexplained, TOTAL, 'what is unexplained');
    t.deepEqual(
      [page.settles[0].outstandingNow, page.settles[0].outstandingAfter],
      [TOTAL, '0.00'],
      "the tie's card: the note's figures"
    );
    t.equal(page.settles[0].ties, true, 'which says it only ties');
  });

  test(`${s}: not named`, async (t) => {
    const name = await rig.party(side, 'quiet');
    const before = await onAccount(side, name, TOTAL, { date: '2026-05-01' });
    await post(before);
    await onAccount(side, name, '50.00', { back: false });
    const n = await note(side, name);
    await onAccount(side, name, '70.00', { date: '2026-05-02' });
    const till = await onAccount(side, name, '80.00', { as: 'Payment' });
    const session = fyo.doc.getNewDoc('TillSession', {
      cashier: 'Mai',
      status: 'open',
      cashAccount: 'Cash',
      openedAt: new Date(),
    });
    await session.sync();
    await fyo.db.update('Payment', {
      name: till.name,
      tillSession: session.name,
    });
    const m = await note(side, name);
    const ofOther = await refund(m);
    const inv = await rig.invoice(side, name, { quantity: 1 });
    await rig.payment(inv, inv.total);
    const d = await refund(n);
    t.deepEqual(
      codes(d),
      [],
      'before the sale, an advance, a till’s, one of another note, a payment'
    );
    await post(pay(ofOther));
    t.deepEqual(told(await detail(await ask(pay(d))))[0].others, []);

    const id = await ask(await onAccount(side, name, '10.00'));
    const count = async () => told(await detail(id))[0].others.length;
    const now = await count();
    const gone = await onAccount(side, name, '20.00');
    t.equal(await count(), now + 1, 'another draft is named');
    await run('discard_draft', { ...gone });
    t.equal(await count(), now, 'and once discarded, no longer');
  });

  test(`${s}: both in one batch`, async (t) => {
    const name = await rig.party(side, 'batch');
    const n = await note(side, name);
    const other = await onAccount(side, name);
    const d = await refund(n);
    const req = await run('request_batch_approval', {
      documents: [other, pay(d)],
    });
    const batch = await getBatch(fyo, req.batch.id);
    const { items } = (await describeBatch(fyo, batch!, {
      items: true,
    })) as Any;
    t.deepEqual(
      items.map((i: Any) => told(i)[0]?.others),
      [[[d.payment.name, 'inBatch', TOTAL]], [[other.name, 'inBatch', TOTAL]]],
      'each names the other'
    );
  });
}

closeTestFyo(fyo, __filename);
