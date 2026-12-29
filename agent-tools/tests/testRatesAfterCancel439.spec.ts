/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 439: year-end rates are posted, then a payment, a credit note or other
 * rates of that day are cancelled. Month end names an invoice when the same
 * rates, made again, would book something on it, with how much; and no other.
 *
 * Books in VND, invoices of USD 1,000 at 25,000; rates of 31 December 2026 at
 * 25,400, so 400,000 for a whole one. Made up.
 */
import { Fyo } from 'fyo';
import { setPeriodLock } from 'models/closing/periodLock';
import { foreignInvoicePosition } from 'models/baseModels/Invoice/foreignInvoice';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const TOKEN = 'test-approver-token-rates-after-439-01';
const [SALE, BILL, ENTRY] = ['SalesInvoice', 'PurchaseInvoice', 'JournalEntry'];
const [YEAR_END, RATE] = ['2026-12-31', '25400'];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: object) =>
  (await invokeAgentTool(fyo, tool, input as Any)).result as Any;
const write = (tool: string, input: object) =>
  read(tool, {
    idempotencyKey: `ra-${tool}-${++seq}`,
    agentId: 'ra-agent',
    reason: 'issue 439',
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
const pay = async (
  schemaName: string,
  name: string,
  amount: string,
  date = '2026-12-10'
) => {
  const { journalEntry } = await write('create_draft_payment', {
    invoiceType: schemaName,
    invoice: name,
    amount,
    exchangeRate: '25100',
    date,
    cashAccount: acc('1111'),
    paymentMethod: 'Cash',
  });
  return post(ENTRY, journalEntry.name as string);
};
const creditNote = async (schemaName: string, name: string) => {
  const note = await write('create_draft_credit_note', {
    invoiceType: schemaName,
    invoice: name,
    date: '2026-12-10',
    returnReason: 'sent back',
  });
  return post(schemaName, note.name as string);
};
const rates = (rate = RATE, currencies = ['USD']) =>
  write('create_draft_revaluation', {
    date: YEAR_END,
    invoices: true,
    rates: currencies.map((currency) => ({ currency, rate })),
  });
const postRates = async (rate = RATE, currencies = ['USD']) =>
  post(ENTRY, (await rates(rate, currencies)).journalEntry.name as string);
const listed = async (): Promise<Any[]> =>
  (
    await read('get_period_close_check', {
      fromDate: '2026-01-01',
      toDate: YEAR_END,
    })
  ).yearEnd.foreignInvoicesNotRevalued as Any[];
/** As the agent is told: only the invoices, at the rates it gives. */
const again439 = async () => {
  const { foreignRatesAgain } = (
    await read('get_period_close_check', {
      fromDate: '2026-01-01',
      toDate: YEAR_END,
    })
  ).yearEnd;
  const out = await write('create_draft_revaluation', {
    date: YEAR_END,
    invoicesOnly: true,
    rates: foreignRatesAgain,
  });
  return { given: foreignRatesAgain as Any[], out };
};
const of = async (name: string) =>
  (await listed()).find((one) => one.name === name);

test('setup: a company in Vietnam that trades in USD and EUR', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Rates Again Co (synthetic)',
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
  for (const currency of ['USD', 'EUR'])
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

interface Case {
  what: string;
  before?: (schemaName: string, name: string) => Promise<string>;
  after?: (schemaName: string, name: string, by: string) => Promise<unknown>;
  /** What the same rates would book, for a sale; absent: not named. */
  gain?: string;
  /** A payment of January stands in the way. */
  later?: true;
}
const whole = (s: string, name: string) => pay(s, name, '1000');
const cancel = (_s: string, _name: string, by: string) => undo(ENTRY, by);
const CASES: Case[] = [
  { what: 'open, nothing after' },
  { what: 'paid, nothing after', before: whole },
  { what: 'paid, cancelled', before: whole, after: cancel, gain: '400000' },
  {
    what: 'half paid, cancelled',
    before: (s, name) => pay(s, name, '500'),
    after: cancel,
    gain: '200000',
  },
  {
    what: 'a credit note, cancelled',
    before: creditNote,
    after: (s, _name, by) => undo(s, by),
    gain: '400000',
  },
  {
    what: 'cancelled, entered again for December',
    before: whole,
    after: async (s, name, by) => {
      await undo(ENTRY, by);
      await pay(s, name, '1000', '2026-12-12');
    },
  },
  {
    what: 'cancelled, entered again for January',
    before: whole,
    after: async (s, name, by) => {
      await undo(ENTRY, by);
      await pay(s, name, '1000', '2027-01-05');
    },
    gain: '400000',
    later: true,
  },
  {
    what: 'paid in December, entered late',
    after: (s, name) => pay(s, name, '1000', '2026-12-20'),
  },
  {
    what: 'parts of December, entered late: a rounding is nothing',
    after: async (s, name) => {
      for (const part of ['333.33', '111.11', '77.77'])
        await pay(s, name, part, '2026-12-20');
    },
  },
  {
    what: 'paid in January',
    after: (s, name) => pay(s, name, '1000', '2027-01-05'),
  },
];

for (const schemaName of [SALE, BILL])
  test(`${schemaName}: named only when the rates would book more`, async (t) => {
    const all: (Case & { name: string; by: string })[] = [];
    for (const one of CASES) {
      const name = await invoice(schemaName);
      const by = one.before ? await one.before(schemaName, name) : '';
      all.push({ ...one, name, by });
    }
    const since = await postRates();
    t.deepEqual(await listed(), [], 'nothing right after the rates');

    let last: unknown;
    for (const { after, name, by } of all)
      last = await after?.(schemaName, name, by);
    const now = await listed();
    for (const { what, name, gain, later } of all) {
      const found = now.find((one) => one.name === name);
      if (!gain) {
        t.equal(found, undefined, `${what}: not named`);
        continue;
      }
      const { changed } = found ?? {};
      t.deepEqual(
        { ...changed, later: changed?.later.length },
        {
          since,
          rate: RATE,
          gain: schemaName === SALE ? gain : `-${gain}`,
          later: later ? 1 : 0,
        },
        `${what}: named, with what is missing`
      );
    }

    // As it says: the payment of January first, then the same rates.
    const [january] = now.flatMap((one) => one.changed.later as string[]);
    await undo(ENTRY, january);
    const again = await rates();
    for (const { what, name, gain } of all) {
      const line = again.lines.find((l: Any) => l.invoice?.name === name);
      const off = Number(line?.difference ?? 0);
      if (gain) t.equal(Math.abs(off), Number(gain), `${what}: they book it`);
      else t.ok(Math.abs(off) <= 2, `${what}: they book nothing (${off})`);
    }
    await post(ENTRY, again.journalEntry.name as string);
    t.deepEqual(await listed(), [], 'and then nothing is named');
    // Its payment of January would stop the other rates below.
    await undo(ENTRY, last as string);
    t.deepEqual(await listed(), [], 'nor without the payment of January');
  });

test('other rates of that day, cancelled', async (t) => {
  const name = await invoice(SALE);
  const first = await postRates();
  await invoice(SALE);
  const second = await postRates();
  await undo(ENTRY, first);
  const { changed } = (await of(name)) ?? {};
  t.equal(changed?.since, second, 'the ones that stand');
  t.equal(changed?.gain, '400000');
  await postRates();
  t.equal(await of(name), undefined, 'made again: not named');
});

test('at other rates of that day: the last ones count', async (t) => {
  const name = await invoice(SALE);
  const paid = await invoice(SALE);
  const by = await pay(SALE, paid, '1000');
  await postRates();
  const last = await postRates('25500');
  t.equal(await of(name), undefined, 'at the last ones');
  await undo(ENTRY, by);
  const { changed } = (await of(paid)) ?? {};
  t.equal(changed?.since, last);
  t.equal(changed?.gain, '500000', 'at 25,500');
  await postRates('25500');
});

test('a payment entered late can leave a rounding', async (t) => {
  const name = await invoice(SALE);
  await postRates('25500.37');
  for (const part of ['333.33', '333.33', '111.11'])
    await pay(SALE, name, part, '2026-12-20');
  // 5,666,948 is left in the books; 222.23 x 25,500.37 is 5,666,947.
  const again = await rates('25500.37');
  const line = again.lines.find((one: Any) => one.invoice?.name === name);
  t.equal(Math.abs(Number(line.difference)), 1, 'the rates would book 1 đồng');
  t.equal(await of(name), undefined, 'which isn’t worth a word');
  await write('discard_draft', {
    schemaName: ENTRY,
    name: again.journalEntry.name,
  });
  await postRates('25500');
});

let onlyInEuro = '';
test('the only invoice in its currency was paid then', async (t) => {
  const name = await invoice(SALE, 'EUR');
  onlyInEuro = name;
  const by = await pay(SALE, name, '1000');
  await invoice(SALE);
  await postRates('25500');
  t.equal(await of(name), undefined);
  await undo(ENTRY, by);
  const found = await of(name);
  t.equal(Number(found?.owed), 1000, 'named: no rate was given for EUR');
  t.notOk('changed' in (found ?? {}), 'so there is no amount to say');
});

test('rates made again after the closing entries', async (t) => {
  const yearEnd = async () =>
    (
      await read('get_period_close_check', {
        fromDate: '2026-01-01',
        toDate: YEAR_END,
      })
    ).yearEnd as Any;
  const starts: string[] = [];
  const close = async () => {
    const { entries } = await write('create_draft_closing_entries', {
      toDate: YEAR_END,
    });
    const names = (entries as Any[]).map((one) => one.journalEntry.name);
    t.notOk('closingLeft' in (await yearEnd()), 'not while they are drafts');
    for (const one of names) await post(ENTRY, one as string);
    const by = (purpose: string) =>
      (entries as Any[]).find((one) => one.purpose === purpose)?.journalEntry
        .name as string;
    starts.unshift(by('yearStart'));
    return by('result');
  };
  const name = await invoice(SALE);
  const by = await pay(SALE, name, '1000');
  t.notOk('closingLeft' in (await yearEnd()), 'not before they are posted');
  await close();
  t.notOk('closingLeft' in (await yearEnd()), 'they took all of it');

  // The payment had an exchange gain of 100,000, which goes too.
  await undo(ENTRY, by);
  t.equal(Number((await yearEnd()).closingLeft), -100000, 'a loss came after');
  await postRates('25500', ['USD', 'EUR']);
  t.equal(Number((await yearEnd()).closingLeft), 900000, 'and the rates');
  const result = await close();
  t.notOk('closingLeft' in (await yearEnd()), 'drafted again: all of it');

  // The one from 911 to 4212: nothing is left on 515 or 635.
  for (const start of starts) if (start) await undo(ENTRY, start);
  await undo(ENTRY, result);
  t.equal(Number((await yearEnd()).closingLeft), 900000, 'still on 911');
  await close();
  t.end();
});

test('one currency was corrected alone, and a bank has its own rate', async (t) => {
  // So no EUR is open while the rate of USD is corrected alone.
  await pay(SALE, onlyInEuro, '1000');
  for (const one of await listed())
    t.notOk(one.changed || one.stillInBooks, 'nothing left before');
  const { account } = await write('create_account', {
    name: 'USD at another bank',
    parentAccount: acc('112'),
    accountNumber: '1129',
    currency: 'USD',
    isGroup: false,
  });
  const bank = account.name as string;
  const deposit = await write('create_draft_journal_entry', {
    date: '2026-12-01',
    lines: [
      {
        account: bank,
        debit: '25000000',
        foreignDebit: '1000',
        exchangeRate: '25000',
      },
      { account: acc('1111'), credit: '25000000' },
    ],
  });
  await post(ENTRY, deposit.name as string);
  const usd = await invoice(SALE);
  const eur = await invoice(SALE, 'EUR');
  const by = await pay(SALE, eur, '1000');
  const rate = (currency: string, value: string) => ({ currency, rate: value });
  const own = async (rows: object[], more: object) => {
    const out = await write('create_draft_revaluation', {
      date: YEAR_END,
      rates: rows,
      ...more,
    });
    await post(ENTRY, out.journalEntry.name as string);
  };
  await own([rate('USD', '25450')], { accounts: [bank] });
  await own([rate('USD', '25400'), rate('EUR', '28000')], {
    invoicesOnly: true,
  });
  await own([rate('USD', '26000')], { invoicesOnly: true });
  await undo(ENTRY, by);
  t.equal((await of(eur))?.changed?.gain, '3000000', 'the EUR invoice');
  t.equal(await of(usd), undefined, 'and not the one in USD');

  const { given, out } = await again439();
  t.deepEqual(
    given,
    [rate('USD', '26000'), rate('EUR', '28000')],
    'each currency at its own last rate'
  );
  t.deepEqual(
    out.lines
      .filter((one: Any) => Number(one.difference))
      .map((one: Any) => [one.invoice?.name, Number(one.difference)]),
    [[eur, 3000000]],
    'nothing on the dollar invoice or the bank'
  );
  await post(ENTRY, out.journalEntry.name as string);
  t.deepEqual(await listed(), []);
  const { foreignAccountsNotRevalued } = (
    await read('get_period_close_check', {
      fromDate: '2026-01-01',
      toDate: YEAR_END,
    })
  ).yearEnd;
  t.equal(foreignAccountsNotRevalued, undefined, 'the bank is at its rate');
  await write('create_draft_revaluation', {
    date: YEAR_END,
    invoicesOnly: true,
    accounts: [bank],
    rates: given,
  }).then(
    () => t.fail('both'),
    (err: Error) => t.ok(/accounts/.test(err.message), err.message)
  );
});

for (const schemaName of [SALE, BILL])
  for (const others of [false, true])
    test(`${schemaName}: paid, and the rates it was paid at are cancelled${
      others ? ', with others after them' : ''
    }`, async (t) => {
      const day = '2026-12-20';
      await invoice(SALE);
      const name = await invoice(schemaName);
      const first = await postRates('26500', ['USD', 'EUR']);
      await pay(schemaName, name, '1000', day);
      if (others) await postRates('26600', ['USD', 'EUR']);
      await undo(ENTRY, first);
      const found = await of(name);
      t.equal(Number(found?.owed), 0, 'named, though it is paid');
      const left = schemaName === SALE ? '-1500000' : '1500000';
      t.equal(found?.stillInBooks, left, 'with what is left');
      const { out } = await again439();
      const line = out.lines.find((one: Any) => one.invoice?.name === name);
      t.equal(Math.abs(Number(line?.difference)), 1500000, 'which they take');
      await post(ENTRY, out.journalEntry.name as string);
      t.equal(await of(name), undefined);
    });

test('paid into an account in dollars: the account is named too', async (t) => {
  const yearEnd = async () =>
    (
      await read('get_period_close_check', {
        fromDate: '2026-01-01',
        toDate: YEAR_END,
      })
    ).yearEnd;
  const one = async (account: string) =>
    ((await yearEnd()).foreignAccountsNotRevalued ?? []).find(
      (x: Any) => x.account === account
    );
  const open = async (name: string, accountNumber: string) =>
    (
      await write('create_account', {
        name,
        parentAccount: acc('112'),
        accountNumber,
        currency: 'USD',
        isGroup: false,
      })
    ).account.name as string;
  const into = async (name: string, cashAccount: string) => {
    const { journalEntry } = await write('create_draft_payment', {
      invoiceType: SALE,
      invoice: name,
      amount: '1000',
      exchangeRate: '25100',
      date: '2026-12-10',
      cashAccount,
      paymentMethod: 'Cash',
    });
    return post(ENTRY, journalEntry.name as string);
  };
  const [usual, other] = [
    await open('Usual', '1126'),
    await open('Two', '1125'),
  ];
  const name = await invoice(SALE);
  const by = await into(name, usual);
  await into(await invoice(SALE), other);
  const at = async (rate: string, more: object) => {
    const out = await write('create_draft_revaluation', {
      date: YEAR_END,
      rates: [
        { currency: 'USD', rate },
        { currency: 'EUR', rate },
      ],
      ...more,
    });
    await post(ENTRY, out.journalEntry.name as string);
    return out;
  };
  await at('25600', { invoices: true, accounts: [usual] });
  await at('25400', { accounts: [other] });
  t.equal(await one(usual), undefined, 'at its rate');
  await undo(ENTRY, by);
  const left = await one(usual);
  t.equal(Number(left?.foreignBalance), 0, 'no dollars');
  t.equal(Number(left?.bookBalance), 500000, 'but what the rates made of them');
  t.deepEqual(left?.ratesAgain, [{ currency: 'USD', rate: '25600' }]);
  t.equal(await one(other), undefined, 'the other bank is as it was');
  const { given, out } = await again439();
  t.equal(
    given.find((x) => x.currency === 'USD')?.rate,
    '25600',
    'the last rate for invoices, not the other bank’s later one'
  );
  await post(ENTRY, out.journalEntry.name as string);
  t.ok(await one(usual), 'the invoices alone leave the account');
  const { lines, journalEntry } = await write('create_draft_revaluation', {
    date: YEAR_END,
    rates: left.ratesAgain,
    accounts: [usual],
  });
  t.deepEqual(
    lines.map((x: Any) => [x.account, Number(x.difference)]),
    [[usual, -500000]]
  );
  await post(ENTRY, journalEntry.name as string);
  t.equal(await one(usual), undefined);
  t.equal(await one(other), undefined);
  t.equal(await of(name), undefined);
});

test('customers and suppliers at different rates: both are given again', async (t) => {
  const [name, bill] = [await invoice(SALE), await invoice(BILL)];
  const by = await pay(SALE, name, '1000');
  await pay(BILL, bill, '400');
  const sides = [
    { currency: 'USD', receivable: '25700', payable: '25800' },
    { currency: 'EUR', receivable: '28100', payable: '28200' },
  ];
  const rows = { date: YEAR_END, invoicesOnly: true, rates: sides };
  const { journalEntry } = await write('create_draft_revaluation', rows);
  await post(ENTRY, journalEntry.name as string);
  await undo(ENTRY, by);
  const { given, out } = await again439();
  t.deepEqual(given, sides);
  t.deepEqual(
    out.lines
      .filter((x: Any) => Number(x.difference))
      .map((x: Any) => [x.invoice?.name, Number(x.difference)]),
    [[name, 700000]],
    'the bill stays at the suppliers’ rate'
  );
  await post(ENTRY, out.journalEntry.name as string);
});

test('an amount that no rates made is not named', async (t) => {
  const { account } = await write('create_account', {
    name: 'By hand',
    parentAccount: acc('112'),
    accountNumber: '1124',
    currency: 'USD',
    isGroup: false,
  });
  const byHand = await write('create_draft_journal_entry', {
    date: '2027-03-01',
    lines: [
      { account: account.name, fxAdjustment: true, debit: '100000' },
      { account: acc('515'), credit: '100000' },
    ],
  });
  await post(ENTRY, byHand.name as string);
  const { yearEnd } = await read('get_period_close_check', {
    fromDate: '2027-01-01',
    toDate: '2027-12-31',
  });
  t.notOk(
    ((yearEnd.foreignAccountsNotRevalued ?? []) as Any[]).some(
      (x) => x.account === account.name
    ),
    'not the account'
  );
  // Pacioli refuses such an entry on an invoice. In a file from elsewhere the
  // stored totals can differ, though rates that stand have the invoice.
  const name = await invoice(SALE);
  await postRates('25900', ['USD', 'EUR']);
  await pay(SALE, name, '1000');
  const total = async (baseGrandTotal: number) => {
    await fyo.db.update(SALE, {
      name,
      baseGrandTotal: fyo.pesa(baseGrandTotal),
    });
    fyo.doc.removeFromCache(SALE, name);
  };
  await total(25100000);
  const book = await foreignInvoicePosition(fyo, SALE, name);
  t.deepEqual([book?.foreign.float, book?.base.float], [0, 100000]);
  t.equal(await of(name), undefined, 'and not the invoice');
  await total(25000000);
});

test('a locked year: nothing is cancelled, and what was before still shows', async (t) => {
  const [before, name] = [await invoice(SALE), await invoice(SALE)];
  const early = await pay(SALE, before, '1000');
  const by = await pay(SALE, name, '1000');
  await invoice(SALE);
  await postRates('25500', ['USD', 'EUR']);
  await undo(ENTRY, early);
  await setPeriodLock(fyo, {
    lockDate: YEAR_END,
    reason: 'the year is filed',
    approverId: 'human-1',
    approverKind: 'human',
  });
  await undo(ENTRY, by).then(
    () => t.fail('cancelled in a locked year'),
    (err: Error) => t.ok(err.message.includes(YEAR_END), err.message)
  );
  t.equal(await of(name), undefined, 'so it isn’t named');
  t.equal((await of(before))?.changed?.gain, '500000', 'the one from before');
  t.end();
});

test('close', async (t) => {
  await fyo.close();
  t.end();
});
