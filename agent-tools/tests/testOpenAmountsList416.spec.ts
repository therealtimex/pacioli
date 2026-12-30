/**
 * Issue 416: what the owner and the agent are told of the invoices from Frappe
 * Books that showed another amount open than was owed, and the owner's answers.
 * Files made by v0.12 and v0.37 (tests/fixtures/open-amounts/generate.ts):
 * goods for 233.31 and 10% tax, mostly less 7.5%. Synthetic (rule 9).
 */
import {
  invoiceInDoubt,
  OpenAmountOnList,
  openAmountsInDoubt,
  openAmountsToLookAt,
} from 'agent-tools/openAmountsList';
import { answerOpenAmounts } from 'agent-tools/openAmountsOwner';
import { decideApproval } from 'agent-tools/approvals';
import { invokeAgentTool } from 'agent-tools/invoke';
import { invoiceSettlements } from 'agent-tools/invoiceSettlements';
import { notesToLookAt } from 'agent-tools/noteTotals';
import { readOpenAmounts } from 'agent-tools/openAmounts';
import BetterSQLite3 from 'better-sqlite3';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import path from 'path';
import type { Money } from 'pesa';
import test from 'tape';
import {
  draft,
  entry,
  invoiceOf,
  nameIt,
  open,
  openedOnly,
  pay,
  unpack,
  work,
} from 'tests/fixtures/open-amounts/use';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const NOTES = path.join(__dirname, '../../tests/fixtures/old-notes');
const of = (list: OpenAmountOnList[], party: string) =>
  list.find((one) => one.party === party)!;
const states = (list: OpenAmountOnList[]) => {
  const out: Record<string, number> = {};
  for (const { state } of list) out[state] = (out[state] ?? 0) + 1;
  return out;
};
const answer = (fyo: Fyo, one: OpenAmountOnList, word: string) =>
  answerOpenAmounts(
    fyo,
    {
      invoices: [
        { schemaName: one.schemaName, name: one.name, state: one.state },
      ],
      answer: word,
    },
    { approverId: 'Sample Owner', approverKind: 'human', reason: 'compared' }
  );

test('paid too much: asks what came in', async (t) => {
  await open(unpack('v370'), async (fyo) => {
    const list = await openAmountsToLookAt(fyo);
    t.deepEqual(states(list), { paidTooMuch: 1, putRight: 14 });
    const [first] = list;
    t.equal(first.party, 'paid as proposed', 'the question is first');
    t.deepEqual(first.asks, {
      payment: first.settledBy[0].name,
      recorded: '256.64',
      other: '239.14',
    });
    t.equal(
      first.words,
      `Invoice ${first.name} is recorded as paid 17.50 INR too much, because Frappe Books proposed more than was owed. Did 256.64 INR come in with ${first.settledBy[0].name}, or 239.14 INR? Compare it with your bank or cash. If all of it came in, 17.50 INR belongs to paid as proposed. If less came in, ask your accountant how to correct the payment.`
    );
    const part = of(list, 'part 1');
    t.deepEqual([part.shown, part.open, part.asks], ['195.37', '177.87', null]);

    const doubt = async () =>
      (
        await openAmountsInDoubt(fyo, '2026-12-31')
      ).openAmountsInDoubt?.invoices.map(({ name }) => name);
    t.deepEqual(await doubt(), [first.name], 'and only that one is in doubt');

    let all = await answer(fyo, first, 'lessCameIn');
    t.equal(of(all, first.party).answer?.answer, 'lessCameIn');
    t.ok(
      of(await openAmountsToLookAt(fyo), first.party).toDo?.includes(
        'ask the accountant how to correct PAY-'
      ),
      'less came in: it stays, with what is to do'
    );
    await answer(fyo, first, 'open');
    all = await answer(fyo, first, 'cameIn');
    t.equal(of(all, first.party).toDo, null);
    t.notOk(
      of(await openAmountsToLookAt(fyo), first.party),
      'all of it came in: answered'
    );
    t.equal(await doubt(), undefined, 'and in doubt no more');

    await answer(fyo, part, 'seen');
    t.equal((await openAmountsToLookAt(fyo)).length, 13, 'seen: gone too');
    for (const [one, word] of [
      [part, 'cameIn'],
      [{ ...part, answer: undefined }, 'seen'],
      [{ ...of(list, 'part 2'), state: 'unclear' }, 'seen'],
      [{ ...of(list, 'part 2'), name: 'SINV-9999' }, 'seen'],
    ] as [OpenAmountOnList, string][])
      t.ok(
        await answer(fyo, one, word).then(
          () => false,
          (e: Error) => /Nothing was saved/.test(JSON.stringify(e))
        ),
        `refused: ${one.name}, ${one.state}, ${word}`
      );
  });
});

test('paid too little: asks before the customer is asked', async (t) => {
  const file = unpack('v120');
  await open(file, async (fyo) => {
    const list = await openAmountsToLookAt(fyo);
    t.deepEqual(states(list), { paidTooLittle: 2, putRight: 17 });
    const its = of(list, 'no discount, as proposed');
    t.deepEqual([its.shown, its.open], ['0.00', '23.33']);
    t.deepEqual(its.asks, {
      payment: its.settledBy[0].name,
      recorded: '233.31',
      other: '256.64',
    });
    t.ok(
      its.words.endsWith(
        'or 256.64 INR? Compare it with your bank or cash before you ask no discount, as proposed for money.'
      )
    );
    for (const [word, says] of [
      ['cameIn', 'unless it was entered as something else, as income'],
      ['letGo', 'asks the accountant first'],
    ]) {
      await answer(fyo, its, word);
      t.ok(
        of(await openAmountsToLookAt(fyo), its.party).toDo?.includes(says),
        `${word}: it stays, with what is to do`
      );
      await answer(fyo, its, 'open');
    }
    await answer(fyo, its, 'cameIn');
  });
  await work(file, async (fyo) => {
    await pay(fyo, 'no discount, as proposed', '23.3310');
  });
  await open(file, async (fyo) => {
    t.notOk(
      of(await openAmountsToLookAt(fyo), 'no discount, as proposed'),
      'the rest is entered: nothing is asked again'
    );
  });
});

test('an entry without a customer: what the accountant enters closes it', async (t) => {
  const file = unpack('v120', 'without a customer');
  const who = 'no discount, as proposed';
  const onDebtors = async (fyo: Fyo) => {
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['debit', 'credit', 'party'],
      filters: { account: 'Debtors', reverted: false },
    })) as { debit: string; credit: string; party: string | null }[];
    const sum = (of: typeof rows) =>
      Math.round(
        of.reduce((a, b) => a + Number(b.debit) - Number(b.credit), 0) * 1e4
      ) / 1e4;
    return [
      sum(rows),
      sum(rows.filter(({ party }) => party === who)),
      sum(rows.filter(({ party }) => !party)),
    ];
  };
  await open(file, async () => undefined);
  await work(file, (fyo) => entry(fyo, who, '23.3310', { named: false }));
  let before: number[] = [];
  await open(file, async (fyo) => {
    const its = of(await openAmountsToLookAt(fyo), who);
    t.equal(its.withoutParty.length, 1);
    await answer(fyo, its, 'cameIn');
    const { toDo } = of(await openAmountsToLookAt(fyo), who);
    t.ok(toDo?.includes("Don't enter it a second time"), toDo ?? '');
    before = await onDebtors(fyo);
    t.deepEqual(before.slice(1), [23.331, -23.331], 'both stand on Debtors');
  });
  await work(file, (fyo) => nameIt(fyo, who, '23.3310'));
  await open(file, async (fyo) => {
    t.deepEqual(await onDebtors(fyo), [before[0], 0, 0], 'each is closed');
    t.equal(
      Number(
        await fyo.getValue('Party', who, 'outstandingAmount').then(String)
      ),
      0
    );
    t.notOk(of(await openAmountsToLookAt(fyo), who), 'and nothing is asked');
  });
});

test('an answer is for the amount it was given for', async (t) => {
  await open(unpack('v120', 'amount'), async (fyo) => {
    const its = of(await openAmountsToLookAt(fyo), 'paid as proposed');
    await answer(fyo, its, 'stillOwed');
    t.notOk(of(await openAmountsToLookAt(fyo), its.party), 'answered');
    await fyo.db.update('SalesInvoice', {
      name: its.name,
      outstandingAmount: fyo.pesa('4.83275'),
    });
    t.ok(of(await openAmountsToLookAt(fyo), its.party), 'asked again');
    await fyo.db.update('SalesInvoice', {
      name: its.name,
      outstandingAmount: fyo.pesa('5.83275'),
    });
  });
});

test('an answer is not for another sum that was paid too much', async (t) => {
  const file = unpack('v370', 'another sum');
  const party = 'paid as proposed';
  await open(file, async (fyo) => {
    const its = of(await openAmountsToLookAt(fyo), party);
    t.equal(its.over, '17.50');
    await answer(fyo, its, 'cameIn');
    t.notOk(of(await openAmountsToLookAt(fyo), party), 'answered');
  });
  // As if 16.50 had been too much when the owner answered.
  const db = new BetterSQLite3(file);
  const { changes } = db
    .prepare(
      `update AuditRecord set after = replace(after, '"17.50"', '"16.50"')
        where after like '%"about":"17.50"%'`
    )
    .run();
  db.close();
  t.equal(changes, 1);
  await open(file, async (fyo) => {
    const again = of(await openAmountsToLookAt(fyo), party);
    t.equal(again?.state, 'paidTooMuch', 'the same state, asked again');
  });
});

test("one customer's list names no other", async (t) => {
  await open(unpack('v370', 'one party'), async (fyo) => {
    const all = await openAmountsToLookAt(fyo);
    t.ok(new Set(all.map(({ party }) => party)).size > 5, 'many have one');
    const its = await openAmountsToLookAt(fyo, { party: 'part 1' });
    t.deepEqual([...new Set(its.map(({ party }) => party))], ['part 1']);
  });
});

test('a part paid in Pacioli: the question stays about the older payment', async (t) => {
  const file = unpack('v120', 'part after');
  const who = 'no discount, as proposed';
  await open(file, async (fyo) => {
    await answer(fyo, of(await openAmountsToLookAt(fyo), who), 'stillOwed');
    t.notOk(of(await openAmountsToLookAt(fyo), who), 'answered');
  });
  await work(file, async (fyo) => {
    await fyo.singles.AccountingSettings!.setAndSync(
      'enablePartialPayment',
      true
    );
    await pay(fyo, who, '10');
  });
  await open(file, async (fyo) => {
    t.notOk(of(await openAmountsToLookAt(fyo), who), 'it was answered');
    const its = of(await openAmountsToLookAt(fyo, { answered: true }), who);
    t.deepEqual([its.state, its.open], ['paidTooLittle', '13.33']);
    t.equal(its.settledBy.length, 2);
    t.deepEqual(
      its.asks,
      {
        payment: its.settledBy[0].name,
        recorded: '233.31',
        other: '256.64',
      },
      'not about the 10 that was entered here'
    );
  });
});

test('a payment that was too small is cancelled: nothing to ask, all answers', async (t) => {
  const file = unpack('v120', 'cancelled');
  const who = 'paid as proposed';
  let first: OpenAmountOnList;
  await open(file, async (fyo) => {
    first = of(await openAmountsToLookAt(fyo), who);
    t.equal(first.state, 'paidTooLittle');
  });
  const everything = async (fyo: Fyo) => {
    const asOf = '2026-12-31';
    const from = { fromDate: '2022-01-01', toDate: asOf };
    for (const [name, input] of [
      ['get_open_amounts', {}],
      ['get_party_statement', { party: who, ...from }],
      ['list_overdue', { asOf }],
      ['list_outstanding_invoices', {}],
      ['get_chase_list', { asOf }],
      ['get_payment_behaviour', { asOf }],
    ] as [string, Record<string, unknown>][])
      t.ok(
        await invokeAgentTool(fyo, name, input).then(
          () => true,
          (e: Error) => t.comment(e.message)
        ),
        name
      );
    const invoice = await fyo.doc.getDoc(first.schemaName, first.name);
    t.deepEqual(await invoiceInDoubt(fyo, invoice), {}, 'the invoice’s page');
  };
  await work(file, async (fyo) => {
    await (await fyo.doc.getDoc('Payment', first.settledBy[0].name)).cancel();
  });
  await open(file, async (fyo) => {
    await everything(fyo);
    const its = of(await openAmountsToLookAt(fyo), who);
    t.deepEqual([its.state, its.open, its.asks], ['putRight', '239.14', null]);
  });
  await work(file, async (fyo) => {
    await fyo.singles.AccountingSettings!.setAndSync(
      'enablePartialPayment',
      true
    );
    await pay(fyo, who, '200');
  });
  await open(file, async (fyo) => {
    await everything(fyo);
    t.equal(
      of(await openAmountsToLookAt(fyo), who).state,
      'putRight',
      'the payment entered here isn’t asked about'
    );
  });
});

test('a payment that was too much is cancelled: what is right until the next start', async (t) => {
  const file = unpack('v370', 'too much cancelled');
  const who = 'paid as proposed';
  let payment = '';
  await open(file, async (fyo) => {
    payment = of(await openAmountsToLookAt(fyo), who).settledBy[0].name;
  });
  await work(file, async (fyo) => {
    await (await fyo.doc.getDoc('Payment', payment)).cancel();
    const its = of(await openAmountsToLookAt(fyo), who);
    t.deepEqual(
      [its.state, its.atNextStart, its.open, its.owed],
      ['unclear', true, '256.64', '239.14']
    );
    t.ok(
      /shows 256\.64 INR open, but 239\.14 INR is right.*enter no payment/.test(
        its.words
      ),
      its.words
    );
  });
  await open(file, async (fyo) => {
    const its = of(await openAmountsToLookAt(fyo), who);
    t.deepEqual(
      [its.state, its.open],
      ['putRight', '239.14'],
      'the next start'
    );
  });
});

test('dollars, made here and returned in three parts: rounding is no question', async (t) => {
  const file = unpack('v370', 'dollars here');
  await work(file, async (fyo) => {
    const { account } = await invoiceOf(fyo, 'dollars');
    const party = 'Dollar Buyer';
    await fyo.doc
      .getNewDoc('Party', { name: party, role: 'Customer', currency: 'USD' })
      .sync();
    const make = async (quantity: number, head: Record<string, unknown>) => {
      const doc = fyo.doc.getNewDoc('SalesInvoice');
      for (const [field, value] of Object.entries({
        party,
        account,
        date: new Date('2026-12-28T12:00:00'),
        currency: 'USD',
        exchangeRate: 1.1116666667,
        ...head,
      }))
        await doc.set(field, value as string);
      await doc.append('items', {});
      const [line] = doc.items as Doc[];
      await line.set('item', 'Cloth untaxed');
      await line.set('quantity', quantity);
      await line.set('rate', fyo.pesa(10));
      await doc.sync();
      await doc.submit();
      return doc;
    };
    const sale = await make(3, {});
    t.deepEqual([sale.currency, sale.exchangeRate], ['USD', 1.1116666667]);
    for (let i = 0; i < 3; i++)
      await make(-1, { returnAgainst: sale.name, returnReason: 'Sample' });
    const [{ outstandingAmount, baseGrandTotal }] = (await fyo.db.getAllRaw(
      'SalesInvoice',
      {
        fields: ['outstandingAmount', 'baseGrandTotal'],
        filters: { name: sale.name! },
      }
    )) as Record<string, string>[];
    const { settlements } = await invoiceSettlements(
      fyo,
      'SalesInvoice',
      sale.name!
    );
    t.comment(
      `${baseGrandTotal}, ${outstandingAmount} open; ${settlements
        .map(({ amount }) => String(amount))
        .join(' + ')}`
    );
    const named = async () =>
      (await readOpenAmounts(fyo, party)).some(
        ({ name }) => name === sale.name
      );
    t.notOk(await named(), 'as Pacioli leaves it');
    const set = (sum: number) =>
      fyo.db.update('SalesInvoice', {
        name: sale.name!,
        outstandingAmount: fyo.pesa(sum),
      });
    await set(-0.03);
    t.notOk(await named(), 'a cent for each of the three');
    await set(-0.05);
    t.ok(await named(), 'more than that is named');
    await set(Number(outstandingAmount));
  });
});

test("v0.4.75's advice was followed: the invoice is settled from the entry", async (t) => {
  const file = await openedOnly('v120', 'as advised', 19);
  const who = 'part 1';
  await work(file, async (fyo) => {
    await pay(fyo, who, '172.04');
    await entry(fyo, who, '5.83');
  });
  let its: OpenAmountOnList;
  await open(file, async (fyo) => {
    its = of(await openAmountsToLookAt(fyo), who);
    t.deepEqual([its.open, its.onAccount?.amount], ['5.83', '5.83']);
  });
  await work(file, async (fyo) => {
    const settle = (key: string) =>
      invokeAgentTool(fyo, 'create_draft_settlement', {
        party: who,
        date: '2026-11-06',
        invoices: [
          { schemaName: its.schemaName, name: its.name, amount: '5.83' },
        ],
        idempotencyKey: `as-advised-${key}`,
        agentId: 'sample-agent',
        reason: 'the rest, entered as advised',
      });
    // 5.83275 is open: the nearest whole cent pays it in full (issue 420).
    t.notOk(fyo.singles.AccountingSettings!.enablePartialPayment);
    const { result } = await settle('once');
    const { name } = result as { name: string };
    await (await fyo.doc.getDoc('JournalEntry', name)).submit();
  });
  await open(file, async (fyo) => {
    const now = of(await openAmountsToLookAt(fyo), who);
    t.equal(now?.open ?? '0.00', '0.00', 'nothing is open any more');
    t.notOk(now?.onAccount, 'nor on account');
    t.notEqual(now?.state, 'unclear', 'and it is not named as unclear');
  });
});

/** Paid in Pacioli before the open amounts were put right, as v0.4.75 did. */
const paidHere = async (
  as: string,
  use: (fyo: Fyo) => Promise<unknown>,
  [version, wrong]: [string, number] = ['v120', 19]
) => {
  const file = await openedOnly(version, as, wrong);
  await work(file, async (fyo) => {
    await fyo.singles.AccountingSettings!.setAndSync(
      'enablePartialPayment',
      true
    );
    await use(fyo);
    await fyo.singles.AccountingSettings!.setAndSync(
      'enablePartialPayment',
      false
    );
  });
  return file;
};

test('paid here as shown, the rest on account: only the entry is asked about', async (t) => {
  const who = 'no discount';
  const file = await paidHere('here with entry', async (fyo) => {
    await pay(fyo, who, '172.04');
    await entry(fyo, who, '23.33');
  });
  let its: OpenAmountOnList;
  await open(file, async (fyo) => {
    its = of(await openAmountsToLookAt(fyo), who);
    t.deepEqual(
      [its.state, its.shown, its.open, its.postedHere],
      ['paidTooLittle', '172.04', '23.33', true],
      'what Frappe Books showed, not the 0 after our payment'
    );
    const { payment } = its.asks!;
    t.ok(
      its.words.startsWith(
        `Frappe Books showed 172.04 INR open on invoice ${its.name}, which was too little. After ${payment}, posted in Pacioli, it counted as paid, but 23.33 INR is still open`
      ),
      its.words
    );
    t.ok(/on account .*Is it for this invoice\?/.test(its.words), 'the entry');
    t.notOk(/Did /.test(its.words), 'no question about the payment');
    await answer(fyo, its, 'cameIn');
    const said = of(await openAmountsToLookAt(fyo), who);
    t.ok(/most likely .*Don't enter it a second time/.test(said.toDo ?? ''));
  });
  const overdue = async (fyo: Fyo) =>
    JSON.stringify(
      (
        await invokeAgentTool(fyo, 'list_overdue', {
          side: 'receivable',
          asOf: '2027-01-31',
        })
      ).result
    ).includes(its.name);
  await work(file, async (fyo) => {
    t.notOk(fyo.singles.AccountingSettings!.enablePartialPayment);
    t.ok(await overdue(fyo), 'overdue while it is open');
    const { result } = await invokeAgentTool(fyo, 'create_draft_settlement', {
      party: who,
      date: '2026-11-06',
      invoices: [{ schemaName: its.schemaName, name: its.name }],
      idempotencyKey: 'rest-on-account',
      agentId: 'sample-agent',
      reason: 'the rest, entered as advised',
    });
    const { name } = result as { name: string };
    // Finding CO: until it is posted the draft is named, and nothing is asked.
    const settling = [{ schemaName: 'JournalEntry', name, amount: '23.33' }];
    const answered = of(await openAmountsToLookAt(fyo), who);
    t.deepEqual(answered.settling, settling, 'the draft that settles it');
    t.ok(answered.toDo!.startsWith('Nothing more to enter'), answered.toDo!);
    t.notOk(/missing in the books/.test(answered.words), answered.words);
    await answer(fyo, its, 'open');
    const asked = of(await openAmountsToLookAt(fyo), who);
    t.ok(asked.words.includes(`${name} waits with 23.33 INR`), asked.words);
    t.notOk(/Did |Is it for|Was it/.test(asked.words), 'no question');
    t.deepEqual([asked.onAccount, asked.withoutParty], [null, []]);
    await answer(fyo, its, 'cameIn');
    await (await fyo.doc.getDoc('JournalEntry', name)).submit();
    const paid = await invoiceOf(fyo, who);
    t.ok(
      (paid.outstandingAmount as Money).isZero(),
      '23.33 settles 23.331 in full'
    );
    t.notOk(await overdue(fyo), 'no 0.001 stays overdue');
  });
  await open(file, async (fyo) => {
    const now = of(await openAmountsToLookAt(fyo, { answered: true }), who);
    t.deepEqual(
      [now.state, now.shown, now.open],
      ['putRight', '172.04', '0.00'],
      'settled: nothing is asked any more'
    );
  });
});

test('a draft answers nothing where it does the opposite of the answer', async (t) => {
  const who = 'no discount';
  const token = 'test-approver-token-open-amounts-416';
  process.env.PACIOLI_APPROVER_TOKEN = token;
  const file = await paidHere('draft and answer', (fyo) =>
    pay(fyo, who, '172.04')
  );
  // Opened once, which puts the open amount right.
  await open(file, () => Promise.resolve());
  await work(file, async (fyo) => {
    const look = async () =>
      of(await openAmountsToLookAt(fyo, { answered: true }), who);
    const its = await look();
    const invoice = await invoiceOf(fyo, who);
    const open = invoice.outstandingAmount as Money;
    /** An entry that takes all of it off, against these accounts. */
    const against = async (...sides: [string, Money, object?][]) => {
      const none = fyo.pesa(0);
      const doc = fyo.doc.getNewDoc('JournalEntry', {
        entryType: 'Journal Entry',
        date: new Date('2026-11-05T12:00:00'),
        accounts: [
          ...sides.map(([account, debit, more]) => ({
            ...{ account, debit, credit: none },
            ...more,
          })),
          {
            ...{ account: invoice.account as string, party: who },
            ...{ debit: none, credit: open },
            ...{ referenceType: 'SalesInvoice', referenceName: its.name },
          },
        ],
      });
      return doc.sync();
    };
    const seen = async (word?: string) => {
      // One that is answered takes only its taking back.
      if ((await look()).answer) await answer(fyo, its, 'open');
      if (word) await answer(fyo, its, word);
      const now = await look();
      return [
        now.settling?.map(({ name }) => name) ?? [],
        now.otherDrafts?.map(({ name, why }) => [name, why]) ?? [],
        /Nothing more to enter/.test(now.toDo ?? ''),
        /Did only /.test(now.words),
      ];
    };
    const ways: [string, () => Promise<Doc>, boolean][] = [
      ['payment', () => draft(fyo, who, String(open)), true],
      ['cash', () => against(['Cash', open]), true],
      [
        'on account',
        () => against([invoice.account as string, open, { party: who }]),
        true,
      ],
      ['write-off', () => against(['Write Off', open]), false],
    ];
    for (const [what, make, brings] of ways) {
      const doc = await make();
      const name = doc.name!;
      const fits = [[name], [], true, false];
      const not = [[], [[name, 'answer']], false, true];
      t.deepEqual(
        await seen('cameIn'),
        brings ? fits : not,
        `${what}: came in`
      );
      t.deepEqual(await seen('letGo'), brings ? not : fits, `${what}: let go`);
      t.deepEqual(
        await seen(),
        brings
          ? [[name], [], false, false]
          : [[], [[name, 'writeOff']], false, true],
        `${what}: nothing said yet`
      );
      await doc.delete();
    }
    const half = open.div(2);
    const both = await against(['Cash', half], ['Write Off', open.sub(half)]);
    t.deepEqual(await seen(), [[], [], false, true], 'some of both: asked');
    await both.delete();
    const [one, two] = [
      await draft(fyo, who, String(open)),
      await draft(fyo, who, String(open)),
    ];
    const names = [one.name!, two.name!];
    const [[first], [[second, why]]] = (await seen()) as [string[], string[][]];
    t.deepEqual([[first, second].sort(), why], [names.sort(), 'second']);

    const { result } = await invokeAgentTool(fyo, 'request_approval', {
      ...{ schemaName: 'Payment', name: first, idempotencyKey: 'ask-first' },
      ...{ agentId: 'sample-agent', reason: 'the rest' },
    });
    const { approval } = result as { approval: { id: string } };
    await decideApproval(
      fyo,
      approval.id,
      {
        ...{ decision: 'reject', approverId: 'sample-owner' },
        ...{ approverKind: 'human', reason: 'not this' },
      },
      token
    );
    t.deepEqual(
      (await seen()).slice(0, 2),
      [[second], [[first, 'rejected']]],
      'a rejected one settles nothing'
    );
    for (const doc of [one, two]) if (doc.name === second) await doc.delete();
    t.deepEqual(await seen(), [[], [[first, 'rejected']], false, true]);
  });
});

test('a rejected settlement gives the entry on account back', async (t) => {
  const who = 'no discount';
  const token = 'test-approver-token-open-amounts-416';
  process.env.PACIOLI_APPROVER_TOKEN = token;
  const file = await paidHere('settlement rejected', async (fyo) => {
    await pay(fyo, who, '172.04');
    await entry(fyo, who, '23.33');
  });
  await open(file, () => Promise.resolve());
  await work(file, async (fyo) => {
    const look = async () => of(await openAmountsToLookAt(fyo), who);
    const its = await look();
    const by = { agentId: 'sample-agent', reason: 'the rest' };
    const { result } = await invokeAgentTool(fyo, 'create_draft_settlement', {
      ...{
        party: who,
        date: '2026-11-06',
        idempotencyKey: 'settle-rest',
        ...by,
      },
      invoices: [{ schemaName: its.schemaName, name: its.name }],
    });
    const { name } = result as { name: string };
    t.equal((await look()).onAccount, null, 'while it waits');
    const asked = await invokeAgentTool(fyo, 'request_approval', {
      ...{
        schemaName: 'JournalEntry',
        name,
        idempotencyKey: 'ask-settle',
        ...by,
      },
    });
    await decideApproval(
      fyo,
      (asked.result as { approval: { id: string } }).approval.id,
      {
        ...{ decision: 'reject', approverId: 'sample-owner' },
        ...{ approverKind: 'human', reason: 'not this' },
      },
      token
    );
    const now = await look();
    t.deepEqual(now.onAccount, its.onAccount, 'the entry is asked about again');
    t.deepEqual(now.otherDrafts?.[0].why, 'rejected');
    t.notOk(now.settling || /Did only /.test(now.words), now.words);
  });
});

test('paid here as shown, and nothing on account: did more come in?', async (t) => {
  const who = 'no discount';
  const file = await paidHere('here without entry', (fyo) =>
    pay(fyo, who, '172.04')
  );
  await open(file, async (fyo) => {
    const its = of(await openAmountsToLookAt(fyo), who);
    t.ok(
      /Did only 172\.04 INR come in with \S+, or 195\.37 INR\? Pacioli took no more than was shown then\./.test(
        its.words
      ),
      its.words
    );
    t.notOk(/proposed|counted as paid in Frappe/.test(its.words));
  });
  await work(file, async (fyo) => {
    const { asks } = of(await openAmountsToLookAt(fyo), who);
    await (await fyo.doc.getDoc('Payment', asks!.payment)).cancel();
  });
  await open(file, async (fyo) => {
    const its = of(await openAmountsToLookAt(fyo), who);
    t.deepEqual(
      [its.state, its.shown, its.asks, its.postedHere],
      ['putRight', '172.04', null, false],
      'cancelled since: Frappe Books still showed 172.04'
    );
  });
});

test('paid here in parts, one dated before: the last one posted is meant', async (t) => {
  const who = 'part 1';
  let last = '';
  const file = await paidHere('here in parts', async (fyo) => {
    await pay(fyo, 'part 2', '100');
    await (await pay(fyo, 'part 3', '100')).cancel();
    await pay(fyo, who, '100');
    const payment = await draft(fyo, who, '72.04');
    await payment.setAndSync('date', new Date('2026-01-02T12:00:00'));
    await payment.submit();
    last = payment.name!;
  });
  await open(file, async (fyo) => {
    const list = await openAmountsToLookAt(fyo);
    const its = of(list, who);
    t.deepEqual(
      [its.shown, its.asks],
      ['172.04', { payment: last, recorded: '72.04', other: '77.87' }],
      'the one that brought it to 0'
    );
    const part = of(list, 'part 2');
    t.deepEqual(
      [part.state, part.shown, part.open],
      ['putRight', '172.04', '77.87'],
      'a part only: what Frappe Books showed before it'
    );
    t.equal(of(list, 'part 3').shown, '172.04', 'one cancelled at once: none');
  });
});

test('paid here as shown, which was too much', async (t) => {
  const who = 'part 1';
  const file = await paidHere(
    'here too much',
    (fyo) => pay(fyo, who, '195.3710'),
    ['v370', 15]
  );
  await open(file, async (fyo) => {
    const its = of(await openAmountsToLookAt(fyo), who);
    t.deepEqual(
      [its.state, its.shown, its.over, its.postedHere],
      ['paidTooMuch', '195.37', '17.50', true]
    );
    t.ok(
      /which was too much\. After \S+, posted in Pacioli, it is recorded as paid 17\.50 INR too much\. Did 195\.37 INR come in/.test(
        its.words
      ),
      its.words
    );
  });
});

test('a note that is asked about on its own page is not here too', async (t) => {
  const file = unpack('v031-opened', 'with a note', NOTES);
  await open(file, async (fyo) => {
    const note = (await notesToLookAt(fyo)).find((n) => n.state !== 'mended')!;
    const { schemaName, invoice: name } = note;
    await fyo.db.update(schemaName, {
      name,
      outstandingAmount: fyo.pesa('7.77'),
    });
    const isIt = (one: { name: string }) => one.name === name;
    t.ok((await readOpenAmounts(fyo)).some(isIt), 'its open amount is wrong');
    t.notOk(
      (await openAmountsToLookAt(fyo)).some(isIt),
      'and not on this list'
    );
  });
});

test('money that may be there already is named, and never guessed', async (t) => {
  const file = await openedOnly('v120', 'there already', 19);
  await work(file, async (fyo) => {
    for (const party of ['part 1', 'part 2', 'part 3'])
      await pay(fyo, party, '172.04');
    await entry(fyo, 'part 1', '5.83');
    await entry(fyo, 'part 2', '5.83', { named: false });
    await entry(fyo, 'part 3', '5.83');
    await entry(fyo, 'part 3', '5.83');
    await entry(fyo, 'part 4', '172.04', { linked: true });
    await draft(fyo, 'part 5', '172.04');
    await entry(fyo, 'part 6', '40');
    // Before its invoice, so it can't be for it.
    await entry(fyo, 'no discount', '195.3710', {
      named: false,
      date: '2026-10-01',
    });
  });
  await open(file, async (fyo) => {
    const list = await openAmountsToLookAt(fyo);
    const one = of(list, 'part 1');
    t.deepEqual([one.state, one.open], ['paidTooLittle', '5.83']);
    t.equal(one.onAccount?.amount, '5.83');
    t.ok(one.onAccount?.entry, 'the entry of that amount');
    t.ok(one.words.includes('stands on account for part 1 since 2026-11-05'));
    t.deepEqual(one.withoutParty.length, 1, 'the other names nobody');
    const two = of(list, 'part 2');
    t.equal(two.onAccount, null, 'nothing on account');
    t.ok(
      two.words.includes(
        'An entry of 5.83 INR that names no customer is on Debtors since 2026-11-05'
      )
    );
    const three = of(list, 'part 3');
    t.deepEqual(
      three.onAccount,
      { amount: '11.66', entry: null },
      'one of two is not guessed'
    );
    const four = of(list, 'part 4');
    t.deepEqual([four.state, four.owed], ['unclear', '5.83']);
    t.ok(four.words.includes('only to clear the invoice?'));
    const listed = async (input = {}) =>
      (await invokeAgentTool(fyo, 'list_outstanding_invoices', input))
        .result as Any;
    const before = await listed();
    const wrong = [
      { name: four.name, party: 'part 4', shown: four.open, owed: '5.83' },
    ];
    t.deepEqual(before.shownWrong?.invoices, wrong, 'its list says so');
    t.notEqual(four.open, '5.83', 'as that amount is wrong');
    t.ok(
      before.openAmountsInDoubt.invoices.some(
        (its: Any) => its.name === one.name
      ),
      'and what to ask first'
    );
    await answer(fyo, four, 'seen');
    const after = await listed({ party: 'part 4' });
    t.deepEqual(after.shownWrong?.invoices, wrong, 'also once it was seen');
    t.notOk(after.openAmountsInDoubt, 'though nothing is asked any more');
    t.notOk(
      (await listed({ party: 'part 5' })).shownWrong,
      'of the others not'
    );
    const bills = await invokeAgentTool(
      fyo,
      'list_outstanding_purchase_invoices',
      {}
    );
    t.notOk((bills.result as Any).shownWrong, 'and nothing of bills');
    const five = of(list, 'part 5');
    t.deepEqual(
      five.waiting.map(({ amount }) => amount),
      ['172.04'],
      'a payment that waits at the old amount'
    );
    t.deepEqual(of(list, 'no discount').withoutParty, [], 'an older entry');
    const six = of(list, 'part 6');
    t.deepEqual(six.onAccount, { amount: '40.00', entry: null });

    // A payment that waits for the rest, beside the entry that may be it.
    const rest = String((await invoiceOf(fyo, 'part 1')).outstandingAmount);
    await draft(fyo, 'part 1', rest);
    await draft(fyo, 'part 2', '1');
    const now = await openAmountsToLookAt(fyo);
    const both = of(now, 'part 1');
    t.deepEqual(
      both.settling?.map(({ schemaName, amount }) => [schemaName, amount]),
      [['Payment', '5.83']]
    );
    t.deepEqual(both.onAccount, one.onAccount, 'the entry is still named');
    t.ok(/Is it for this invoice\?.* waits with 5\.83/.test(both.words));
    t.notOk(/Did /.test(both.words), both.words);
    t.notOk(of(now, 'part 2').settling, 'another amount settles nothing');
  });
});
