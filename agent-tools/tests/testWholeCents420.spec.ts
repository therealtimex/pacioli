/**
 * Issue 420: an invoice of an old file is open by 177.87275, and the bank moves
 * 177.87. That pays it in full: the invoice takes what is open, the bank what
 * it moved, and the rest goes to the round-off account on the same payment.
 * Companies made by v0.31 and v0.37 (tests/fixtures/open-amounts). Synthetic.
 */
import { batchCountAsPaid, countsAsPaid } from 'agent-tools/countsAsPaid';
import { formatUnits, parseUnits } from 'agent-tools/decimal';
import { heldTaxWrong } from 'agent-tools/heldTaxWrong';
import { invokeAgentTool } from 'agent-tools/invoke';
import { dateToISO } from 'agent-tools/money';
import { partyStatement } from 'agent-tools/tools/partyStatement';
import { fromAccount } from 'agent-tools/tools/settlement';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { foreignInvoicePosition } from 'models/baseModels/Invoice/foreignInvoice';
import { WHOLE_CENT_NEED } from 'models/needVersion';
import { unallocatedPayments } from 'models/baseModels/JournalEntry/journalParty';
import { mostThatPays, roundingOf } from 'models/baseModels/Payment/paidInFull';
import { runLedgerMigration } from 'models/posting/ledgerGuard';
import { planWriteOffRepair } from 'models/posting/writeOffRepair';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import test, { Test } from 'tape';
import {
  invoiceOf,
  open,
  Row,
  unpack,
  work,
} from 'tests/fixtures/open-amounts/use';
import { getTestFyo } from 'tests/helpers';
import { MIN_APP_VERSION, RUNNING } from 'utils/appVersion';
import { Version } from 'utils/version';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const DAY = '2026-12-28';
let seq = 0;
const tool = async (fyo: Fyo, name: string, input: Row): Promise<Any> =>
  (
    await invokeAgentTool(fyo, name, {
      idempotencyKey: `whole-cents-${++seq}`,
      agentId: 'test-agent',
      reason: 'issue 420 test (synthetic)',
      ...input,
    })
  ).result;
const refused = async (fyo: Fyo, name: string, input: Row) => {
  try {
    await tool(fyo, name, input);
  } catch (error) {
    const { message, details } = error as Any;
    return JSON.stringify([message, details]);
  }
  return '(taken)';
};
const pays = (invoice: Doc, amount: string, more: Row = {}) => ({
  invoiceType: invoice.schemaName,
  invoice: invoice.name,
  amount,
  date: DAY,
  paymentMethod: 'Cash',
  cashAccount: 'Cash',
  ...more,
});
/** As in a file, without the document cache. */
const openOn = async (fyo: Fyo, { schemaName, name }: Doc) =>
  (
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['outstandingAmount'],
      filters: { name: name! },
    })) as Row[]
  )[0].outstandingAmount as string;
/** `Account debit credit`, no zeros at the end. */
const postedBy = async (fyo: Fyo, name: string) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as Row[]
  )
    .filter(({ account }) => !/GST/.test(String(account)))
    .map(
      ({ account, debit, credit }) =>
        `${String(account)} ${Number(debit)} ${Number(credit)}`
    )
    .sort();
const party = async (fyo: Fyo, name: string) => {
  const doc = (await fyo.doc.getDoc(ModelNameEnum.Party, name, {
    skipDocumentCache: true,
  })) as Any;
  return [
    String(doc.outstandingAmount as Money),
    String((await doc.outstandingAmountNow()) as Money),
  ];
};
const settings = (fyo: Fyo) => fyo.singles.AccountingSettings! as Any;
/** As in the file: the oldest Pacioli that opens it. */
const needed = async (fyo: Fyo) =>
  (
    await fyo.db.getSingleValues({
      fieldname: MIN_APP_VERSION,
      parent: ModelNameEnum.SystemSettings,
    })
  )[0]?.value;
/** Sets what is open, with its total, as an older file could hold it. */
const setOpen = async (fyo: Fyo, invoice: Doc, amount: string) => {
  const doc = await fyo.doc.getDoc(invoice.schemaName, invoice.name);
  await doc.setAndSync({ outstandingAmount: fyo.pesa(amount) });
};

test('177.87 pays 177.87275 in full, and a cancel takes it back', async (t) => {
  const file = unpack('v370', 'whole');
  await open(file, async () => undefined);
  await work(file, async (fyo) => {
    const roundOff = settings(fyo).roundOffAccount as string;
    const invoice = await invoiceOf(fyo, 'part 1');
    const was = await openOn(fyo, invoice);
    t.equal(Number(was), 177.87275);
    await settings(fyo).setAndSync('enablePartialPayment', false);

    for (const amount of ['177.86', '177.88'])
      t.ok(
        /less than the outstanding|exceeds the outstanding/.test(
          await refused(fyo, 'create_draft_payment', pays(invoice, amount))
        ),
        `${amount}: a real cent is refused`
      );
    const says = await refused(
      fyo,
      'create_draft_payment',
      pays(invoice, '177.8730')
    );
    t.ok(/Give it as 177\.87, which pays .* in full/.test(says), says);

    await settings(fyo).setAndSync('roundOffAccount', null);
    t.ok(
      /has no round-off account.*roundOffAccount/.test(
        await refused(fyo, 'create_draft_payment', pays(invoice, '177.87'))
      ),
      'without the account it says what to set'
    );
    await settings(fyo).setAndSync('roundOffAccount', roundOff);

    const { name } = (
      await tool(fyo, 'create_draft_payment', pays(invoice, '177.87'))
    ).payment;
    const payment = (await fyo.doc.getDoc('Payment', name as string)) as Any;
    t.equal(payment.amount.float, 177.87);
    t.equal(payment.for[0].amount.float, 177.87275);
    t.equal(payment.roundOff.float, -0.00275);
    const before = await party(fyo, 'part 1');
    await payment.submit();
    t.equal(Number(await openOn(fyo, invoice)), 0, 'nothing is open');
    t.deepEqual(await postedBy(fyo, name as string), [
      'Cash 177.87 0',
      'Debtors 0 177.87275',
      `${roundOff} 0.00275 0`,
    ]);
    const [stored, now] = await party(fyo, 'part 1');
    t.equal(stored, now, 'the balance is what its documents say');

    await payment.cancel();
    t.equal(await openOn(fyo, invoice), was, 'cancelled: open again');
    t.deepEqual(await party(fyo, 'part 1'), before);
  });
});

test('upwards, at exactly half, and too small to pay', async (t) => {
  const file = unpack('v370', 'up');
  await open(file, async () => undefined);
  await work(file, async (fyo) => {
    await settings(fyo).setAndSync('enablePartialPayment', false);
    const invoice = await invoiceOf(fyo, 'part 1');
    for (const [amount, whole] of [
      ['177.876', ['177.88']],
      ['177.875', ['177.88', '177.87']],
      ['177.8749', ['177.87']],
    ] as [string, string[]][]) {
      await setOpen(fyo, invoice, amount);
      for (const pay of ['177.86', '177.87', '177.88', '177.89']) {
        const input = pays(invoice, pay);
        const answer = await refused(fyo, 'create_draft_payment', input);
        t.equal(
          answer === '(taken)',
          whole.includes(pay),
          `${amount} open, ${pay} paid: ${
            whole.includes(pay) ? answer : 'refused'
          }`
        );
      }
      const says = await refused(
        fyo,
        'create_draft_payment',
        pays(invoice, '177.8751')
      );
      t.ok(says.includes(`Give it as ${whole.join(' or ')}, which`), says);
    }
    await setOpen(fyo, invoice, '0.0025');
    const none = await refused(
      fyo,
      'create_draft_payment',
      pays(invoice, '0.01')
    );
    t.ok(/exceeds/.test(none), none);
    await setOpen(fyo, invoice, '177.87275');
  });
});

test('one payment of three such invoices: one round-off row', async (t) => {
  const file = unpack('v370', 'three');
  await open(file, async () => undefined);
  await work(file, async (fyo) => {
    const roundOff = settings(fyo).roundOffAccount as string;
    const first = await invoiceOf(fyo, 'part 1');
    const all = (
      (await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['name', 'party', 'outstandingAmount'],
        filters: { submitted: true, cancelled: false },
      })) as Row[]
    ).filter((row) => /\.\d\d0*[1-9]/.test(String(row.outstandingAmount)));
    t.ok(all.length >= 3, `${all.length} such invoices`);
    const mine = all.slice(0, 3);
    for (const { name } of mine)
      await fyo.db.update('SalesInvoice', {
        name: String(name),
        party: first.party as string,
      });
    const cents = mine.map(
      (row) => Math.round(Number(row.outstandingAmount) * 100) / 100
    );
    const sum = Math.round(cents.reduce((a, b) => a + b, 0) * 100) / 100;
    const exact = mine.reduce(
      (total, row) => total.add(String(row.outstandingAmount)),
      fyo.pesa(0)
    );
    const draft = async (amount: number) => {
      const doc = fyo.doc.getNewDoc('Payment') as Any;
      await doc.set('party', first.party);
      await doc.set('paymentType', 'Receive');
      await doc.set('account', 'Debtors');
      await doc.set('paymentAccount', 'Cash');
      await doc.set('date', new Date(`${DAY}T12:00:00`));
      for (const row of mine)
        await doc.append('for', {
          referenceType: 'SalesInvoice',
          referenceName: String(row.name),
          amount: fyo.pesa(String(row.outstandingAmount)),
        });
      await doc.set('amount', fyo.pesa(amount));
      await doc.sync();
      return doc;
    };
    const payment = await draft(sum);
    t.ok(payment.roundOff.eq(fyo.pesa(sum).sub(exact)), 'the sum of the three');
    await payment.submit();
    const rows = await postedBy(fyo, payment.name as string);
    t.equal(
      rows.filter((row) => row.startsWith(roundOff)).length,
      1,
      `${rows}`
    );
    for (const { name } of mine) {
      const doc = await fyo.doc.getDoc('SalesInvoice', String(name));
      t.equal(Number(await openOn(fyo, doc)), 0, `${String(name)} is paid`);
    }
    await payment.cancel();
  });
});

test('the tax that waits moves once, and none is left wrong', async (t) => {
  const file = unpack('v310-held', 'held whole');
  await open(file, async () => undefined);
  await work(file, async (fyo) => {
    const wrong = async () => (await heldTaxWrong(fyo, DAY)).length;
    const was = await wrong();
    const held = (
      (await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['name', 'outstandingAmount'],
        filters: { submitted: true, cancelled: false },
      })) as Row[]
    ).filter(({ outstandingAmount }) => Number(outstandingAmount));
    for (const { name, outstandingAmount } of held) {
      const invoice = await fyo.doc.getDoc('SalesInvoice', String(name));
      const cents = fyo.pesa(String(outstandingAmount)).round(2);
      const draft = await tool(
        fyo,
        'create_draft_payment',
        pays(invoice, cents)
      );
      await (
        await fyo.doc.getDoc('Payment', draft.payment.name as string)
      ).submit();
      t.equal(Number(await openOn(fyo, invoice)), 0, `${cents} is all`);
    }
    t.ok(
      held.length > 2 && was >= 0,
      `${held.length} paid, ${was} named before`
    );
    t.equal(await wrong(), 0, 'and no tax is wrong');
  });
});

test('from the account: whole cents, and a rest without any money', async (t) => {
  const file = unpack('v370', 'on account');
  await open(file, async () => undefined);
  await work(file, async (fyo) => {
    await settings(fyo).setAndSync('enablePartialPayment', false);
    const roundOff = settings(fyo).roundOffAccount as string;
    const invoice = await invoiceOf(fyo, 'part 1');
    const advance = fyo.doc.getNewDoc('Payment') as Any;
    for (const [field, value] of Object.entries({
      party: 'part 1',
      paymentType: 'Receive',
      account: 'Debtors',
      paymentAccount: 'Cash',
      date: new Date(`${DAY}T12:00:00`),
      amount: fyo.pesa('177.87'),
    }))
      await advance.set(field, value);
    await advance.sync();
    await advance.submit();

    const settle = (more: Row = {}) =>
      tool(fyo, 'create_draft_settlement', {
        party: 'part 1',
        date: DAY,
        invoices: [{ schemaName: 'SalesInvoice', name: invoice.name, ...more }],
      });
    const post = async (name: string) =>
      await ((await fyo.doc.getDoc('JournalEntry', name)) as Any).submit();
    const first = await settle();
    t.deepEqual(
      [first.countsAsPaid.amount, first.countsAsPaid.more],
      ['0.00275', false]
    );
    t.equal(
      first.countsAsPaid.note,
      `${invoice.name!} counts as paid in full. The rest of 0.00275 is a rounding difference and goes to ${roundOff}.`
    );
    t.equal(Number(first.onAccount[0].left), 0, 'all of it is used');
    const both = [
      { schemaName: 'JournalEntry', name: first.name as string },
      { schemaName: 'Payment', name: advance.name as string },
    ];
    const { countAsPaid } = await batchCountAsPaid(fyo, both, 'pending');
    t.deepEqual(
      countAsPaid?.map(({ name }) => name),
      [first.name],
      'a batch names it, and no other document'
    );
    t.deepEqual(await batchCountAsPaid(fyo, both, 'approved'), {});
    const again = await refused(fyo, 'create_draft_settlement', {
      party: 'part 1',
      date: DAY,
      invoices: [{ schemaName: 'SalesInvoice', name: invoice.name }],
    });
    t.ok(
      /has 0\.00 on account.*already take 177\.87\b(?!\d)/.test(again),
      `the draft takes exactly 177.87 of it: ${again}`
    );
    await post(first.name as string);
    t.equal(Number(await openOn(fyo, invoice)), 0);
    t.deepEqual((await party(fyo, 'part 1')).map(Number), [0, 0]);
    await ((await fyo.doc.getDoc('JournalEntry', first.name)) as Any).cancel();

    // As an older payment of 177.87 left it: no money can take this rest.
    await setOpen(fyo, invoice, '0.00275');
    await settings(fyo).setAndSync('roundOffAccount', null);
    t.ok(
      /has no round-off account.*roundOffAccount/.test(
        await refused(fyo, 'create_draft_settlement', {
          party: 'part 1',
          date: DAY,
          invoices: [{ schemaName: 'SalesInvoice', name: invoice.name }],
        })
      ),
      'without the account it says what to set'
    );
    await tool(fyo, 'update_accounting_settings', {
      roundOffAccount: roundOff,
    });
    t.equal(settings(fyo).roundOffAccount, roundOff, 'and the tool sets it');
    const rest = await settle();
    t.deepEqual(rest.countsAsPaid.invoices, [invoice.name]);
    await post(rest.name as string);
    t.equal(Number(await openOn(fyo, invoice)), 0, 'the rest is gone');
    t.deepEqual(await postedBy(fyo, rest.name as string), [
      'Debtors 0 0.00275',
      `${roundOff} 0.00275 0`,
    ]);
    await ((await fyo.doc.getDoc('JournalEntry', rest.name)) as Any).cancel();
    await setOpen(fyo, invoice, '177.87275');
  });
});

test('a rest of an older payment: its entry takes back tax moved twice', async (t) => {
  const file = unpack('v310-held', 'held rest');
  await open(file, async () => undefined);
  await work(file, async (fyo) => {
    await settings(fyo).setAndSync('enablePartialPayment', true);
    const invoice = await invoiceOf(fyo, 'cancelled payment');
    const row = {
      party: 'cancelled payment',
      outstandingAmount: await openOn(fyo, invoice),
    };
    const whole = fyo.pesa(
      Math.floor(Number(row.outstandingAmount) * 100) / 100
    );
    const old = fyo.doc.getNewDoc('Payment') as Any;
    for (const [field, value] of Object.entries({
      party: row.party,
      paymentType: 'Receive',
      account: 'Debtors',
      paymentAccount: 'Cash',
      date: new Date('2026-11-05T12:00:00'),
    }))
      await old.set(field, value);
    // As v0.4.75 entered it: 177.87 of the invoice, not what is open.
    await old.append('for', {
      referenceType: 'SalesInvoice',
      referenceName: invoice.name,
      amount: whole,
    });
    old.for[0].amount = whole;
    old.amount = whole;
    await old.sync();
    t.ok(old.roundOff.isZero() && old.for[0].amount.eq(whole), String(whole));
    await old.submit();
    // As v0.4.74 left it: 8.68 too much from each of the two accounts.
    for (const tax of (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
      fields: ['name', 'amount'],
      filters: { parent: old.name },
    })) as Row[])
      await fyo.db.update(ModelNameEnum.TaxSummary, {
        name: String(tax.name),
        amount: fyo.pesa(String(tax.amount)).add(8.68),
      });
    const wrong = async () =>
      (await heldTaxWrong(fyo, '2027-12-31'))
        .filter(({ name }) => name === invoice.name)
        .map(({ amount }) => Number(amount));
    t.deepEqual(await wrong(), [8.68, 8.68], 'too much was moved');

    const drafted = await tool(fyo, 'create_draft_settlement', {
      party: row.party,
      date: DAY,
      invoices: [{ schemaName: 'SalesInvoice', name: invoice.name }],
    });
    const { tax, date, note } = drafted.countsAsPaid;
    t.deepEqual(
      tax.map(({ amount, from, to }: Row) => [Number(amount), from, to]).sort(),
      [
        [8.68, 'IGST', 'CGST'],
        [8.68, 'IGST', 'SGST'],
      ],
      'the approver reads what tax it takes back'
    );
    t.equal(date, DAY);
    t.ok(
      /moved too much tax, so this also moves 8\.68 back, from IGST to .* earlier month/.test(
        note as string
      ),
      note
    );
    const entry = { schemaName: 'JournalEntry', name: drafted.name as string };
    // Paid this month: no word of a return that has been filed.
    const paidOn = (date: string) =>
      fyo.db.update('Payment', { name: old.name as string, date });
    const day = dateToISO(old.date)!;
    await paidOn(`${DAY.slice(0, 8)}01`);
    const same = await countsAsPaid(fyo, entry);
    t.equal(same?.earlierMonth, false);
    t.notOk(/earlier month/.test(same!.note), same!.note);
    await paidOn(day);
    t.equal((await countsAsPaid(fyo, entry))?.earlierMonth, true);

    // One account that holds the tax of two others: each is named once.
    const lines = (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
        fields: ['name', 'heldTaxOf', 'heldTaxFrom'],
        filters: { parent: entry.name },
      })) as Row[]
    ).filter(({ heldTaxOf }) => heldTaxOf);
    const held = async (from: (line: Row) => string) => {
      for (const line of lines)
        await fyo.db.update(ModelNameEnum.JournalEntryAccount, {
          name: String(line.name),
          heldTaxFrom: from(line),
        });
    };
    await held(() => 'IGST');
    const both = await countsAsPaid(fyo, entry);
    t.deepEqual(both?.tax.map(({ to, back }) => [to, back]).sort(), [
      ['CGST', false],
      ['SGST', false],
    ]);
    t.ok(/8\.68 of tax that was still waiting, from IGST/.test(both!.note));
    await held(({ heldTaxFrom }) => String(heldTaxFrom));

    await ((await fyo.doc.getDoc('JournalEntry', entry.name)) as Any).submit();
    t.equal(Number(await openOn(fyo, invoice)), 0);
    t.deepEqual(await wrong(), [], 'and the tax is right');
    t.equal(drafted.countsAsPaid.needs, null);
    t.notOk(await needed(fyo), 'an older Pacioli can read an entry');
  });
});

test('with a write-off too: the start has nothing to repair', async (t) => {
  const file = unpack('v370', 'write-off');
  await open(file, async () => undefined);
  await work(file, async (fyo) => {
    const invoice = await invoiceOf(fyo, 'part 1');
    const old = (await planWriteOffRepair(fyo)).notRepaired.length;
    t.notOk(fyo.singles.SystemSettings?.get(MIN_APP_VERSION), 'any version');
    const { payment } = await tool(
      fyo,
      'create_draft_payment',
      pays(invoice, '177.87', { writeoff: '1' })
    );
    const its = await countsAsPaid(fyo, {
      schemaName: 'Payment',
      name: payment.name as string,
    });
    t.equal(its?.needs, WHOLE_CENT_NEED);
    t.ok(
      its?.note.endsWith(
        `Once it is posted, this company file opens only in Pacioli ${WHOLE_CENT_NEED} or later.`
      ),
      its?.note
    );
    t.notOk(await needed(fyo), 'a draft changes nothing about that');
    await ((await fyo.doc.getDoc('Payment', payment.name)) as Any).submit();
    t.equal(Number(await openOn(fyo, invoice)), 0, 'paid in full');
    const rows = await postedBy(fyo, payment.name as string);
    t.ok(rows.includes('Cash 176.87 0'), rows.join('; '));
    t.ok(rows.includes('Debtors 0 177.87275'));
    const { lines } = await partyStatement(fyo, {
      party: 'part 1',
      fromDate: DAY,
      toDate: DAY,
    });
    const shown = lines.find(({ name }) => name === payment.name)?.payment;
    t.deepEqual(
      [shown?.moved, shown?.writtenOff, shown?.settled].map(Number),
      [176.87, 1, 177.87275],
      'the statement: moved, written off, settled'
    );
    t.equal(
      fyo.singles.SystemSettings?.get(MIN_APP_VERSION),
      Version.gt(WHOLE_CENT_NEED, RUNNING) ? RUNNING : WHOLE_CENT_NEED,
      'an older Pacioli would read it wrongly'
    );
    const { receivable } = await unallocatedPayments(fyo, 'part 1');
    t.ok(receivable.isZero(), 'and none of it is on account');
    const plan = await planWriteOffRepair(fyo);
    t.deepEqual(
      [plan.repaired.length, plan.changes.length, plan.notRepaired.length],
      [0, 0, old]
    );
  });
});

test('only a rounding counts as one, not all that uses the account', async (t) => {
  const file = unpack('v370', 'whole');
  await open(file, async () => undefined);
  await work(file, async (fyo) => {
    const invoice = await invoiceOf(fyo, 'part 1');
    /** An entry that settles the invoice with this much money. */
    const said = async (cash: string) => {
      const all = fyo.pesa(await openOn(fyo, invoice));
      const zero = fyo.pesa(0);
      const entry = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
        entryType: 'Journal Entry',
        date: new Date(DAY),
        accounts: [
          { account: 'Cash', debit: fyo.pesa(cash), credit: zero },
          {
            account: settings(fyo).roundOffAccount as string,
            debit: all.sub(fyo.pesa(cash)),
            credit: zero,
          },
          {
            account: 'Debtors',
            debit: zero,
            credit: all,
            party: 'part 1',
            referenceType: invoice.schemaName,
            referenceName: invoice.name,
          },
        ],
      });
      await entry.sync();
      const { schemaName, name } = entry;
      return await countsAsPaid(fyo, { schemaName, name: name! });
    };
    t.deepEqual((await said('177.87'))?.invoices, [invoice.name]);
    t.equal(await said('172.87'), null, '5.00 more on the account: no note');
    t.equal(await said('177.86'), null, 'a cent more: no note either');
  });
});

test('three invoices: their total, or each one, and nothing between', async (t) => {
  const file = unpack('v370', 'three');
  await open(file, async () => undefined);
  await work(file, async (fyo) => {
    const all: Doc[] = [];
    for (const who of ['part 1', 'part 2', 'part 3']) {
      const doc = (await invoiceOf(fyo, who)) as Any;
      const values = {
        party: 'part 1',
        outstandingAmount: fyo.pesa('177.87275'),
      };
      Object.assign(doc, values);
      await fyo.db.update(doc.schemaName, { name: doc.name, ...values });
      const rows = (await fyo.db.getAllRaw(
        ModelNameEnum.AccountingLedgerEntry,
        {
          fields: ['name'],
          filters: { party: who, account: 'Debtors' },
        }
      )) as Row[];
      await runLedgerMigration(
        fyo,
        { name: 'one-customer', reason: 'test (synthetic)', by: 'test' },
        async (writer) => {
          for (const { name } of rows)
            await writer.update({ name: String(name), party: 'part 1' });
        }
      );
      all.push(doc);
    }
    const paid = async (amount: string) => {
      const doc = fyo.doc.getNewDoc('Payment') as Any;
      for (const [field, value] of Object.entries({
        party: 'part 1',
        paymentType: 'Receive',
        account: 'Debtors',
        paymentAccount: 'Cash',
        date: new Date(`${DAY}T12:00:00`),
      }))
        await doc.set(field, value);
      for (const { schemaName, name } of all)
        await doc.append('for', {
          referenceType: schemaName,
          referenceName: name,
          amount: fyo.pesa('177.87275'),
        });
      await doc.set('amount', fyo.pesa(amount));
      await doc.sync();
      await doc.submit();
      return doc;
    };
    const why = async (amount: string) =>
      await paid(amount).then(
        () => '',
        (e: Error) => e.message
      );
    // 533.61825 together.
    for (const [amount, rest] of [
      ['533.62', 0.00175],
      ['533.61', -0.00825],
    ] as [string, number][]) {
      const doc = await paid(amount);
      t.equal(doc.roundOff.float, rest, `${amount} pays all three`);
      for (const one of all) t.equal(Number(await openOn(fyo, one)), 0);
      await doc.cancel();
    }
    for (const amount of ['533.60', '533.615', '533.63'])
      t.ok(await why(amount), `${amount} doesn't: ${await why(amount)}`);

    const advance = async (amount: string) => {
      const doc = fyo.doc.getNewDoc('Payment') as Any;
      for (const [field, value] of Object.entries({
        party: 'part 1',
        paymentType: 'Receive',
        account: 'Debtors',
        paymentAccount: 'Cash',
        date: new Date(`${DAY}T12:00:00`),
        amount: fyo.pesa(amount),
      }))
        await doc.set(field, value);
      await doc.sync();
      await doc.submit();
      return doc;
    };
    for (const [there, used] of [
      ['533.61', 533.61],
      ['533.62', 533.62],
      ['600', 533.62],
    ] as [string, number][]) {
      const money = await advance(there);
      const its = await tool(fyo, 'create_draft_settlement', {
        party: 'part 1',
        date: DAY,
        invoices: all.map(({ schemaName, name }) => ({ schemaName, name })),
      });
      t.equal(Number(its.onAccount[0].used), used, `${there} on account`);
      t.equal(its.countsAsPaid.invoices.length, 3);
      await ((await fyo.doc.getDoc('JournalEntry', its.name)) as Any).delete();
      await money.cancel();
    }
    t.ok(
      /less than the 533\.62 asked/.test(
        await refused(fyo, 'create_draft_settlement', {
          party: 'part 1',
          date: DAY,
          invoices: all.map(({ schemaName, name }) => ({ schemaName, name })),
        })
      )
    );
  });
});

test('a bill: the bank pays 177.87 or 177.88, and the rest has its own side', async (t) => {
  const file = unpack('v370', 'bill');
  await open(file, async () => undefined);
  await work(file, async (fyo) => {
    const roundOff = settings(fyo).roundOffAccount as string;
    const sale = (await invoiceOf(fyo, 'part 1')) as Any;
    const supplier = fyo.doc.getNewDoc(ModelNameEnum.Party, {
      name: 'Bill Supplier (synthetic)',
      role: 'Supplier',
    });
    await supplier.sync();
    for (const [open, pay, rest] of [
      ['177.87275', '177.87', `${roundOff} 0 0.00275`],
      ['177.876', '177.88', `${roundOff} 0.004 0`],
    ]) {
      const bill = fyo.doc.getNewDoc(ModelNameEnum.PurchaseInvoice) as Any;
      await bill.set('party', supplier.name);
      await bill.set('date', new Date(`${DAY}T12:00:00`));
      await bill.append('items', {
        item: sale.items[0].item,
        quantity: 1,
        rate: fyo.pesa(178),
      });
      await bill.sync();
      await bill.submit();
      await setOpen(fyo, bill as Doc, open);
      const { name } = (
        await tool(fyo, 'create_draft_payment', pays(bill as Doc, pay))
      ).payment;
      const payment = (await fyo.doc.getDoc('Payment', name as string)) as Any;
      await payment.submit();
      t.equal(Number(await openOn(fyo, bill as Doc)), 0, `${pay} pays ${open}`);
      t.deepEqual(
        await postedBy(fyo, name as string),
        [`Cash 0 ${pay}`, `Creditors ${open} 0`, rest].sort()
      );
      const { payable } = await unallocatedPayments(fyo, supplier.name!);
      t.ok(payable.isZero(), 'and none of it is on account');
    }
  });
});

for (const [rate, difference] of [
  ['83.21', -0.2282275],
  ['84.5', 308.2617725],
] as const)
  test(`dollars at ${rate}: the whole cent pays them in full`, async (t) => {
    const file = unpack('v120', `dollars at ${rate}`);
    await open(file, async () => undefined);
    await work(file, (fyo) => dollars(t, fyo, rate, difference));
  });

async function dollars(t: Test, fyo: Fyo, rate: string, difference: number) {
  const invoice = await invoiceOf(fyo, 'dollars');
  const books = settings(fyo);
  for (const [key, rootType] of [
    ['exchangeGainAccount', 'Income'],
    ['exchangeLossAccount', 'Expense'],
  ]) {
    const [account] = (await fyo.db.getAllRaw('Account', {
      filters: { rootType, isGroup: false },
    })) as Row[];
    await books.setAndSync(key, account.name);
  }
  await books.setAndSync('enablePartialPayment', false);
  // What Frappe Books had recorded as paid.
  const [{ parent }] = (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['parent'],
    filters: { referenceName: invoice.name! },
  })) as Row[];
  await (await fyo.doc.getDoc('Payment', String(parent))).cancel();
  const state = async () => {
    const { foreign } = (await foreignInvoicePosition(
      fyo,
      invoice.schemaName,
      invoice.name!
    ))!;
    return [
      Number(String(foreign)),
      Number(await openOn(fyo, invoice)),
      ...(await party(fyo, 'dollars')).map(Number),
    ];
  };
  const all = [239.14, ...Array<number>(3).fill(19899.0682275)];
  t.deepEqual(await state(), all, '239.14275 dollars are open');
  const paying = (amount: string) =>
    pays(invoice, amount, { exchangeRate: rate });
  for (const amount of ['239.13', '239.15'])
    t.ok(
      /less than the outstanding|exceeds the outstanding/.test(
        await refused(fyo, 'create_draft_payment', paying(amount))
      ),
      `${amount}: a real cent is refused`
    );

  const { journalEntry } = await tool(
    fyo,
    'create_draft_payment',
    paying('239.14')
  );
  t.equal(Number(journalEntry.exchangeDifference), difference, 'the rest');
  const entry = await fyo.doc.getDoc('JournalEntry', journalEntry.name);
  await entry.submit();
  t.deepEqual(await state(), [0, 0, 0, 0], 'nothing stays open');
  const posted = await postedBy(fyo, journalEntry.name);
  t.equal(posted.length, 3, posted.join(', '));
  t.notOk(
    posted.some((row) => row.startsWith(String(books.roundOffAccount))),
    'an exchange difference, not a round-off'
  );
  await entry.cancel();
  t.deepEqual(await state(), all, 'a cancel takes it back');
}

/** No company: only its currency. */
const inRupees = () => {
  const fyo = getTestFyo();
  (fyo.singles as Any).SystemSettings = { currency: 'INR' };
  return fyo;
};

test('what pays several invoices, in numbers', (t) => {
  const fyo = inRupees();
  const pays = (amount: string, open: string[]) => {
    const rows = open.map((one) => fyo.pesa(one));
    const total = rows.reduce((sum, one) => sum.add(one), fyo.pesa(0));
    const paid = fyo.pesa(amount);
    return paid.eq(total) || paid.sub(roundingOf(fyo, paid, rows)).eq(total);
  };
  const three = (one: string) => [one, one, one];
  for (const [amount, open, yes] of [
    ['533.61825', three('177.87275'), true],
    ['533.62', three('177.87275'), true],
    ['533.61', three('177.87275'), true],
    ['533.60', three('177.87275'), false],
    ['533.63', three('177.87275'), false],
    ['533.615', three('177.87275'), false],
    // At exactly half each one has two, so every cent from 533.61 to 533.64.
    ['533.61', three('177.875'), true],
    ['533.64', three('177.875'), true],
    ['533.65', three('177.875'), false],
    ['533.615', three('177.875'), false],
    // Whole ones beside it leave its half as it is.
    ['277.87', ['177.87275', '100'], true],
    ['277.88', ['177.87275', '100'], false],
    ['200.01', ['100', '100'], false],
  ] as [string, string[], boolean][])
    t.equal(pays(amount, open), yes, `${amount} of ${open.join(' + ')}`);
  for (const [open, most] of [
    [three('177.87275'), 533.62],
    [three('177.8749'), 533.6247],
    [three('177.876'), 533.64],
    [['100', '100'], 200],
  ] as [string[], number][])
    t.equal(
      mostThatPays(
        fyo,
        open.map((one) => fyo.pesa(one))
      ).float,
      most
    );
  t.end();
});

test('four invoices: what is taken from the account', (t) => {
  const fyo = inRupees();
  const open = { given: null, outstanding: parseUnits('177.8749')! };
  // 711.4996 together: 711.50 as one, 711.48 as four.
  for (const [there, taken] of [
    ['711.48', 711.48],
    ['711.49', 711.48],
    ['711.50', 711.5],
    ['711.4996', 711.4996],
    ['711.47', 711.5],
    ['900', 711.5],
  ] as [string, number][])
    t.equal(
      Number(
        formatUnits(
          fromAccount(fyo, [open, open, open, open], parseUnits(there)!)
        )
      ),
      taken,
      `${there} there`
    );
  t.end();
});
