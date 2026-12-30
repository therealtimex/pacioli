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
import { foreignInvoicesNotRevalued } from 'models/baseModels/JournalEntry/foreignCurrency';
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

test('year-end rates count them, and say what is new', async (t) => {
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
  const lineOf = new Map<string, string>(
    (out.lines as Any[]).map((l) => [l.invoice?.name, l.difference])
  );
  const first = new Map((out.first as Any[]).map((x) => [x.name, x]));
  const figures = (name: string) => {
    const { owed, gain, right, earlier } = first.get(name) ?? {};
    t.equal(Number(lineOf.get(name)), Number(gain), `${name}: its line`);
    return [owed, gain, right, earlier?.gain, earlier?.paid].map((v) =>
      v === undefined ? '-' : Number.isNaN(Number(v)) ? v : Number(v)
    );
  };
  t.equal(Number(lineOf.get(plain)), 128320, 'one without: 256.64 x 500');
  t.notOk(first.has(plain), 'as before, so nothing is said');
  // 256.64 x 400 = 102,656 was booked at 25,400 for each on 30 November.
  t.deepEqual(figures(counted), [0, -102656, 0, 102656, 'before'], 'paid');
  t.deepEqual(figures(sameDay), [0, -102656, 0, 102656, 'before']);
  t.deepEqual(figures(later), [0, -102656, 0, 102656, 'after'], 'paid later');
  t.deepEqual(figures(mixed), [0, -102656, 0, 102656, 'mixed'], 'and both');
  // Of a bill 204.64 x 500 = 102,320 of loss is right, and 102,656 is booked.
  for (const [name, when] of [
    [part, 'before'],
    [laterPart, 'after'],
  ])
    t.deepEqual(figures(name), [204.64, 336, -102320, -102656, when]);
  t.deepEqual(
    figures(fresh.name),
    [204.64, -102320, '-', '-', '-'],
    'none yet'
  );
  t.deepEqual(figures(uneven.name), [204.64, -102420, '-', '-', '-']);
  // The supplier has the money twice: that is no gain or loss of the rates.
  for (const name of [twice, never.name])
    t.notOk(first.has(name) || lineOf.has(name), `${name}: nothing to do`);
  // Half of it was paid in Pacioli at 25,400: 128.32 x 400 is left.
  t.deepEqual(figures(halfTwice), [0, 51328, '-', -102656, 'before']);

  const note = (name: string) => String(first.get(name).note);
  t.comment(note(counted));
  t.comment(note(part));
  t.comment(note(later));
  t.comment(note(laterPart));
  t.comment(note(mixed));
  t.comment(note(fresh.name));
  t.comment(out.byHand.note);
  t.ok(note(counted).includes('counted all 256.64 USD as open'), 'paid before');
  t.ok(note(later).includes(`What ${paidLater[0]} paid`), 'paid after');
  t.ok(note(part).includes('102320 VND of loss is right'), 'what is right');
  t.deepEqual(
    (out.leftOut as Any[]).map((x) => [x.name, x.owed, x.bookValue]),
    [[late, '256.64', '6416000']],
    'only one with a payment after the day is left out'
  );
  t.notOk(lineOf.has(late), 'it has no line');
  t.ok(out.leftOut[0].note.includes('is dated after them'), 'and why');

  // Booked by hand for a bill's supplier: named, by the day of the rates.
  const made = await write('create_draft_journal_entry', {
    date: '2026-12-31',
    lines: [
      { account: acc('635'), debit: '102320' },
      { account: acc('331'), party: 'Pacific Parts', credit: '102320' },
    ],
  });
  const hand = String((made.journalEntry ?? made).name);
  await post(ENTRY, hand);
  const again2 = await rates('25500');
  t.deepEqual(
    again2.byHand.entries.map((e: Any) => [e.name, e.when]),
    [[hand, 'sameDay']],
    'the entry by hand'
  );
  t.ok(again2.byHand.note.includes('else it counts twice'), 'and what to do');

  const listed = new Map((await monthEnd()).map((x) => [x.name, x]));
  t.equal(listed.get(counted)?.first?.earlier.gain, '102656', 'Month end too');
  t.equal(listed.get(fresh.name)?.owed, '204.64', 'about what is left');
  t.ok(listed.get(late)?.leftOut && !listed.get(late).first);
  t.ok(listed.has(plain) && !listed.get(plain).first, 'one without');
  t.notOk(listed.has(never.name), 'one that is paid');

  const entry = out.journalEntry.name;
  const asked = await ask(ENTRY, entry);
  t.deepEqual(asked.foreignPaidBefore.first, out.first, 'the approval too');
  t.deepEqual(asked.foreignPaidBefore.leftOut, out.leftOut);
  // Rates of accounts only have nothing to do with invoices.
  const basis = (await fyo.getValue(ENTRY, entry, 'revaluationBasis')) as Any;
  const { invoices: _, ...accountsOnly } = JSON.parse(basis);
  t.equal(accountsOnly.oldPayments, true, 'these rates count such payments');
  const keep = (revaluationBasis: string) =>
    fyo.db.update(ENTRY, { name: entry, revaluationBasis });
  await keep(JSON.stringify(accountsOnly));
  t.notOk('foreignPaidBefore' in (await draftPage(entry)), 'accounts only');
  await keep(basis);
  await approve(ENTRY, entry);
  await submit(ENTRY, entry);
  const left = async (name: string, schemaName: string) => {
    const at = await foreignInvoicePosition(fyo, schemaName, name);
    return [at!.foreign.float, at!.base.float];
  };
  t.deepEqual(await left(counted, SALE), [0, 0], 'paid: nothing in the books');
  t.deepEqual(await left(part, BILL), [204.64, 5218320], '204.64 at 25,500');
  t.deepEqual(
    (await monthEnd()).map((x) => x.name),
    [late],
    'Month end: only the one that rates leave out'
  );
  const same = await rates('25500');
  t.equal(same.journalEntry, null, 'nothing else to revalue');
  t.notOk(same.first, 'nor new any more');
  await write('discard_draft', {
    schemaName: ENTRY,
    name: again2.journalEntry.name,
  });
});

test('an old payment that is cancelled, and entered again', async (t) => {
  const cancel = async (schemaName: string, name: string) => {
    const { approval } = await write('request_approval', {
      schemaName,
      name,
      action: 'cancel',
    });
    const yes = { ...REJECT, decision: 'approve' as const, reason: 'undo' };
    await decideApproval(fyo, approval.id, yes, TOKEN);
    await write('cancel_document', { schemaName, name });
  };
  const left = async (name: string) => {
    const at = await foreignInvoicePosition(fyo, SALE, name);
    return [at!.foreign.float, at!.base.float];
  };
  const drafts: string[] = [];
  const at255 = async (name: string) => {
    const out = await rates('25500');
    if (out.journalEntry) drafts.push(out.journalEntry.name);
    const line = ((out.lines ?? []) as Any[]).find(
      (l) => l.invoice?.name === name
    );
    return {
      out,
      gain: line ? Number(line.difference) : null,
      first: ((out.first ?? []) as Any[]).find((x) => x.name === name),
    };
  };

  const part = await paid(SALE, 1300000);
  const all = await paid(SALE, 6416000);
  t.deepEqual(await left(part.name), [204.64, 5116000]);
  t.equal((await at255(part.name)).gain, 102320, '204.64 x 500');
  t.equal((await at255(all.name)).gain, null, 'paid: no line');

  await cancel('Payment', part.by);
  await cancel('Payment', all.by);
  for (const { name, by } of [part, all]) {
    t.deepEqual(await left(name), [256.64, 6416000], 'all of it is open');
    const { gain, first } = await at255(name);
    t.equal(gain, 128320, '256.64 x 500');
    t.equal(first?.cancelled, true, 'new in these rates');
    t.deepEqual(first?.payments, [by]);
    t.ok(first?.note.includes(`Cancelled since: ${by}`), first?.note);
  }

  // Cancelled and amended in Frappe Books: the other one counts.
  const amended = await paid(SALE, 1300000, { cancelled: true });
  const live = await oldPayment([
    { schemaName: SALE, name: amended.name, amount: 1300000 },
  ]);
  const { gain: same, first: other } = await at255(amended.name);
  t.equal(same, 102320, 'as one that was never cancelled');
  t.deepEqual([other?.payments, other?.cancelled], [[live], undefined]);

  // Entered again in Pacioli.
  await post(ENTRY, (await draft(SALE, part.name, '52')).journalEntry.name);
  await post(ENTRY, (await draft(SALE, all.name, '256.64')).journalEntry.name);
  t.deepEqual(await left(part.name), [204.64, 5116000], 'as before');
  t.deepEqual(await left(all.name), [0, 0], 'paid');
  t.equal((await at255(part.name)).gain, 102320, 'the same gain as before');
  t.equal((await at255(all.name)).gain, null);

  // Cancelled after rates counted it: these take the rest, 52 x 500.
  const counted = await paid(SALE, 1300000);
  const undone = await at255(counted.name);
  await post(ENTRY, undone.out.journalEntry.name);
  t.notOk((await at255(counted.name)).first, 'not new any more');
  // Those rates are cancelled and made again: new again, and the same.
  await cancel(ENTRY, undone.out.journalEntry.name);
  t.deepEqual(await left(counted.name), [204.64, 5116000], 'as before them');
  const { out, gain: again, first: anew } = await at255(counted.name);
  t.equal(again, undone.gain, 'the same gain');
  t.deepEqual(anew, undone.first, 'and the same words');
  await post(ENTRY, out.journalEntry.name);
  t.deepEqual(await left(counted.name), [204.64, 5218320], 'at 25,500');
  await cancel('Payment', counted.by);
  t.deepEqual(await left(counted.name), [256.64, 6518320]);
  const rest = await at255(counted.name);
  t.equal(rest.gain, 26000, 'so all of it is at 25,500');
  t.notOk(rest.first, 'not new: earlier rates have it');

  // Issue 439: one of two that rates counted: Month end names it.
  const two = await paid(SALE, 1300000);
  const second = await oldPayment([
    { schemaName: SALE, name: two.name, amount: 1300000 },
  ]);
  const both = await at255(two.name);
  await post(ENTRY, both.out.journalEntry.name);
  const named = async () =>
    (await foreignInvoicesNotRevalued(fyo, '2026-12-31')).find(
      (one) => one.name === two.name
    );
  t.equal(await named(), undefined, 'at the rates');
  await cancel('Payment', second);
  const { changed } = (await named()) ?? {};
  t.equal(changed?.since, both.out.journalEntry.name);
  t.equal(Number(changed?.gain), 26000, '52 x 500');
  t.equal((await at255(two.name)).gain, 26000, 'as the same rates would');
  for (const name of drafts)
    if (![out, undone.out, both.out].some((x) => x.journalEntry.name === name))
      await write('discard_draft', { schemaName: ENTRY, name });
});

test('two old payments: the last one gives way to what Pacioli paid', async (t) => {
  const name = await invoice(BILL);
  const first = await oldPayment([{ schemaName: BILL, name, amount: 3900000 }]);
  const last = await oldPayment([{ schemaName: BILL, name, amount: 1300000 }], {
    date: '2026-11-18',
  });
  const each = async () => {
    const at = await foreignInvoicePosition(fyo, BILL, name);
    const parts = at!.old!.each.map((x) => [x.payment, x.foreign.float]);
    return { open: at!.foreign.float, parts };
  };
  t.deepEqual(await each(), {
    open: 48.64,
    parts: [
      [first, 156],
      [last, 52],
    ],
  });
  await post(ENTRY, (await draft(BILL, name, '80')).journalEntry.name);
  t.deepEqual(
    await each(),
    {
      open: 0,
      parts: [
        [first, 156],
        [last, 20.64],
      ],
    },
    '256.64 - 80 = 176.64 is what both count for now'
  );
});

test('Month end names one that was paid again in Pacioli', async (t) => {
  const listed = async (year = '2026') =>
    new Map(
      (
        ((
          await read('get_period_close_check', {
            fromDate: `${year}-01-01`,
            toDate: `${year}-12-31`,
          })
        ).foreignPaidTwice?.invoices ?? []) as Any[]
      ).map((x) => [x.name, x])
    );
  const before = new Set((await listed()).keys());
  // Paid with 256.64 and 205.00 in Pacioli, as older versions let it; then
  // Frappe Books' 1,300,000 of 6,416,000 VND, about 52.00 USD.
  const [all, little, inFull] = [
    await invoice(SALE),
    await invoice(SALE),
    await invoice(BILL),
  ];
  const entries: string[] = [];
  for (const [schemaName, name, amount, old] of [
    [SALE, all, '256.64', 1300000],
    [SALE, little, '205.00', 1300000],
    [BILL, inFull, '100.00', 6416000],
  ] as const) {
    const { name: entry } = (await draft(schemaName, name, amount))
      .journalEntry;
    await post(ENTRY, entry);
    entries.push(entry);
    await oldPayment([{ schemaName, name, amount: old }]);
  }
  const now = await listed();
  const { payments, ...one } = now.get(all) ?? {};
  t.equal(payments?.length, 1);
  t.deepEqual(one, {
    schemaName: SALE,
    name: all,
    party: one.party,
    currency: 'USD',
    total: '256.64',
    old: '52.00',
    entries: [entries[0]],
    paid: '256.64',
    tooMuch: '52.00',
    exact: false,
  });
  t.notOk(now.has(little), '0.36 more can be the rate of that day');
  const { tooMuch, exact, old } = now.get(inFull) ?? {};
  t.deepEqual([old, tooMuch, exact], ['256.64', '100.00', true], 'all before');
  t.equal(now.size, before.size + 2, 'and no other');
  t.equal((await listed('2025')).size, 0, 'not in the year before');

  // The money comes back: off the list, once the entry is on the invoice.
  const { approval } = await write('request_approval', {
    schemaName: ENTRY,
    name: entries[2],
    action: 'cancel',
  });
  await decideApproval(
    fyo,
    approval.id,
    { ...REJECT, decision: 'approve' as const, reason: 'undo' },
    TOKEN
  );
  await write('cancel_document', { schemaName: ENTRY, name: entries[2] });
  t.notOk((await listed()).has(inFull), 'cancelled: not named any more');

  // Paid in full twice.
  const twice = await invoice(SALE);
  await post(ENTRY, (await draft(SALE, twice, '256.64')).journalEntry.name);
  await oldPayment([{ schemaName: SALE, name: twice, amount: 6416000 }]);
  t.equal((await listed()).get(twice)?.tooMuch, '256.64', 'all of it twice');

  // On its own page also a little too much, with the rate that explains it.
  const page = async (schemaName: string, name: string) =>
    (
      await http(handleViewRequest, {
        route: 'document',
        params: { schemaName, name },
      })
    ).document.foreignPaidTwice as Any;
  t.equal((await page(SALE, all)).tooMuch, '52.00', 'the same there');
  t.notOk((await page(SALE, all)).rates, 'nothing was left for it');
  const slight = await page(SALE, little);
  t.equal(slight.tooMuch, '0.36');
  // 1,300,000 for the 51.64 USD that 205.00 leaves of 256.64.
  t.deepEqual(slight.rates, { invoice: '25000', needed: '25174' });
  t.notOk(await page(BILL, inFull), 'nothing: nothing there');
});

test('goods that were sent back aren’t a second payment', async (t) => {
  const listed = async (name: string) =>
    (
      ((
        await read('get_period_close_check', {
          fromDate: '2026-01-01',
          toDate: '2026-12-31',
        })
      ).foreignPaidTwice?.invoices ?? []) as Any[]
    ).find((x) => x.name === name);
  const sendBack = async (schemaName: string, name: string, part: number) => {
    const { name: note } = await write('create_draft_credit_note', {
      invoiceType: schemaName,
      invoice: name,
      date: '2026-11-12',
      returnReason: 'sent back',
      ...(part < 1
        ? { lines: [{ item: 'Service', line: 1, quantity: part }] }
        : {}),
    });
    await post(schemaName, note);
  };
  for (const schemaName of [SALE, BILL]) {
    for (const [part, old] of [
      [1, 6416000],
      [0.25, 6416000],
      [0.25, 4812000],
      [0.75, 3208000],
    ]) {
      const name = await invoice(schemaName);
      await sendBack(schemaName, name, part);
      await oldPayment([{ schemaName, name, amount: old }]);
      t.notOk(await listed(name), `${schemaName}: ${part} back, ${old} paid`);
    }
    // A note and a second payment: only what was paid again.
    for (const [back, old, usd, tooMuch] of [
      [0.25, 6416000, '64.16', '64.16'],
      [0.25, 3208000, '192.48', '128.32'],
      // Paid before, less the note: all of it, however little it is.
      [0.5, 4812000, '10.00', '10.00'],
    ] as const) {
      const name = await invoice(schemaName);
      await sendBack(schemaName, name, back);
      const { name: entry } = (await draft(schemaName, name, usd)).journalEntry;
      await post(ENTRY, entry);
      await oldPayment([{ schemaName, name, amount: old }]);
      const { total, sentBack, entries, ...x } = (await listed(name)) ?? {};
      const half = back === 0.5;
      t.deepEqual(
        [total, sentBack],
        half ? ['128.32', '128.32'] : ['192.48', '64.16'],
        'less the note'
      );
      t.equal(x.exact, old !== 3208000, 'paid all of it before');
      t.deepEqual([entries, x.paid, x.tooMuch], [[entry], usd, tooMuch]);
    }
  }
});

test('paid in full: what earlier rates left goes, however little', async (t) => {
  // 128 and 513 VND in the books at 25,000.5 and 25,002; a cent is 250 VND.
  for (const [rate, amount] of [
    ['25000.5', -128],
    ['25002', -513],
  ] as const) {
    const name = await invoice(SALE);
    await post(ENTRY, (await rates(String(rate))).journalEntry.name);
    await oldPayment([{ schemaName: SALE, name, amount: 6416000 }]);
    const { lines, journalEntry } = await rates('25500');
    const line = (lines as Any[]).find((l) => l.invoice?.name === name);
    t.equal(Number(line?.difference), amount, `at ${rate}`);
    await write('discard_draft', {
      schemaName: ENTRY,
      name: journalEntry.name,
    });
  }
});

test('issue 453: what goes back of later rates isn’t called a rounding', async (t) => {
  // USD 49.38 paid exactly; at 25,001 the other 207.26 are 207 VND more.
  const { name } = await paid(SALE, 1234500);
  await post(ENTRY, (await rates('25001')).journalEntry.name);
  const { journalEntry } = await write('create_draft_payment', {
    ...paying(SALE, name, '207.26'),
    exchangeRate: '25000',
  });
  const [line] = (
    (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['debit', 'credit', 'isExchangeDifference', 'fxAdjustment'],
      filters: { parent: journalEntry.name },
    })) as Any[]
  ).filter((r) => r.isExchangeDifference);
  t.equal(Number(line?.debit), 207, 'the rates’ gain on it goes back');
  t.ok(line?.fxAdjustment);
  const { approval } = await write('request_approval', {
    schemaName: ENTRY,
    name: journalEntry.name,
  });
  t.notOk(approval.foreignPaidBefore?.rounding, 'nor is there any');
  await approve(ENTRY, journalEntry.name);
  await submit(ENTRY, journalEntry.name);
  t.end();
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
      const paidBefore = [...(amounts as readonly number[])].reduce(
        (a, b) => a + b,
        0
      );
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

test('an approval from when more was left is asked for again, once', async (t) => {
  const stopped = async (name: string) =>
    (await refused('submit_document', { schemaName: ENTRY, name })) as Any;
  const drafted = async (schemaName: string, name: string, amount: string) =>
    String((await draft(schemaName, name, amount)).journalEntry.name);
  const shown = async (name: string) => {
    const { approvals } = await read('list_approvals', {
      schemaName: ENTRY,
      name,
    });
    return approvals as Any[];
  };

  // 204.64 is left; each of two approved payments is less than that.
  const { name } = await paid(BILL, 1300000);
  const [one, two] = [
    await drafted(BILL, name, '104.64'),
    await drafted(BILL, name, '104.64'),
  ];
  await approve(ENTRY, one);
  await approve(ENTRY, two);
  await submit(ENTRY, one);
  const no = await stopped(two);
  t.equal(no.code, 'APPROVAL_STALE', no.message);
  t.equal(no.details.staleCause, 'LESS_LEFT_POSTED', 'the first one');
  t.deepEqual(
    [no.details.staleLeft.before, no.details.staleLeft.now],
    ['204.64', '100.00'],
    'what was left, and what is'
  );
  t.deepEqual(no.details.staleLeft.by, [one]);
  t.ok(!no.message.includes('edited, or master data'), 'nobody edited it');
  const [seen] = await shown(two);
  t.equal(seen?.effectiveStatus, 'stale', 'and its page says so');
  // Asked for again it warns, and posts when a person says yes to that.
  const again = await ask(ENTRY, two);
  t.equal(again.foreignPaidBefore.tooMuch[0].more, '4.64', 'it warns now');
  await approve(ENTRY, two);
  await submit(ENTRY, two);
  t.equal(await fyo.getValue(ENTRY, two, 'submitted'), true, 'and posts');

  // Another was posted since, but it still pays less than is left.
  const { name: fits } = await paid(BILL, 1300000);
  const fitting = await drafted(BILL, fits, '100');
  await approve(ENTRY, fitting);
  await post(ENTRY, await drafted(BILL, fits, '50'));
  await submit(ENTRY, fitting);
  t.equal(await fyo.getValue(ENTRY, fitting, 'submitted'), true, 'it fits');

  // Approved with the warning, and nothing since: no second question.
  const { name: known } = await paid(SALE, 1300000);
  const more = await drafted(SALE, known, '210.00');
  await post(ENTRY, more);
  t.equal(
    await fyo.getValue(ENTRY, more, 'submitted'),
    true,
    'not asked twice'
  );

  // Approved before the update that first warned.
  const { name: early, by } = await paid(SALE, 1300000);
  const all = await drafted(SALE, early, '256.64');
  await approve(ENTRY, all);
  const [run] = (await fyo.db.getAllRaw('PatchRun', {
    fields: ['created'],
    filters: { name: 'returnsWorked426' },
  })) as Any[];
  const updated = (created: string) =>
    fyo.db.update('PatchRun', { name: 'returnsWorked426', created });
  // The clock was ahead then and was put right: that asks for nothing, or it
  // would each time.
  const { name: behind } = await paid(SALE, 1300000);
  const late = await drafted(SALE, behind, '210.00');
  await approve(ENTRY, late);
  await updated(new Date(Date.now() + 3600000).toISOString());
  await submit(ENTRY, late);
  t.equal(await fyo.getValue(ENTRY, late, 'submitted'), true, 'a wrong clock');
  await updated(new Date().toISOString());
  const before = await stopped(all);
  t.equal(before.details.staleCause, 'LESS_LEFT_COUNTED', before.message);
  t.deepEqual(
    [before.details.staleLeft.before, before.details.staleLeft.now],
    ['256.64', '204.64']
  );
  t.deepEqual(before.details.staleLeft.by, [by], 'the payment not counted');
  // One without such a payment, approved then too, posts as ever.
  const plain = await invoice(SALE);
  const whole = await drafted(SALE, plain, '256.64');
  await approve(ENTRY, whole);
  await submit(ENTRY, whole);
  t.equal(await fyo.getValue(ENTRY, whole, 'submitted'), true, 'any other');
  await updated(run.created);
  await approve(ENTRY, all);
  await submit(ENTRY, all);
  t.equal(await fyo.getValue(ENTRY, all, 'submitted'), true, 'once');
});

test('the same in a batch: what was approved together posts', async (t) => {
  const yes = { ...REJECT, decision: 'approve' as const, reason: 'checked' };
  const drafted = async (name: string, amount: string) =>
    String((await draft(BILL, name, amount)).journalEntry.name);
  const asked = async (names: string[]) =>
    (
      await write('request_batch_approval', {
        documents: names.map((name) => ({ schemaName: ENTRY, name })),
      })
    ).batch.id as string;
  const isPosted = async (name: string) =>
    !!(await fyo.getValue(ENTRY, name, 'submitted'));

  // 204.64 is left. Both were on one page, so they post together.
  const { name } = await paid(BILL, 1300000);
  const pair = [await drafted(name, '110'), await drafted(name, '110')];
  const together = await asked(pair);
  await decideBatch(fyo, together, yes, TOKEN);
  const done = await write('submit_batch', { batchId: together });
  t.notOk(done.stoppedAt, JSON.stringify(done.stoppedAt ?? null));
  t.deepEqual(await Promise.all(pair.map(isPosted)), [true, true], 'both');

  // Another entry was posted in between: it stops at the one about that bill.
  const { name: bill } = await paid(BILL, 1300000);
  const { name: other } = await paid(BILL, 1300000);
  const [fine, more] = [
    await drafted(other, '100'),
    await drafted(bill, '110'),
  ];
  const id = await asked([fine, more]);
  await decideBatch(fyo, id, yes, TOKEN);
  const between = await drafted(bill, '100');
  await post(ENTRY, between);
  const { stoppedAt } = await write('submit_batch', { batchId: id });
  t.equal(stoppedAt?.name, more, JSON.stringify(stoppedAt));
  t.equal(stoppedAt?.outdated?.[0]?.staleCause, 'LESS_LEFT_POSTED', 'why');
  t.deepEqual(stoppedAt?.outdated?.[0]?.staleLeft?.by, [between]);
  t.deepEqual([await isPosted(fine), await isPosted(more)], [true, false]);
  const batch = await read('get_batch_approval', { id, checkCurrent: true });
  t.equal(batch.staleCauses?.[0]?.cause, 'LESS_LEFT_POSTED', 'its page too');
  t.equal(batch.staleCauses?.[0]?.left?.now, '104.64');
  // Asked for alone, it posts, and the batch is done.
  await approve(ENTRY, more);
  await submit(ENTRY, more);
  t.equal(await isPosted(more), true, 'asked for again');
});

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

test('rates that change nothing for one count it all the same', async (t) => {
  const listed = async (date: string) =>
    (await foreignInvoicesNotRevalued(fyo, date)).filter((x) => !x.leftOut);
  const make = async (rate: string, date: string) => {
    const out = await rates(rate, date);
    await post(ENTRY, out.journalEntry.name);
    return out;
  };
  const line = (out: Any, name: string) =>
    Number(out.lines.find((l: Any) => l.invoice?.name === name)?.difference);

  // At 26,400 on 15 December already; on 31 December only another one moves.
  const { name } = await paid(SALE, 1300000);
  // Left out of these, as its payment is dated after them.
  const { name: late } = await paid(SALE, 1300000, { date: '2027-12-20' });
  const before = await make('26400', '2027-12-15');
  t.ok(
    before.leftOut.some((x: Any) => x.name === late),
    'left out, so not counted'
  );
  t.ok(
    (await listed('2027-12-31')).some((x) => x.name === name),
    'no rates of that day yet'
  );
  await invoice(SALE);
  const year = await make('26400', '2027-12-31');
  t.equal(line(year, name), 0, 'nothing to change for it');
  t.deepEqual(
    year.first.map((x: Any) => x.name),
    [late],
    'new: only the one that was left out'
  );
  t.deepEqual(await listed('2027-12-31'), [], 'and Month end asks no more');

  // The first rates are at the invoice's own rate.
  const { name: own, by } = await paid(BILL, 1300000);
  const first = await make('25000', '2028-12-31');
  t.equal(line(first, own), 0);
  t.ok(
    first.first.some((x: Any) => x.name === own),
    'new in them'
  );
  t.deepEqual(await listed('2028-12-31'), []);
  const next = await rates('25100', '2029-12-31');
  t.notOk(next.first, 'and not new a year later');
  await write('discard_draft', {
    schemaName: ENTRY,
    name: next.journalEntry.name,
  });

  // Its payment is cancelled after them: new again, until the next rates.
  const { approval } = await write('request_approval', {
    ...{ schemaName: 'Payment', name: by, action: 'cancel' },
  });
  const yes = { ...REJECT, decision: 'approve' as const, reason: 'undo' };
  await decideApproval(fyo, approval.id, yes, TOKEN);
  await write('cancel_document', { schemaName: 'Payment', name: by });
  const [again] = await listed('2028-12-31');
  t.deepEqual([again.name, again.first?.cancelled], [own, true]);
  // One more that these rates move, as nothing else changes.
  const more = await write('create_draft_sales_invoice', {
    ...{ party: 'Harbor Imports', date: '2028-12-20', exchangeRate: '26000' },
    receivableAccount: acc('131'),
    items: [{ item: 'Service', quantity: 1, rate: '100', tax: null }],
  });
  await post(SALE, more.name);
  await make('25000', '2028-12-31');
  t.deepEqual(await listed('2028-12-31'), []);
});

test('close', async (t) => {
  await fyo.close();
  t.end();
});
