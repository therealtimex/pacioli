/**
 * Issue 432: a payment that Frappe Books recorded on a foreign invoice, in the
 * company's currency only. Paid in full, the invoice isn't paid again, by a
 * draft or by an entry approved before; paid in part, a payment above the
 * estimate is said, not refused; no credit note; year-end rates leave it out
 * and name it. An invoice without one is as before.
 *
 * Books in VND, invoices of USD 256.64 at 25,000 = 6,416,000. Made up.
 */
import { Fyo } from 'fyo';
import { DocValueMap } from 'fyo/core/types';
import { foreignInvoicePosition } from 'models/baseModels/Invoice/foreignInvoice';
import { runLedgerMigration } from 'models/posting/ledgerGuard';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { invoiceSettlements } from '../invoiceSettlements';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';

const TOKEN = 'test-approver-token-paid-before-432-01';
const [SALE, BILL, ENTRY] = ['SalesInvoice', 'PurchaseInvoice', 'JournalEntry'];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: object) =>
  (await invokeAgentTool(fyo, tool, input as Any)).result as Any;
const write = (tool: string, input: object) =>
  read(tool, {
    idempotencyKey: `fp-${tool}-${++seq}`,
    agentId: 'fp-agent',
    reason: 'issue 432',
    ...input,
  });
const refused = async (tool: string, input: object) => {
  try {
    await write(tool, input);
  } catch (err) {
    return err as AgentToolError;
  }
  throw new Error(`${tool} was not refused`);
};
const ask = async (schemaName: string, name: string) => {
  const { approval } = await write('request_approval', { schemaName, name });
  return approval as Any;
};
const approve = async (schemaName: string, name: string) => {
  const { id } = await ask(schemaName, name);
  const decision = {
    decision: 'approve' as const,
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'checked',
  };
  await decideApproval(fyo, id, decision, TOKEN);
};
const REJECT = {
  decision: 'reject' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'not so much',
};
const submit = (schemaName: string, name: string) =>
  write('submit_document', { schemaName, name });
const post = async (schemaName: string, name: string) => {
  await approve(schemaName, name);
  await submit(schemaName, name);
  return name;
};

const code = new Map<string, string>();
const acc = (c: string) => code.get(c)!;

async function invoice(schemaName: string) {
  const sales = schemaName === SALE;
  const { name } = await write(
    sales ? 'create_draft_sales_invoice' : 'create_draft_purchase_invoice',
    {
      party: sales ? 'Harbor Imports' : 'Pacific Parts',
      date: '2026-11-10',
      [sales ? 'receivableAccount' : 'payableAccount']: acc(
        sales ? '131' : '331'
      ),
      exchangeRate: '25000',
      items: [{ item: 'Service', quantity: 1, rate: '256.64', tax: null }],
    }
  );
  return post(schemaName, name as string);
}

/** As Frappe Books left it: a posted payment in the books' currency only. */
async function oldPayment(
  pays: { schemaName: string; name: string; amount: number }[],
  { date = '2026-11-15', cancelled = false } = {}
) {
  const name = `PAY-OLD-${++seq}`;
  const sales = pays[0].schemaName === SALE;
  const at = new Date(`${date}T00:00:00.000Z`);
  await fyo.db.insert('Payment', {
    name,
    party: sales ? 'Harbor Imports' : 'Pacific Parts',
    date: at,
    paymentType: sales ? 'Receive' : 'Pay',
    account: acc(sales ? '131' : '1111'),
    paymentAccount: acc(sales ? '1111' : '331'),
    paymentMethod: 'Cash',
    numberSeries: 'PAY-',
    amount: fyo.pesa(pays.reduce((sum, x) => sum + x.amount, 0)),
    amountPaid: fyo.pesa(pays.reduce((sum, x) => sum + x.amount, 0)),
    writeoff: fyo.pesa(0),
    submitted: true,
    cancelled,
    created: at,
    modified: at,
    createdBy: 'old',
    modifiedBy: 'old',
    for: pays.map((x, idx) => ({
      name: `${name}-${idx}`,
      parent: name,
      parentSchemaName: 'Payment',
      parentFieldname: 'for',
      idx,
      referenceType: x.schemaName,
      referenceName: x.name,
      amount: fyo.pesa(x.amount),
    })),
  } as unknown as DocValueMap);
  const total = fyo.pesa(pays.reduce((sum, x) => sum + x.amount, 0));
  const [cash, party] = [acc('1111'), acc(sales ? '131' : '331')];
  if (!cancelled)
    await runLedgerMigration(
      fyo,
      {
        name: 'test-old-payment',
        reason: 'as Frappe Books posted it',
        by: 'test',
      },
      async (writer) => {
        const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
          fields: ['name'],
        })) as { name: string }[];
        let last = Math.max(...rows.map((row) => Number(row.name)));
        for (const [account, debit] of [
          [cash, sales],
          [party, !sales],
        ] as const)
          await writer.insert({
            name: String(++last),
            date: at,
            account,
            party: sales ? 'Harbor Imports' : 'Pacific Parts',
            debit: debit ? total : fyo.pesa(0),
            credit: debit ? fyo.pesa(0) : total,
            referenceType: 'Payment',
            referenceName: name,
            reverted: false,
            created: at,
            modified: at,
            createdBy: 'old',
            modifiedBy: 'old',
          } as unknown as DocValueMap);
      }
    );
  if (!cancelled)
    for (const x of pays) {
      const open = (await fyo.getValue(
        x.schemaName,
        x.name,
        'outstandingAmount'
      )) as Any;
      await fyo.db.update(x.schemaName, {
        name: x.name,
        outstandingAmount: open.sub(x.amount),
      });
      fyo.doc.removeFromCache(x.schemaName, x.name);
    }
  return name;
}
const paid = async (schemaName: string, amount: number, more = {}) => {
  const name = await invoice(schemaName);
  return { name, by: await oldPayment([{ schemaName, name, amount }], more) };
};
const paying = (schemaName: string, name: string, amount: string) => ({
  invoiceType: schemaName,
  invoice: name,
  amount,
  exchangeRate: '25100',
  date: '2026-12-10',
  cashAccount: acc('1111'),
  paymentMethod: 'Cash',
});
const draft = (schemaName: string, name: string, amount: string) =>
  write('create_draft_payment', paying(schemaName, name, amount));
const partial = (on: boolean) =>
  write('update_accounting_settings', { enablePartialPayment: on });
const rates = (rate: string, date = '2026-12-31') =>
  write('create_draft_revaluation', {
    date,
    invoices: true,
    rates: [{ currency: 'USD', rate }],
  });
const monthEnd = async () =>
  ((
    await read('get_period_close_check', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    })
  ).yearEnd.foreignInvoicesNotRevalued as Any[]) ?? [];
const http = async (handler: Any, query: object) =>
  (
    await handler(
      {
        method: 'GET',
        query: {},
        body: null,
        headers: { authorization: `Bearer ${TOKEN}` },
        ...query,
      },
      { getFyo: () => fyo }
    )
  ).payload;
const draftPage = async (name: string) =>
  (
    await http(handleViewRequest, {
      route: 'document',
      params: { schemaName: ENTRY, name },
    })
  ).document;

test('setup: a company in Vietnam that trades in USD', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Paid Before Co (synthetic)',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  await write('update_accounting_settings', {
    exchangeGainAccount: acc('515'),
    exchangeLossAccount: acc('635'),
    exchangeRevaluationAccount: '4131',
    enablePartialPayment: true,
  });
  for (const [name, role] of [
    ['Harbor Imports', 'Customer'],
    ['Pacific Parts', 'Supplier'],
  ])
    await write('create_party', { name, role, currency: 'USD' });
  await write('create_item', {
    name: 'Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: acc('5113'),
    expenseAccount: acc('632'),
    tax: null,
  });
  t.ok(acc('131') && acc('331'));
});

for (const schemaName of [SALE, BILL]) {
  test(`${schemaName} paid in full: not paid again`, async (t) => {
    const { name, by } = await paid(schemaName, 6416000);
    const error = await refused(
      'create_draft_payment',
      paying(schemaName, name, '256.64')
    );
    t.ok(error.message.includes(`${name} is paid`), error.message);
    t.ok(error.message.includes(by), 'it names the payment');
    t.equal(error.code, 'VALIDATION_ERROR', 'before anything is drafted');

    // Drafted and approved by an older version, which didn't know.
    const again = await invoice(schemaName);
    const [approved, waiting] = [
      (await draft(schemaName, again, '100')).journalEntry.name,
      (await draft(schemaName, again, '100')).journalEntry.name,
    ];
    await approve(ENTRY, approved);
    const old = await oldPayment([
      { schemaName, name: again, amount: 6416000 },
    ]);
    const posting = await refused('submit_document', {
      schemaName: ENTRY,
      name: approved,
    });
    t.ok(posting.message.includes(old), posting.message);
    t.notOk(await fyo.getValue(ENTRY, approved, 'submitted'), 'not posted');
    const asking = await refused('request_approval', {
      schemaName: ENTRY,
      name: waiting,
    });
    t.equal(asking.details?.reason, 'SETTLED_SINCE', asking.message);
    t.ok(asking.message.includes(old), 'the request says why');
    for (const one of [approved, waiting])
      await write('discard_draft', { schemaName: ENTRY, name: one });
  });

  test(`${schemaName} paid in part: more is said, not refused`, async (t) => {
    // 1,300,000 is USD 52.00 at 25,000: about USD 204.64 is left.
    const { name, by } = await paid(schemaName, 1300000);
    await partial(false);
    const less = await refused(
      'create_draft_payment',
      paying(schemaName, name, '204.63')
    );
    t.ok(less.message.includes('USD 204.64'), less.message);
    const rest = await draft(schemaName, name, '204.64');
    t.notOk('foreignPaidBefore' in rest, 'the rest: nothing to say');
    await partial(true);

    const more = await draft(schemaName, name, '204.65');
    const { note, ...facts } = more.foreignPaidBefore.tooMuch[0];
    t.deepEqual(facts, {
      schemaName,
      name,
      currency: 'USD',
      payments: [by],
      left: '204.64',
      more: '0.01',
    });
    t.ok(note.includes(by) && note.includes('204.64 USD'), note);
    const entry = more.journalEntry.name;
    const said = { tooMuch: [{ ...facts, note }], leftOut: [] };
    t.deepEqual((await draftPage(entry)).foreignPaidBefore, said, 'the draft');
    const approval = await ask(ENTRY, entry);
    t.deepEqual(approval.foreignPaidBefore ?? null, said, 'its approval');
    await decideApproval(fyo, approval.id, REJECT, TOKEN);
    const rejected = await read('get_approval', { id: approval.id });
    t.notOk('foreignPaidBefore' in rejected, 'not once it is rejected');

    // In a batch, the second is judged after the first.
    const parts = [
      (await draft(schemaName, name, '104.64')).journalEntry.name,
      (await draft(schemaName, name, '104.64')).journalEntry.name,
    ];
    const { batch } = await write('request_batch_approval', {
      documents: parts.map((one) => ({ schemaName: ENTRY, name: one })),
    });
    t.deepEqual(
      batch.foreignPaidBefores?.map((x: Any) => [
        x.name,
        x.foreignPaidBefore.tooMuch[0].left,
        x.foreignPaidBefore.tooMuch[0].more,
      ]),
      [[parts[1], '100.00', '4.64']],
      'a batch: the second one only'
    );
    await decideBatch(fyo, batch.id, REJECT, TOKEN);
    const decided = await read('get_batch_approval', { id: batch.id });
    t.notOk('foreignPaidBefores' in decided, 'not once it is decided');

    await post(ENTRY, rest.journalEntry.name);
    const paidNow = await refused(
      'create_draft_payment',
      paying(schemaName, name, '52')
    );
    t.ok(paidNow.message.includes(`${name} is paid`), paidNow.message);
  });

  test(`${schemaName}: only a live payment on this invoice counts`, async (t) => {
    const cancelled = await paid(schemaName, 6416000, { cancelled: true });
    t.notOk(
      'foreignPaidBefore' in
        (await draft(schemaName, cancelled.name, '256.64')),
      'a cancelled one'
    );
    const [one, two] = [await invoice(schemaName), await invoice(schemaName)];
    await oldPayment([
      { schemaName, name: one, amount: 6416000 },
      { schemaName, name: two, amount: 1300000 },
    ]);
    const error = await refused(
      'create_draft_payment',
      paying(schemaName, one, '10')
    );
    t.ok(error.message.includes(`${one} is paid`), 'one payment for two: all');
    const more = await draft(schemaName, two, '205');
    t.equal(more.foreignPaidBefore.tooMuch[0].more, '0.36', 'and a part');
  });

  test(`${schemaName}: no credit note once paid`, async (t) => {
    const note = (name: string) => ({
      invoiceType: schemaName,
      invoice: name,
      date: '2026-12-10',
      returnReason: 'sent back',
    });
    for (const [amount, way] of [
      [1300000, 'Settle the rest'],
      [6416000, 'Ask the accountant'],
    ] as const) {
      const { name, by } = await paid(schemaName, amount);
      const { message, details } = await refused(
        'create_draft_credit_note',
        note(name)
      );
      t.equal(details?.coreCode, 'FOREIGN_RETURN_AFTER_SETTLEMENT');
      t.ok(message.includes(by) && message.includes(way), message);
    }
    t.ok(
      await write('create_draft_credit_note', note(await invoice(schemaName))),
      'one without a payment can have it'
    );
  });
}

for (const schemaName of [SALE, BILL]) {
  const what = `${schemaName}, counted`;
  const sales = schemaName === SALE;
  /** What is left: [in dollars, in the books, open in the books]. */
  const left = async (name: string, asOf?: string) => {
    const at = await foreignInvoicePosition(
      fyo,
      schemaName,
      name,
      undefined,
      [],
      asOf
    );
    const open = await fyo.getValue(schemaName, name, 'outstandingAmount');
    return [at!.foreign, at!.base, open as Any].map((m) => m.float);
  };
  const pays = async (name: string, amount: string, rate: string) => {
    const { journalEntry } = await write('create_draft_payment', {
      ...paying(schemaName, name, amount),
      exchangeRate: rate,
    });
    await post(ENTRY, journalEntry.name);
    // The exchange line: [account, gain or loss], a gain positive.
    const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['account', 'debit', 'credit', 'isExchangeDifference'],
      filters: { parent: journalEntry.name },
    })) as Any[];
    return rows
      .filter((r) => r.isExchangeDifference)
      .map((r) => [r.account, Number(r.credit) - Number(r.debit)]);
  };

  test(`${what}: the last payment leaves exactly nothing`, async (t) => {
    // USD 49.38, 49.38, 44.44 twice (one rounding) and 104.00 are paid.
    for (const [amounts, rest] of [
      [[1234567], '207.26'],
      [[1234450], '207.26'],
      [[1111111, 1111111], '167.75'],
      [[1300000, 1300000], '152.64'],
    ] as const) {
      const name = await invoice(schemaName);
      for (const amount of amounts)
        await oldPayment([{ schemaName, name, amount }]);
      const paidBefore = amounts.reduce((a, b) => a + b, 0);
      t.deepEqual(
        await left(name),
        [Number(rest), 6416000 - paidBefore, 6416000 - paidBefore],
        `${amounts.join(' and ')}: what is left`
      );
      const off = Math.round(Number(rest) * 25000) - (6416000 - paidBefore);
      const line = await pays(name, rest, '25000');
      t.deepEqual(await left(name), [0, 0, 0], 'and nothing after');
      t.deepEqual(
        line,
        off
          ? [[acc(off > 0 === sales ? '515' : '635'), sales ? off : -off]]
          : [],
        'the same rate: at most a rounding'
      );
      t.ok(Math.abs(off) <= 250, `${off} VND, less than a cent of a dollar`);
      t.ok(line.length < 2, 'in one line');
    }
  });

  test(`${what}: the estimate gives way to what is paid`, async (t) => {
    // 5,116,000 is left in the books, and about USD 204.64.
    for (const [amount, usd] of [
      ['204.64', 0],
      ['210', 0],
      ['200', 4.64],
    ] as const) {
      const { name } = await paid(schemaName, 1300000);
      const [[account, gain]] = await pays(name, amount, '25100');
      const taken = usd ? 5000000 : 5116000;
      t.deepEqual(
        await left(name),
        [usd, 5116000 - taken, 5116000 - taken],
        `USD ${amount}: what is left`
      );
      const more = Number(amount) * 25100 - taken;
      t.equal(gain, sales ? more : -more, 'against what is in the books');
      t.equal(account, acc(sales ? '515' : '635'), 'a gain or a loss');
      if (usd) {
        await pays(name, '4.64', '25100');
        t.deepEqual(await left(name), [0, 0, 0], 'then the rest of it');
      }
    }
  });

  test(`${what}: by its day, and what is listed adds up`, async (t) => {
    const name = await invoice(schemaName);
    const other = await invoice(schemaName);
    const both = await oldPayment([
      { schemaName, name, amount: 1234567 },
      { schemaName, name: other, amount: 1111111 },
    ]);
    const later = await oldPayment([{ schemaName, name, amount: 1111111 }], {
      date: '2026-12-05',
    });
    t.deepEqual(
      (await left(name, '2026-11-14')).slice(0, 2),
      [256.64, 6416000],
      'the day before it'
    );
    t.deepEqual(
      (await left(name, '2026-11-15')).slice(0, 2),
      [207.26, 5181433],
      'on its day'
    );
    const { settlements, owedTies } = await invoiceSettlements(
      fyo,
      schemaName,
      name
    );
    t.deepEqual(
      settlements.map((x) => [x.name, x.foreignAmount]),
      [
        [both, '49.38'],
        [later, '44.45'],
      ],
      'each payment: together 93.83'
    );
    t.equal(owedTies, true, 'the list gives what is left');
    t.deepEqual((await left(name)).slice(0, 1), [162.81]);
  });
}

test('the books of debts in a foreign currency count them too', async (t) => {
  const { books } = await read('list_accounting_books', {});
  const ids = (books as Any[])
    .map((b) => b.id as string)
    .filter((id) => /^VN-S(13-DNN|32-DN|33-DN)$/.test(id));
  let seen = 0;
  for (const book of ids) {
    let out: Any;
    try {
      out = await read('get_accounting_book', {
        book,
        fromDate: '2026-01-01',
        toDate: '2026-12-31',
      });
    } catch (err) {
      t.comment(`${book}: ${(err as Error).message}`);
      continue;
    }
    const rows = (out.sections as Any[]).flatMap((s) => s.rows as Any[]);
    const old = rows.filter((r) =>
      String(r.reference?.referenceName).startsWith('PAY-OLD')
    );
    seen += old.length;
    t.ok(
      old.every((r) => r.foreignFrom === 'oldPayment' && !r.foreignMissing),
      `${book}: ${old.length} payments, each with its dollars`
    );
    for (const check of out.checks as Any[])
      if (!check.ties)
        t.comment(
          `${book} ${check.id}: ${JSON.stringify(check).slice(0, 900)}`
        );
    const diffs = (out.checks as Any[]).filter((c) =>
      /open invoices/.test(JSON.stringify(c.differences ?? []))
    );
    t.deepEqual(diffs, [], 'the balance is what the open invoices owe');
  }
  t.ok(seen > 0, 'such payments are in the books');

  // The same payment counts the same however far the book reaches: where an
  // entry of 10 December paid more, that day says so (B1).
  const until = async (toDate: string) => {
    const old = new Map<string, unknown>();
    const balance = new Map<string, string>();
    const { sections, checks } = await read('get_accounting_book', {
      book: ids[0],
      fromDate: '2026-01-01',
      toDate,
    });
    let gave = 0;
    for (const s of sections as Any[])
      for (const r of (s.rows as Any[]).filter((x) => x.kind === 'entry')) {
        const name = String(r.reference.referenceName);
        const { postingDate, foreignDebit, foreignCredit } = r.cells;
        if (name.startsWith('PAY-OLD'))
          old.set(`${name} ${String(s.key)}`, [foreignDebit, foreignCredit]);
        else if (r.foreignFrom === 'oldPayment') gave++;
        if (postingDate === '2026-11-15')
          balance.set(s.key, JSON.stringify(r.cells));
      }
    const open = (checks as Any[]).flatMap((c) => c.differences ?? []);
    t.notOk(/open invoices/.test(JSON.stringify(open)), `${toDate}: it ties`);
    return { old, balance, gave };
  };
  const [before, year] = [await until('2026-11-20'), await until('2026-12-31')];
  t.ok(before.old.size > 5 && year.gave > 0 && !before.gave, 'some gave way');
  t.deepEqual(
    [...before.old].filter(
      ([k, v]) => JSON.stringify(year.old.get(k)) !== JSON.stringify(v)
    ),
    [],
    'each payment has the same dollars in both'
  );
  t.deepEqual(
    [...before.balance],
    [...year.balance],
    'and each day its balance'
  );
});

test('year-end rates leave them out and name them', async (t) => {
  // Counted as open by rates that were posted before.
  const counted = await invoice(SALE);
  const part = await invoice(BILL);
  // Paid after those rates, which were right on their day; and both.
  const [later, laterPart, mixed] = [
    await invoice(SALE),
    await invoice(BILL),
    await invoice(SALE),
  ];
  const [sameDay, twice, halfTwice] = [
    await invoice(SALE),
    await invoice(BILL),
    await invoice(BILL),
  ];
  // Rates that were cancelled again don't count.
  const undone = (await rates('25300', '2026-11-20')).journalEntry.name;
  await post(ENTRY, undone);
  const { approval } = await write('request_approval', {
    schemaName: ENTRY,
    name: undone,
    action: 'cancel',
  });
  const yes = { ...REJECT, decision: 'approve' as const, reason: 'undo' };
  await decideApproval(fyo, approval.id, yes, TOKEN);
  await write('cancel_document', { schemaName: ENTRY, name: undone });
  await post(ENTRY, (await rates('25400', '2026-11-30')).journalEntry.name);
  // Paid in Pacioli too, as older versions let it: all of it, and half.
  for (const [name, amount] of [
    [twice, '256.64'],
    [halfTwice, '128.32'],
  ]) {
    await post(ENTRY, (await draft(BILL, name, amount)).journalEntry.name);
    await oldPayment([{ schemaName: BILL, name, amount: 6416000 }]);
  }
  const [late, plain] = [await invoice(SALE), await invoice(SALE)];
  await oldPayment([{ schemaName: SALE, name: counted, amount: 6416000 }]);
  await oldPayment([{ schemaName: BILL, name: part, amount: 1300000 }]);
  const after = { date: '2026-12-05' };
  const paidLater = [
    await oldPayment(
      [{ schemaName: SALE, name: later, amount: 6416000 }],
      after
    ),
    await oldPayment(
      [{ schemaName: BILL, name: laterPart, amount: 1300000 }],
      after
    ),
  ];
  await oldPayment([{ schemaName: SALE, name: mixed, amount: 1300000 }]);
  await oldPayment([{ schemaName: SALE, name: mixed, amount: 5116000 }], after);
  await oldPayment([{ schemaName: SALE, name: late, amount: 6416000 }], {
    date: '2027-01-05',
  });
  const fresh = await paid(BILL, 1300000);
  await oldPayment([{ schemaName: SALE, name: sameDay, amount: 6416000 }], {
    date: '2026-11-30',
  });
  const never = await paid(SALE, 6416000);
  const uneven = await paid(BILL, 1300100);

  const again = await refused(
    'create_draft_payment',
    paying(SALE, counted, '256.64')
  );
  t.ok(again.message.includes(`${counted} is paid`), 'open in VND, but paid');

  const out = await rates('25500');
  const lines = (out.lines as Any[]).map((l) => l.invoice?.name);
  const told = new Map((out.leftOut as Any[]).map((x) => [x.name, x]));
  for (const name of [counted, part, late, fresh.name])
    t.notOk(lines.includes(name), `${name}: no line`);
  t.ok(lines.includes(plain) && !told.has(plain), 'one without: as before');
  const figures = (name: string) => {
    const { owed, bookValue, gain, countedBefore } = told.get(name) ?? {};
    const { dates, tooMuchGain, paid: when } = countedBefore ?? {};
    return [owed, bookValue, gain, dates, tooMuchGain, when];
  };
  const day = ['2026-11-30'];
  t.deepEqual(
    figures(counted),
    ['0.00', '102656', undefined, day, '102656', 'before'],
    'paid, and revalued before'
  );
  // USD 52.00 of 256.64 paid; 6,518,656 was in the books at 25,400.
  t.deepEqual(
    figures(part),
    ['204.64', '5218656', '336', day, '-20800', 'before'],
    'a bill paid in part, and revalued before: 5,218,656 less 5,218,320'
  );
  t.deepEqual(
    figures(fresh.name),
    ['204.64', '5116000', '-102320', undefined, undefined, undefined],
    'a bill paid in part'
  );
  t.deepEqual(
    figures(late),
    ['256.64', '6416000', '128320', undefined, undefined, undefined],
    'paid after the day: open on it, and left out too'
  );
  t.ok(told.get(fresh.name).note.includes('102320 VND of loss'), 'its note');
  const alreadyPaid = 'counted what was already paid';
  const note = (name: string) => told.get(name).note as string;
  for (const name of [counted, part])
    t.ok(note(name).includes(alreadyPaid), note(name));
  t.deepEqual(
    figures(later),
    ['0.00', '102656', undefined, day, '102656', 'after'],
    'paid after those rates'
  );
  t.deepEqual(
    figures(laterPart),
    ['204.64', '5218656', '336', day, '-20800', 'after'],
    'a part paid after those rates'
  );
  for (const [n, name] of [later, laterPart].entries()) {
    t.notOk(note(name).includes(alreadyPaid), note(name));
    t.ok(note(name).includes(`what ${paidLater[n]} paid later`), 'and which');
  }
  t.deepEqual(
    figures(mixed),
    ['0.00', '102656', undefined, day, '102656', 'mixed'],
    'two payments, before and after'
  );
  t.equal(figures(sameDay)[5], 'before', 'paid on the day of the rates');
  t.deepEqual(
    figures(uneven.name),
    ['204.64', '5115900', '-102420', undefined, undefined, undefined],
    'without earlier rates, a rounding is no loss of theirs'
  );
  // The supplier has the money twice: that is no gain or loss of the rates.
  for (const name of [twice, never.name])
    t.notOk(told.has(name) || lines.includes(name), `${name}: nothing to say`);
  // 3,259,328 is in the books for the half at 25,400; 3,208,000 at 25,000.
  t.deepEqual(
    [figures(halfTwice)[0], ...figures(halfTwice).slice(2)],
    ['0.00', undefined, day, '-51328', 'before'],
    'half of it paid twice: only what the rates left'
  );
  t.notOk(note(mixed).includes(alreadyPaid), note(mixed));

  const listed = new Map((await monthEnd()).map((x) => [x.name, x]));
  t.equal(listed.get(counted)?.leftOut?.countedBefore.tooMuchGain, '102656');
  t.equal(listed.get(fresh.name)?.owed, '204.64', 'about what is left');
  t.ok(listed.has(plain) && !listed.get(plain).leftOut, 'one without');

  const entry = out.journalEntry.name;
  t.deepEqual(
    (await ask(ENTRY, entry)).foreignPaidBefore.leftOut,
    out.leftOut,
    'the approval names them'
  );
  // Rates of accounts only have nothing to do with invoices.
  const basis = (await fyo.getValue(ENTRY, entry, 'revaluationBasis')) as Any;
  const { invoices: _, ...accountsOnly } = JSON.parse(basis);
  const keep = (revaluationBasis: string) =>
    fyo.db.update(ENTRY, { name: entry, revaluationBasis });
  await keep(JSON.stringify(accountsOnly));
  t.notOk('foreignPaidBefore' in (await draftPage(entry)), 'accounts only');
  await keep(basis);
  await approve(ENTRY, entry);
  await submit(ENTRY, entry);
  const now = new Map((await monthEnd()).map((x) => [x.name, x]));
  t.notOk(now.has(plain), 'revalued');
  t.ok(now.has(counted) && now.has(part), 'these stay, for the accountant');
  const same = await rates('25500');
  t.equal(same.journalEntry, null, 'nothing else to revalue');
  t.equal(same.leftOut.length, out.leftOut.length, 'and still named');
});

test('paid in full: less than a cent of USD is only rounding', async (t) => {
  // 25,000.5 and 25,002: 128 and 513 VND in the books. A cent is 250 VND.
  for (const [rate, amount] of [
    ['25000.5', undefined],
    ['25002', '513'],
  ]) {
    const name = await invoice(SALE);
    await post(ENTRY, (await rates(rate!)).journalEntry.name);
    await oldPayment([{ schemaName: SALE, name, amount: 6416000 }]);
    const { leftOut } = await rates('25500');
    const one = (leftOut as Any[]).find((x) => x.name === name);
    t.equal(one?.countedBefore.tooMuchGain, amount, `at ${rate!}`);
  }
});

test('close', async (t) => {
  await fyo.close();
  t.end();
});
