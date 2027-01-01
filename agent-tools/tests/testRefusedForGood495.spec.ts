/**
 * Issue 495: a cancel that is refused whatever else is cancelled says so first.
 * Before, a payment was named and cancelled, and only then came the answer that
 * the invoice or bill can't be cancelled at all: in a closed partnership year,
 * with an issued e-invoice, with a prepared InvoiceNow file, or with another
 * payment in a closed period. At the request, at the decision and at the
 * cancel. All names and figures are made up.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import test from 'tape';
import type { Fyo } from 'fyo';
import { setPeriodLock } from 'models/closing/periodLock';
import {
  draftClosingEntries,
  planYearEndClosing,
} from 'models/closing/yearEnd';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { markInvoiceNowPrepared } from 'models/baseModels/Invoice/invoiceNow';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { toAgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { setPartnerShares } from '../partners';
import { approvalsPostingGate } from '../postingGate';

type Any = any;
const TOKEN = 'synthetic-refused-for-good-495-0123456789';
const SALE = 'SalesInvoice';
const BILL = 'PurchaseInvoice';
const PAYMENT = 'Payment';
const ENTRY = 'JournalEntry';
const owner = {
  ...{ approverId: 'Owner (synthetic)', approverKind: 'human' as const },
  reason: 'checked (synthetic)',
};
const opened: Fyo[] = [];
let seq = 0;

/** The tool's own error, or the word "done". */
async function why(act: () => Promise<unknown>): Promise<Any> {
  try {
    await act();
    return { message: 'done', details: {} };
  } catch (error) {
    return toAgentToolError(error);
  }
}

async function company(more: Any = {}) {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  opened.push(fyo);
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Refused For Good ${++seq} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    fiscalYearStart: '2025-01-01',
    fiscalYearEnd: '2025-12-31',
    ...more,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  const accountOf = async (filters: Any) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { isGroup: false, ...filters },
      })) as Any[]
    )[0].name as string;
  const costs = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'accountNumber'],
      filters: { isGroup: false, rootType: 'Expense' },
    })) as Any[]
  ).filter((a) => !/guaranteed|cost of|stock/i.test(a.name));
  const cost = (costs.find((a) => a.accountNumber === '6422') ?? costs[0])
    .name as string;
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync({
    enablePartialPayment: true,
    writeOffAccount: cost,
    exchangeGainAccount: await accountOf({ rootType: 'Income' }),
    exchangeLossAccount: cost,
  } as never);
  for (const [name, role] of [
    ['Buyer (synthetic)', 'Customer'],
    ['Supplier (synthetic)', 'Supplier'],
  ])
    await fyo.doc.getNewDoc('Party', { name, role }).sync();
  await fyo.doc
    .getNewDoc('Party', {
      ...{ name: 'EUR (synthetic)', role: 'Customer', currency: 'EUR' },
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      ...{ name: 'Service', for: 'Both', itemType: 'Service' },
      incomeAccount: await accountOf({ rootType: 'Income' }),
      expenseAccount: cost,
      rate: fyo.pesa(300),
    })
    .sync();

  const run = async (tool: string, input: Any): Promise<Any> =>
    (
      await invokeAgentTool(fyo, tool, {
        ...{ idempotencyKey: `refused-495-${++seq}`, agentId: 'agent' },
        ...{ reason: 'synthetic', ...input },
      })
    ).result;
  const ask = async (schemaName: string, name: string, action = 'cancel') =>
    (
      await run('request_approval', {
        ...{ schemaName, name },
        ...(action === 'cancel' ? { action } : {}),
      })
    ).approval.id as string;
  const yes = (id: string) =>
    decideApproval(fyo, id, { decision: 'approve', ...owner }, TOKEN);
  const post = async (schemaName: string, name: string) => {
    await yes(await ask(schemaName, name, 'submit'));
    await run('submit_document', { schemaName, name });
    return name;
  };
  const invoice = async (type: string, date: string, currency = '') => {
    const isSale = type === SALE;
    const doc = fyo.doc.getNewDoc(type, {
      party: isSale
        ? `${currency || 'Buyer'} (synthetic)`
        : 'Supplier (synthetic)',
      ...(currency ? { currency, exchangeRate: 1.1 } : {}),
      account: await accountOf({
        accountType: isSale ? 'Receivable' : 'Payable',
      }),
      date: parseCalendarDate(date),
      items: [{ item: 'Service', quantity: 1, rate: fyo.pesa(300) }],
    } as never);
    await doc.sync();
    return post(type, String(doc.name));
  };
  const cash = await accountOf({ accountType: 'Cash' });
  const pay = async (
    invoiceType: string,
    name: string,
    amount: string,
    date: string,
    extra: Any = {}
  ) => {
    const { payment, journalEntry } = await run('create_draft_payment', {
      ...{ invoiceType, invoice: name, amount, date },
      ...{ cashAccount: cash, paymentMethod: 'Cash', ...extra },
    });
    return payment
      ? post(PAYMENT, payment.name)
      : post(ENTRY, journalEntry.name);
  };
  const cancel = (schemaName: string, name: string) =>
    run('cancel_document', { schemaName, name });
  const close = (lockDate: string | null) =>
    setPeriodLock(fyo, {
      ...{ lockDate, reopen: !lockDate, ...owner },
    } as never);
  const stands = async (schemaName: string, name: string) =>
    !Number(await fyo.getValue(schemaName, name, 'cancelled'));
  return {
    ...{ fyo, run, ask, yes, post, invoice, pay, cancel, close, stands },
  };
}
type Company = Awaited<ReturnType<typeof company>>;

/** Refused for `words`; no payment is named to cancel, nor is one. */
async function refusedFirst(
  t: test.Test,
  c: Company,
  act: () => Promise<unknown>,
  words: RegExp,
  payments: string[],
  label: string
) {
  const e = await why(act);
  const said = String(e.message);
  t.ok(words.test(said), `${label}: ${said}`);
  t.notOk(
    /Cancel each payment|put that right first|First cancel|Cancel (that|those) entr/.test(
      said
    ) ||
      e.details?.payments ||
      e.details?.inTheWay,
    `${label}: no step is named`
  );
  for (const p of payments)
    t.ok(
      await c.stands(p.startsWith('JV') ? ENTRY : PAYMENT, p),
      `${label}: ${p} stays`
    );
  return e;
}

/**
 * The three places. Three invoices: one is asked for after `stop`, one was
 * asked for before it, and one approved before it. All are paid by then.
 */
async function everywhere(
  t: test.Test,
  c: Company,
  type: string,
  dates: [invoice: string, payment: string],
  stop: (names: string[]) => Promise<unknown>,
  words: RegExp,
  amount = '300'
) {
  const names: string[] = [];
  for (let i = 0; i < 3; i++) names.push(await c.invoice(type, dates[0]));
  const [asked, waiting, approved] = names;
  const id = await c.ask(type, waiting);
  await c.yes(await c.ask(type, approved));
  const payments: string[] = [];
  for (const name of names)
    payments.push(await c.pay(type, name, amount, dates[1]));
  const open = await why(() => c.ask(type, asked));
  t.deepEqual(open.details.payments, [payments[0]], 'open: as before, a step');
  await stop(names);
  const at = await refusedFirst(
    t,
    c,
    () => c.ask(type, asked),
    words,
    payments,
    'at the request'
  );
  const decided = await refusedFirst(
    t,
    c,
    () => c.yes(id),
    words,
    payments,
    'at the decision'
  );
  t.equal(decided.details.field, 'id', 'at the decision: on the approval');
  await refusedFirst(
    t,
    c,
    () => c.cancel(type, approved),
    words,
    payments,
    'at the cancel'
  );
  return { at, decided };
}

test('a bill of a closed partnership year, paid in the next one', async (t) => {
  const c = await company({ organizationType: 'partnership' });
  for (const name of ['Partner A', 'Partner B'])
    await c.fyo.doc.getNewDoc('Party', { name, role: 'Both' }).sync();
  await setPartnerShares(c.fyo, {
    date: '2025-01-01',
    partners: [
      { party: 'Partner A', profitPercent: '60', partnerType: 'general' },
      { party: 'Partner B', profitPercent: '40', partnerType: 'general' },
    ],
    ...owner,
  } as never);
  const closeYear = async () => {
    const plan = await planYearEndClosing(c.fyo, { toDate: '2025-12-31' });
    const [name] = await draftClosingEntries(c.fyo, plan);
    await c.post('JournalEntry', name);
  };
  // A payment of the closed year with a write-off changed its result.
  const later = await c.invoice(BILL, '2026-01-05');
  const early = await c.pay(BILL, later, '100', '2025-12-30', {
    writeoff: '10',
  });
  const open = await c.pay(BILL, later, '200', '2026-01-06');
  // Approved, and then a debit note was entered, which would go first.
  const noted = await c.invoice(BILL, '2025-12-21');
  await c.yes(await c.ask(BILL, noted));
  const bill = (await c.fyo.doc.getDoc(BILL, noted)) as Invoice;
  const note = withReturnReason(await bill.getReturnDoc(), 'sent back') as Any;
  await note.set('date', parseCalendarDate('2026-01-08'));
  await note.sync();
  await c.post(BILL, note.name);
  const first = await why(() => c.cancel(BILL, noted));
  t.ok(first.message.includes(note.name), 'open: the note goes first');
  const { at } = await everywhere(
    t,
    c,
    BILL,
    ['2025-12-20', '2026-01-10'],
    closeYear,
    /An approver cancels the close, cancels this, then closes the year again\./
  );
  t.equal(at.details.reason, 'PARTNERS_YEAR_CLOSED', 'by its own reason');
  const e = await refusedFirst(
    t,
    c,
    () => c.ask(BILL, later),
    new RegExp(`its payment ${early} can't be\\. Cancel none of its payments`),
    [early, open],
    'a payment of the closed year'
  );
  t.equal(e.details.payment.reason, 'PARTNERS_YEAR_CLOSED', 'and why');
  const closed = await refusedFirst(
    t,
    c,
    () => c.cancel(BILL, noted),
    /in the year to 2025-12-31, which is closed/,
    [],
    'with a debit note'
  );
  t.notOk(closed.message.includes(note.name), 'the note isn’t named');
  t.end();
});

test('a sale whose e-invoice is issued, or may be', async (t) => {
  const c = await company({
    ...{ country: 'Vietnam', currency: 'VND', chartOfAccounts: VN_CHART },
  });
  const records: string[] = [];
  const { at, decided } = await everywhere(
    t,
    c,
    SALE,
    ['2025-06-02', '2025-06-10'],
    async (names) => {
      for (const invoice of names) {
        const name = `EINV-495-${++seq}`;
        records.push(name);
        await c.fyo.db.insert('EInvoiceIssue', {
          ...{ name, invoice, provider: 'fake', status: 'issued' },
          ...{ series: 'C25TAA', number: '0000001' },
          created: '2025-06-03T01:00:00.000Z',
          modified: '2025-06-03T01:00:00.000Z',
          ...{ createdBy: 'agent', modifiedBy: 'agent', kind: 'original' },
          ...{ clientRef: name, request: '{}', requestSha256: '0' },
        });
      }
    },
    /can't be cancelled: its e-invoice was issued/
  );
  t.equal(at.details.reason, 'EINVOICE_ISSUED', 'at the request');
  t.equal(decided.details.reason, 'EINVOICE_ISSUED', 'at the decision');
  t.ok(
    decided.message.endsWith('Nothing was approved.'),
    'and no step to take'
  );
  await c.fyo.db.update('EInvoiceIssue', {
    ...{ name: records[0], status: 'queued' },
  });
  const names = (await c.fyo.db.getAllRaw('EInvoiceIssue', {
    ...{ fields: ['invoice'], filters: { name: records[0] } },
  })) as Any[];
  await refusedFirst(
    t,
    c,
    () => c.ask(SALE, names[0].invoice),
    /can't be cancelled yet: its e-invoice is queued/,
    [],
    'queued'
  );
  t.end();
});

test('a Singapore sale whose InvoiceNow file is prepared', async (t) => {
  const c = await company({
    ...{ country: 'Singapore', currency: 'SGD' },
  });
  await c.run('set_party_legal_identity', {
    ...{ party: 'Buyer (synthetic)', isIndividual: false },
    legalRegistrationNumber: '202698765B',
  });
  await (
    await c.fyo.doc.getDoc('AccountingSettings')
  ).setAndSync({ gstRegistrationNumber: 'M91234567X' } as never);
  const { at, decided } = await everywhere(
    t,
    c,
    SALE,
    ['2025-12-02', '2025-12-10'],
    async (names) => {
      for (const name of names)
        await markInvoiceNowPrepared(c.fyo, SALE, name, 'agent');
    },
    /This InvoiceNow file has been prepared\. You cannot cancel this invoice/
  );
  for (const e of [at, decided])
    t.equal(e.details.coreCode, 'INVOICENOW_PREPARED', 'the page knows it');
  t.end();
});

test('a bill with a payment in a closed period, and one that isn’t', async (t) => {
  const c = await company();
  // The closed one first by its name, then last.
  for (const isFirst of [true, false]) {
    const bill = await c.invoice(BILL, '2025-03-15');
    const id = await c.ask(BILL, bill);
    const pays: [string, string][] = [
      ['100', '2025-03-10'],
      ['200', '2025-03-20'],
    ];
    const names: string[] = [];
    for (const [amount, date] of isFirst ? pays : [...pays].reverse())
      names.push(await c.pay(BILL, bill, amount, date));
    const closed = names[isFirst ? 0 : 1];
    await c.close('2025-03-12');
    const words = new RegExp(
      `^${BILL} ${bill} can't be cancelled, because its payment ${closed} can't be\\. Cancel none of its payments\\..* is dated 2025-03-10, and the books are closed up to 2025-03-12.*An approver can reopen the period`
    );
    for (const [act, label] of [
      [() => c.ask(BILL, bill), 'asked again'],
      [() => c.yes(id), 'at the decision'],
    ] as [() => Promise<unknown>, string][]) {
      const e = await refusedFirst(t, c, act, words, names, label);
      t.equal(e.details.payment.name, closed, `${label}: the closed one`);
      t.equal(e.details.payment.lockDate, '2025-03-12', `${label}: until when`);
    }
    await c.close(null);
  }
  t.end();
});

test('a payment in a closed period, at the cancel', async (t) => {
  const c = await company();
  const bill = await c.invoice(BILL, '2025-03-15');
  await c.yes(await c.ask(BILL, bill));
  const names = [
    await c.pay(BILL, bill, '200', '2025-03-20'),
    await c.pay(BILL, bill, '100', '2025-03-10'),
  ];
  await c.close('2025-03-12');
  await refusedFirst(
    t,
    c,
    () => c.cancel(BILL, bill),
    /Cancel none of its payments/,
    names,
    'the tool'
  );
  // The gate asks it too, where the tool isn't the one that cancels.
  const doc = await c.fyo.doc.getDoc(BILL, bill, { skipDocumentCache: true });
  await refusedFirst(
    t,
    c,
    () => doc.cancel(),
    /Cancel none of its payments/,
    names,
    'the gate'
  );
  t.end();
});

test('payments in another currency, which are journal entries', async (t) => {
  const c = await company();
  const rate = { exchangeRate: '1.2' };
  const sale = await c.invoice(SALE, '2025-03-15', 'EUR');
  const id = await c.ask(SALE, sale);
  const done = await c.invoice(SALE, '2025-03-15', 'EUR');
  await c.yes(await c.ask(SALE, done));
  const names = [
    await c.pay(SALE, sale, '50', '2025-03-20', rate),
    await c.pay(SALE, sale, '150', '2025-03-10', rate),
    await c.pay(SALE, done, '150', '2025-03-10', rate),
  ];
  t.ok(
    names.every((name) => name.startsWith('JV')),
    'entries'
  );
  const open = await why(() => c.ask(SALE, sale));
  t.ok(/Cancel those entries first/.test(open.message), 'open: as before');
  await c.close('2025-03-12');
  const words = new RegExp(
    `can't be cancelled, because journal entry ${names[1]}, which settles it, can't be\\. Cancel none of its payments or of the entries that settle it\\..*closed up to 2025-03-12`
  );
  for (const [act, label] of [
    [() => c.ask(SALE, sale), 'at the request'],
    [() => c.yes(id), 'at the decision'],
  ] as [() => Promise<unknown>, string][])
    await refusedFirst(t, c, act, words, names, label);
  await refusedFirst(
    t,
    c,
    () => c.cancel(SALE, done),
    new RegExp(`because journal entry ${names[2]}, which settles it`),
    names,
    'at the cancel'
  );
  await c.close(null);
  for (const name of names.slice(0, 2)) {
    await c.yes(await c.ask(ENTRY, name));
    await c.cancel(ENTRY, name);
  }
  await c.yes(await c.ask(SALE, sale));
  await c.cancel(SALE, sale);
  t.notOk(await c.stands(SALE, sale), 'open again: entry by entry, as before');
  t.end();
});

test('a bill with two open payments: both are named, and then it can go', async (t) => {
  const c = await company();
  const bill = await c.invoice(BILL, '2025-03-15');
  const names = [
    await c.pay(BILL, bill, '100', '2025-03-18'),
    await c.pay(BILL, bill, '200', '2025-03-20'),
  ];
  await c.close('2025-03-12');
  for (const left of [names, names.slice(1)]) {
    const e = await why(() => c.ask(BILL, bill));
    t.equal(e.code, 'CONFLICT', 'as before');
    t.deepEqual(e.details.payments, left, 'each payment that is left');
    await c.yes(await c.ask(PAYMENT, left[0]));
    await c.cancel(PAYMENT, left[0]);
  }
  await c.yes(await c.ask(BILL, bill));
  await c.cancel(BILL, bill);
  t.notOk(await c.stands(BILL, bill), 'the bill is cancelled');
  t.end();
});

test('cleanup: testRefusedForGood495', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  for (const fyo of opened) await fyo.close();
});
