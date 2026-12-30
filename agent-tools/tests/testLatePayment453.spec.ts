/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 453: a payment entered after the year-end rates, but dated before them.
 * Its own gain or loss is by the rate the invoice had on its day; what the
 * rates booked on that part goes back off the account they used, on a line of
 * its own. Rates of a later financial year: refused, with the way.
 *
 * Books in VND, invoices of USD 1,000 at 25,000, payments at 25,100. Made up.
 */
import { Fyo } from 'fyo';
import { setPeriodLock } from 'models/closing/periodLock';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { foreignInvoicePosition } from 'models/baseModels/Invoice/foreignInvoice';
import * as ratesTakenBack from 'models/baseModels/JournalEntry/ratesTakenBack';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { approvalRead } from '../approvalRead';
import { decideApproval, describeApproval, getApproval } from '../approvals';
import { decideBatch, describeBatch, getBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const TOKEN = 'test-approver-token-late-payment-453-01';
const [SALE, BILL, ENTRY] = ['SalesInvoice', 'PurchaseInvoice', 'JournalEntry'];
const YEAR_END = '2026-12-31';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: object) =>
  (await invokeAgentTool(fyo, tool, input as Any)).result as Any;
const write = (tool: string, input: object) =>
  read(tool, {
    idempotencyKey: `lp-${tool}-${++seq}`,
    agentId: 'lp-agent',
    reason: 'issue 453',
    ...input,
  });
const approve = async (schemaName: string, name: string, more = {}) => {
  const input = { schemaName, name, ...more };
  const { approval } = await write('request_approval', input);
  const decision = {
    decision: 'approve' as const,
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'checked',
  };
  await decideApproval(fyo, approval.id as string, decision, TOKEN);
};
const post = async (schemaName: string, name: string) => {
  await approve(schemaName, name);
  await write('submit_document', { schemaName, name });
  return name;
};
const undo = async (schemaName: string, name: string) => {
  await approve(schemaName, name, { action: 'cancel' });
  await write('cancel_document', { schemaName, name });
};

const code = new Map<string, string>();
const acc = (c: string) => code.get(c)!;
const invoice = async (schemaName: string, currency = 'USD') => {
  const sales = schemaName === SALE;
  const { name } = await write(
    sales ? 'create_draft_sales_invoice' : 'create_draft_purchase_invoice',
    {
      party: `${sales ? 'Customer' : 'Supplier'} ${currency}`,
      date: '2026-11-10',
      [sales ? 'receivableAccount' : 'payableAccount']: acc(
        sales ? '131' : '331'
      ),
      exchangeRate: '25000',
      items: [{ item: 'Service', quantity: 10, rate: '100', tax: null }],
    }
  );
  return post(schemaName, name as string);
};
const draftPay = async (
  schemaName: string,
  name: string,
  amount: number,
  date: string
) =>
  (
    await write('create_draft_payment', {
      invoiceType: schemaName,
      invoice: name,
      amount: String(amount),
      exchangeRate: '25100',
      date,
      cashAccount: acc('1111'),
      paymentMethod: 'Cash',
    })
  ).journalEntry.name as string;
const pay = async (...of: Parameters<typeof draftPay>) =>
  post(ENTRY, await draftPay(...of));
const postRates = async (rate: string, date = YEAR_END) => {
  const { journalEntry } = await write('create_draft_revaluation', {
    date,
    invoices: true,
    rates: [{ currency: 'USD', rate }],
  });
  return journalEntry ? post(ENTRY, journalEntry.name as string) : null;
};
/** Credit less debit of 515 and 635, all that is posted. */
const results = async () => {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { reverted: false },
  })) as Any[];
  return ['515', '635'].map((c) =>
    rows
      .filter((r) => r.account === acc(c))
      .reduce((n, r) => n + Number(r.credit) - Number(r.debit), 0)
  );
};
/** An entry's own exchange line, and those of rates taken back. */
const linesOf = async (name: string) => {
  const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: [
      ...['account', 'debit', 'credit', 'idx'],
      ...['isExchangeDifference', 'fxAdjustment'],
    ],
    filters: { parent: name },
  })) as Any[];
  return rows
    .filter((r) => Number(r.isExchangeDifference))
    .sort((a, b) => a.idx - b.idx)
    .map((r) => [
      r.account === acc('515') ? '515' : '635',
      Number(r.credit) - Number(r.debit),
      Number(r.fxAdjustment) ? 'rates' : 'own',
    ]);
};
const left = async (schemaName: string, name: string) => {
  const p = (await foreignInvoicePosition(fyo, schemaName, name))!;
  return [p.foreign.float, p.base.float];
};
const refusal = async (act: () => Promise<unknown>) => {
  try {
    await act();
  } catch (err) {
    return err as Any;
  }
  throw new Error('it was not refused');
};
/** What the approval's page gives: the server's own answer. */
const page = async (id: string) => {
  const record = (await getApproval(fyo, id))!;
  return {
    ...(await approvalRead(fyo, record)),
    ...(await describeApproval(fyo, record)),
  } as Any;
};

test('setup: a company in Vietnam that trades in USD', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Late Payment Co (synthetic)',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const row of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (row.accountNumber) code.set(row.accountNumber, row.name);
  await write('update_accounting_settings', {
    exchangeGainAccount: acc('515'),
    exchangeLossAccount: acc('635'),
    exchangeRevaluationAccount: '4131',
    enablePartialPayment: true,
  });
  for (const currency of ['USD'])
    for (const role of ['Customer', 'Supplier'])
      await write('create_party', {
        name: `${role} ${currency}`,
        role,
        currency,
      });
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

/** Right, in 515 and 635: own by the invoice's rate, the rates on the rest. */
const right = (
  sign: number,
  rate: number,
  paid: number,
  inJanuary: number
): number[] => {
  const parts = [
    100 * paid,
    (rate - 25000) * (1000 - paid),
    (25100 - rate) * inJanuary,
  ].map((x) => x * sign);
  const sum = (of: number[]) => of.reduce((a, b) => a + b, 0);
  return [sum(parts.filter((x) => x > 0)), sum(parts.filter((x) => x < 0))];
};
const since = async (from: number[]) =>
  (await results()).map((x, i) => x - from[i]);

for (const schemaName of [SALE, BILL])
  for (const rate of [25400, 24700])
    test(`${schemaName}, rates of ${rate}`, async (t) => {
      const sign = schemaName === SALE ? 1 : -1;
      for (const [what, paid, date, inJanuary] of [
        ['in part', 400, '2026-11-20', 0],
        ['in full', 1000, '2026-11-20', 0],
        ['on the day of the rates', 400, YEAR_END, 0],
        ['after a payment of January', 400, '2026-11-20', 300],
      ] as [string, number, string, number][]) {
        const from = await results();
        const name = await invoice(schemaName);
        const made = [(await postRates(String(rate)))!];
        const before = await since(from);
        if (inJanuary)
          made.push(await pay(schemaName, name, inJanuary, '2027-01-10'));
        const late = await pay(schemaName, name, paid, date);
        t.deepEqual(
          await since(from),
          right(sign, rate, paid, inJanuary),
          `${what}: 515 and 635`
        );
        const rest = 1000 - paid - inJanuary;
        t.deepEqual(
          await left(schemaName, name),
          [rest, rest * rate],
          `${what}: the rest stays at the rates`
        );
        t.equal(await postRates(String(rate)), null, 'no rates to make again');
        await undo(ENTRY, late);
        if (!inJanuary)
          t.deepEqual(await since(from), before, `${what}: cancelled`);
        for (const n of made.reverse()) await undo(ENTRY, n);
        await undo(schemaName, name);
        t.deepEqual(await since(from), [0, 0], `${what}: all is gone`);
      }
      t.end();
    });

test('two rates on two accounts: three lines', async (t) => {
  for (const [schemaName, sign] of [
    [SALE, 1],
    [BILL, -1],
  ] as [string, number][]) {
    const [gain, loss] = sign > 0 ? ['515', '635'] : ['635', '515'];
    const name = await invoice(schemaName);
    const first = (await postRates('25400', '2026-11-30'))!;
    const last = (await postRates('25200'))!;
    const both = await pay(schemaName, name, 400, '2026-11-20');
    t.deepEqual(await linesOf(both), [
      [gain, sign * 40000, 'own'],
      [gain, sign * -160000, 'rates'],
      [loss, sign * 80000, 'rates'],
    ]);
    const between = await pay(schemaName, name, 100, '2026-12-05');
    t.deepEqual(
      await linesOf(between),
      [
        [loss, sign * -30000, 'own'],
        [loss, sign * 20000, 'rates'],
      ],
      'paid between them: by the first ones, and only the last go back'
    );
    const after = await pay(schemaName, name, 500, '2027-01-05');
    t.deepEqual(
      await linesOf(after),
      [[loss, sign * -50000, 'own']],
      'paid after them: one line, as before'
    );
    for (const n of [after, between, both, last, first]) await undo(ENTRY, n);
    await undo(schemaName, name);
  }
  t.end();
});

test('another account for the rates in the settings since then', async (t) => {
  for (const [schemaName, want] of [
    [SALE, [280000, 0]],
    [BILL, [0, -280000]],
  ] as [string, number[]][]) {
    const from = await results();
    const name = await invoice(schemaName);
    const made = (await postRates('25400'))!;
    await write('update_accounting_settings', {
      exchangeRevaluationAccount: '4132',
    });
    const late = await pay(schemaName, name, 400, '2026-11-20');
    t.deepEqual(await since(from), want, `${schemaName}: 515 and 635`);
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { reverted: false },
    })) as Any[];
    t.equal(
      rows
        .filter((r) => /^413/.test(r.account))
        .reduce((n, r) => n + Number(r.debit) - Number(r.credit), 0),
      0,
      'nothing stays on 413'
    );
    await write('update_accounting_settings', {
      exchangeRevaluationAccount: '4131',
    });
    await undo(ENTRY, late);
    await undo(ENTRY, made);
    await undo(schemaName, name);
  }
  t.end();
});

test('entered in time, cancelled after the rates, and entered again', async (t) => {
  for (const [schemaName, sign] of [
    [SALE, 1],
    [BILL, -1],
  ] as [string, number][])
    for (const rate of [25400, 24700])
      for (const [again, january] of [
        [400, 0],
        [300, 0],
        [500, 0],
        [1000, 0],
        [400, 200],
        [500, 200],
      ]) {
        const what = `${schemaName} at ${rate}, ${again} again, January ${january}`;
        const from = await results();
        const name = await invoice(schemaName);
        const inTime = await pay(schemaName, name, 400, '2026-11-20');
        const made = [(await postRates(String(rate)))!];
        await undo(ENTRY, inTime);
        const late = await pay(schemaName, name, again, '2026-11-20');
        t.deepEqual(
          (await linesOf(late)).filter((l) => l[2] === 'own').map((l) => l[1]),
          [sign * 100 * again],
          `${what}: its own part`
        );
        const more = await postRates(String(rate));
        t.equal(!!more, again < 400, 'the rates again only for what came back');
        if (more) made.push(more);
        if (january)
          made.push(await pay(schemaName, name, january, '2027-01-10'));
        t.deepEqual(
          await since(from),
          right(sign, rate, again, january),
          `${what}: 515 and 635 as in date order`
        );
        const rest = 1000 - again - january;
        t.deepEqual(await left(schemaName, name), [rest, rest * rate]);
        for (const n of [...made.reverse(), late]) await undo(ENTRY, n);
        await undo(schemaName, name);
        t.deepEqual(await since(from), [0, 0], 'all is gone');
      }
  t.end();
});

/** Posts as v0.4.85 did: it didn't look for rates after a payment's day. */
const asBefore = async <T>(act: () => Promise<T>) => {
  const module = ratesTakenBack as { ratesSince: unknown };
  const now = module.ratesSince;
  module.ratesSince = () => Promise.resolve(null);
  try {
    return await act();
  } finally {
    module.ratesSince = now;
  }
};

test('posted by an older version, and other rates since: the known limit’s way', async (t) => {
  for (const [schemaName, sign] of [
    [SALE, 1],
    [BILL, -1],
  ] as [string, number][])
    for (const january of [0, 200]) {
      const what = `${schemaName}, January ${january}`;
      const from = await results();
      const name = await invoice(schemaName);
      const november = (await postRates('25400', '2026-11-30'))!;
      const old = await asBefore(() =>
        pay(schemaName, name, 400, '2026-11-20')
      );
      // As in a file that v0.4.85 made.
      t.deepEqual(
        [await linesOf(old), await left(schemaName, name)],
        [[[sign > 0 ? '635' : '515', sign * -120000, 'own']], [600, 15240000]],
        `${what}: one line, against the rates`
      );
      const december = (await postRates('25100'))!;
      const paid = january
        ? await pay(schemaName, name, january, '2027-01-10')
        : null;
      // The newest first, then by date again.
      if (paid) await undo(ENTRY, paid);
      await undo(ENTRY, december);
      await undo(ENTRY, old);
      const made = [november, await pay(schemaName, name, 400, '2026-11-20')];
      made.push((await postRates('25100'))!);
      t.deepEqual(
        await since(from),
        sign > 0 ? [280000, -180000] : [180000, -280000],
        `${what}: 515 and 635 as in date order`
      );
      if (january)
        made.push(await pay(schemaName, name, january, '2027-01-10'));
      const rest = 600 - january;
      t.deepEqual(await left(schemaName, name), [rest, rest * 25100], what);
      for (const n of made.reverse()) await undo(ENTRY, n);
      await undo(schemaName, name);
      t.deepEqual(await since(from), [0, 0], 'all is gone');
    }
  t.end();
});

test('rates of two invoices, gain and loss: back off the one account they used', async (t) => {
  // 400,000 up on the sale, 800,000 on the bills: a net loss, all on 635.
  const sale = await invoice(SALE);
  const bills = [await invoice(BILL), await invoice(BILL)];
  const made = (await postRates('25400'))!;
  const late = await pay(SALE, sale, 400, '2026-11-20');
  t.deepEqual(await linesOf(late), [
    ['515', 40000, 'own'],
    ['635', -160000, 'rates'],
  ]);
  for (const n of [late, made]) await undo(ENTRY, n);
  for (const n of bills) await undo(BILL, n);
  await undo(SALE, sale);
  t.end();
});

test('rates that Pacioli can’t read, or that don’t explain the invoice', async (t) => {
  for (const [what, basis] of [
    ['without their rates', null],
    ['with a rate that isn’t the one on the invoice', '25200'],
  ] as const) {
    const name = await invoice(SALE);
    const made = (await postRates('25400'))!;
    const stored = (await fyo.getValue(
      ENTRY,
      made,
      'revaluationBasis'
    )) as string;
    const set = (revaluationBasis: string | null) =>
      fyo.db.update(ENTRY, { name: made, revaluationBasis });
    const basisNow = basis && stored.replace(/25400/g, basis);
    t.notEqual(basisNow, stored, 'the basis is another one now');
    await set(basisNow);
    const late = await pay(SALE, name, 400, '2026-11-20');
    t.deepEqual(
      await linesOf(late),
      [['635', -120000, 'own']],
      `${what}: one line, against the amount on the invoice`
    );
    t.deepEqual(await left(SALE, name), [600, 15240000]);
    await undo(ENTRY, late);
    await set(stored);
    await undo(ENTRY, made);
    await undo(SALE, name);
  }
  t.end();
});

test('one of two rates that Pacioli can’t read: it takes none back', async (t) => {
  const name = await invoice(SALE);
  const first = (await postRates('25400', '2026-11-30'))!;
  const last = (await postRates('25200'))!;
  const stored = await fyo.getValue(ENTRY, first, 'revaluationBasis');
  await fyo.db.update(ENTRY, { name: first, revaluationBasis: null });
  const late = await pay(SALE, name, 400, '2026-11-20');
  t.deepEqual(
    await linesOf(late),
    [['635', -40000, 'own']],
    'not the last one as if it were the only one'
  );
  await undo(ENTRY, late);
  await fyo.db.update(ENTRY, {
    name: first,
    revaluationBasis: stored as string,
  });
  for (const n of [last, first]) await undo(ENTRY, n);
  await undo(SALE, name);
  t.end();
});

test('a contractor’s payment: rates taken back aren’t its exchange loss', async (t) => {
  await write('create_party', {
    name: 'Contractor USD',
    role: 'Supplier',
    currency: 'USD',
  });
  await write('set_party_foreign_contractor', {
    party: 'Contractor USD',
    foreignContractor: true,
    vatGroup: 'services',
    citLine: 'services',
    priceIncludesTax: true,
    treatyCitReliefPercent: 0,
  });
  const { name } = await write('create_draft_purchase_invoice', {
    party: 'Contractor USD',
    date: '2026-11-10',
    payableAccount: acc('331'),
    exchangeRate: '25000',
    items: [{ item: 'Service', quantity: 10, rate: '100', tax: null }],
  });
  await post(BILL, name as string);
  const made = (await postRates('25400'))!;
  // At the invoice's own rate: no gain or loss of its own.
  const paid = await write('create_draft_payment', {
    invoiceType: BILL,
    invoice: name,
    amount: '1000',
    exchangeRate: '25000',
    date: '2026-11-20',
    cashAccount: acc('1111'),
    paymentMethod: 'Cash',
  });
  t.equal(paid.fct?.drafted, true, JSON.stringify(paid.fct ?? null));
  const entry = paid.journalEntry.name as string;
  t.deepEqual(await linesOf(entry), [['635', 400000, 'rates']]);
  t.notOk(paid.fct.exchange, 'the answer has no exchange loss');
  const remark = String(await fyo.getValue(ENTRY, entry, 'userRemark'));
  t.doesNotMatch(remark, /400[.,]000/, remark);
  await write('discard_draft', { schemaName: ENTRY, name: entry });
  await undo(ENTRY, made);
  await undo(BILL, name as string);
  t.end();
});

test('a part that came back, paid by two lines of one entry', async (t) => {
  const name = await invoice(SALE);
  const inTime = await pay(SALE, name, 400, '2026-11-20');
  const made = (await postRates('25400'))!;
  await undo(ENTRY, inTime);
  const drafted = await draftPay(SALE, name, 500, '2026-11-20');
  const entry = (await fyo.doc.getDoc(ENTRY, drafted)) as Any;
  const line = entry.accounts.find((l: Any) => l.referenceName === name);
  const { party, account, currency, exchangeRate } = line;
  await line.set('foreignCredit', 300);
  await entry.append('accounts', {
    ...{ party, account, currency, exchangeRate },
    ...{ referenceType: SALE, referenceName: name },
    foreignCredit: 200,
  });
  await entry.sync();
  await post(ENTRY, drafted);
  t.deepEqual(
    await linesOf(drafted),
    [
      ['515', 50000, 'own'],
      ['515', -40000, 'rates'],
    ],
    'as by one line: 400 came back without rates, 100 goes back'
  );
  t.deepEqual(await left(SALE, name), [500, 12700000]);
  for (const n of [drafted, made]) await undo(ENTRY, n);
  await undo(SALE, name);
  t.end();
});

test('only the rates cancelled after a payment in full, then made again', async (t) => {
  const from = await results();
  const name = await invoice(SALE);
  const first = (await postRates('25400'))!;
  const late = await pay(SALE, name, 1000, '2026-11-20');
  await undo(ENTRY, first);
  const again = (await postRates('25400'))!;
  t.deepEqual(await since(from), [100000, 0]);
  t.deepEqual(await left(SALE, name), [0, 0]);
  for (const n of [again, late]) await undo(ENTRY, n);
  await undo(ENTRY, (await postRates('25400'))!);
  await undo(SALE, name);
  t.end();
});

test('the approval says what goes back, apart from the payment’s own', async (t) => {
  const name = await invoice(SALE);
  const made = (await postRates('25400'))!;
  const late = await draftPay(SALE, name, 400, '2026-11-20');
  const { approval } = await write('request_approval', {
    schemaName: ENTRY,
    name: late,
  });
  const { foreignLines } = await page(approval.id);
  t.deepEqual(foreignLines.exchange, { kind: 'gain', amount: '40000.00' });
  t.deepEqual(foreignLines.takenBack, [
    { kind: 'gain', amount: '160000.00', account: acc('515') },
  ]);
  await write('discard_draft', { schemaName: ENTRY, name: late }).catch(
    () => undefined
  );
  await undo(ENTRY, made);
  await undo(SALE, name);
  t.end();
});

test('rates of a later year: refused as a draft, with the way', async (t) => {
  const name = await invoice(BILL);
  const january = (await postRates('25500', '2027-01-31'))!;
  const february = (await postRates('25600', '2027-02-28'))!;
  const drafts = await fyo.db.count(ENTRY);
  const err = await refusal(() => draftPay(BILL, name, 400, '2026-12-20'));
  t.equal(err.code, 'BUSINESS_RULE_VIOLATION');
  t.equal(err.details.fxCode, 'FOREIGN_PAYMENT_BEFORE_RATES');
  t.equal(err.details.why, 'laterYearRates');
  t.deepEqual(
    err.details.rates,
    [
      { name: february, date: '2027-02-28' },
      { name: january, date: '2027-01-31' },
    ],
    'which to cancel, the newest first'
  );
  t.equal(await fyo.db.count(ENTRY), drafts, 'no draft is left');
  const inYear = await pay(BILL, name, 100, '2027-01-20');
  t.deepEqual(
    await linesOf(inYear),
    [
      ['635', -10000, 'own'],
      ['635', 60000, 'rates'],
    ],
    'a payment of that year goes'
  );
  await undo(ENTRY, inYear);

  const after = await pay(BILL, name, 100, '2027-03-05');
  const ask = await refusal(() => draftPay(BILL, name, 400, '2026-12-20'));
  t.equal(ask.details.why, 'laterYearPaid', 'paid after them: ask');
  t.match(ask.message, /Cancel nothing, and ask the accountant/);
  await undo(ENTRY, after);

  // The way, followed.
  await undo(ENTRY, february);
  await undo(ENTRY, january);
  const from = await results();
  await pay(BILL, name, 400, '2026-12-20');
  t.deepEqual(await since(from), [0, -40000], 'a loss of 40,000 in 2026');
  await postRates('25500', '2027-01-31');
  t.deepEqual(await since(from), [0, -340000], 'and 300,000 in 2027');
  t.end();
});

test('approved before such rates came: its page names it, others go', async (t) => {
  const [a, b] = [await invoice(SALE), await invoice(SALE)];
  const free = await draftPay(SALE, b, 1000, '2026-12-20');
  const stuck = await draftPay(SALE, a, 400, '2026-12-20');
  const single = await write('request_approval', {
    schemaName: ENTRY,
    name: stuck,
  });
  await decideApproval(
    fyo,
    single.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
  await post(ENTRY, free);
  const made = (await postRates('25500', '2027-01-31'))!;
  const read1 = await page(single.approval.id);
  t.equal(read1.cantPost?.length, 1);
  t.equal(read1.cantPost[0].facts.why, 'laterYearRates');
  t.equal(read1.cantPost[0].facts.invoice, a);
  t.deepEqual(read1.cantPost[0].facts.rates, [
    { name: made, date: '2027-01-31' },
  ]);
  const err = await refusal(() =>
    write('submit_document', { schemaName: ENTRY, name: stuck })
  );
  t.match(String(err.message), /later financial year/, 'posting says the same');
  await undo(ENTRY, made);
  t.notOk((await page(single.approval.id)).cantPost?.length, 'gone: it can');
  await write('submit_document', { schemaName: ENTRY, name: stuck });
  t.deepEqual(await left(SALE, a), [600, 15000000], 'posted as approved');
  t.end();
});

test('one of a batch: named, and the others can go', async (t) => {
  const name = await invoice(SALE);
  const stuck = await draftPay(SALE, name, 400, '2026-12-20');
  const others: string[] = [];
  for (const amount of ['70000', '80000'])
    others.push(
      (
        await write('create_draft_journal_entry', {
          date: '2026-12-21',
          lines: [
            { account: acc('1111'), debit: amount },
            { account: acc('5113'), credit: amount },
          ],
        })
      ).name as string
    );
  const { batch } = await write('request_batch_approval', {
    documents: [others[0], stuck, others[1]].map((n) => ({
      schemaName: ENTRY,
      name: n,
    })),
  });
  await decideBatch(
    fyo,
    batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
  const made = (await postRates('25500', '2027-01-31'))!;
  const view = (await describeBatch(fyo, (await getBatch(fyo, batch.id))!, {
    checkCurrent: true,
  })) as Any;
  t.deepEqual(
    view.cantPost?.map((x: Any) => [x.name, x.facts?.why]),
    [[stuck, 'laterYearRates']],
    'only that one is named'
  );
  // As with any refusal, the batch stops there; the next one goes by itself.
  const out = await write('submit_batch', { batchId: batch.id });
  t.deepEqual(
    [out.posted, out.stoppedAt.name, out.stoppedAt.details.why],
    [1, stuck, 'laterYearRates'],
    'submit_batch says where it stopped, and why'
  );
  await write('submit_document', { schemaName: ENTRY, name: others[1] });
  const posted = (await fyo.db.getAllRaw(ENTRY, {
    fields: ['name', 'submitted'],
    filters: { name: ['in', [...others, stuck]] },
  })) as Any[];
  t.deepEqual(
    posted
      .filter((e) => Number(e.submitted))
      .map((e) => e.name)
      .sort(),
    others,
    'both others are posted, by the batch’s approval'
  );
  await undo(ENTRY, made);
  await write('submit_document', { schemaName: ENTRY, name: stuck });
  t.deepEqual(await left(SALE, name), [600, 15000000], 'and then this one');
  t.end();
});

test('a bank entry before such a payment: cancelling isn’t the way', async (t) => {
  const bank = await createSubAccount(fyo, {
    ...{ code: '1122-93', parent: '1122', name: 'made up 453' },
    currency: 'USD',
  });
  const into = (date: string) =>
    write('create_draft_journal_entry', {
      ...{ date, entryType: 'Journal Entry', userRemark: 'made up' },
      lines: [
        { account: bank.name, foreignDebit: '10', exchangeRate: '25000' },
        { account: acc('515'), credit: '250000' },
      ],
    });
  const name = await invoice(SALE);
  const { journalEntry } = await write('create_draft_payment', {
    ...{ invoiceType: SALE, invoice: name, amount: '400' },
    ...{ exchangeRate: '25100', date: '2026-12-20', cashAccount: bank.name },
    ...{ paymentMethod: 'Transfer', referenceId: 'made-up-453' },
    clearanceDate: '2026-12-20',
  });
  const paid = await post(ENTRY, journalEntry.name as string);
  const before = await refusal(() => into('2026-12-10'));
  t.match(before.message, /First cancel /, 'before the rates: a list');
  t.ok(before.message.includes(`${paid} (2026-12-20)`), 'with the payment');
  // A newer one, matched with the bank: only more work, so it isn't the reason.
  const newer = await post(ENTRY, (await into('2026-12-28')).name as string);
  const statement = fyo.doc.getNewDoc('BankStatement', { account: bank.name });
  await statement.sync();
  const line = fyo.doc.getNewDoc('BankStatementLine', {
    ...{ account: bank.name, statement: statement.name, hash: 'made up 453' },
    ...{ date: new Date('2026-12-28T00:00:00'), amount: fyo.pesa(250000) },
    ...{ journalEntry: newer, status: 'Reconciled' },
  });
  await line.sync();
  const work = await refusal(() => into('2026-12-10'));
  t.ok(
    work.message.includes(`${newer} (2026-12-28) is matched with a line of a`),
    `matched: ask whether it is worth it: ${work.message}`
  );
  await postRates('25500', '2027-01-31');
  // It couldn't be entered again on its date.
  const { message } = await refusal(() => into('2026-12-10'));
  t.ok(
    message.includes(
      `cancelling: ${paid} (2026-12-20) can't be cancelled and entered again ` +
        'on its date. Cancel nothing, and ask the accountant.'
    ),
    'rates of a later year stand on its invoice'
  );
  t.end();
});

test('that year is closed: ask the accountant', async (t) => {
  const name = await invoice(BILL);
  await postRates('25500', '2027-01-31');
  await setPeriodLock(fyo, {
    lockDate: '2027-01-31',
    approverId: 'owner',
    approverKind: 'human',
    reason: 'a test',
  });
  const err = await refusal(() => draftPay(BILL, name, 400, '2026-12-20'));
  t.equal(err.details.why, 'laterYearClosed');
  t.match(err.message, /That time is closed\. Cancel nothing, and ask the/);
  t.end();
});

test('close', async () => {
  await fyo.close();
});
