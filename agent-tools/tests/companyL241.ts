/**
 * Issue 241: company L (Singapore, SGD, calendar year), spec 06's 6.1, by
 * the core's own documents, shared by the brief's spec and the lender
 * pack's. What it holds is told in testOwnerBrief241.spec.ts's header.
 * All names and figures are made up (rule 9).
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export const AS_OF = '2026-12-31';
export const BANK = 'Bank D Current Account';

/** A tool's answer, as a spec reads it (loosely typed on purpose). */
export const read = async (
  fyo: Fyo,
  tool: string,
  input: Record<string, unknown>
): Promise<Any> =>
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return
  (await invokeAgentTool(fyo, tool, input)).result as Any;
let seq = 0;
export const write = (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  read(fyo, tool, {
    idempotencyKey: `brief241-${tool}-${++seq}`,
    agentId: 'brief-agent',
    reason: 'issue 241 fixture',
    ...input,
  });

/** A pack's line by id (a spec reads its fields loosely). */
export const line = (pack: { lines: { id: string }[] }, id: string): Any => {
  const l = pack.lines.find((x) => x.id === id);
  if (!l) throw new Error(`no line ${id}`);
  return l as Any;
};

/* ------------------------------------------------------------------ */
/* Building the books                                                  */
/* ------------------------------------------------------------------ */

async function submitted(
  fyo: Fyo,
  schema: string,
  values: DocValueMap,
  items?: DocValueMap[]
) {
  const doc = fyo.doc.getNewDoc(schema, values);
  for (const i of items ?? []) await doc.append('items', i);
  await doc.sync();
  await doc.submit();
  return doc.name!;
}

type L = [account: string, debit: number | string, credit: number | string];
export async function je(
  fyo: Fyo,
  date: string,
  lines: L[],
  entryType = 'Journal Entry'
) {
  const doc = fyo.doc.getNewDoc('JournalEntry', {
    entryType,
    date: dateFromISO(date),
    userRemark: 'synthetic',
  });
  for (const [account, debit, credit] of lines)
    await doc.append('accounts', {
      account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    });
  await doc.sync();
  await doc.submit();
  return doc.name!;
}

export const sale = (
  fyo: Fyo,
  party: string,
  date: string,
  due: string,
  amount: number
) =>
  submitted(
    fyo,
    'SalesInvoice',
    { party, date: dateFromISO(date), dueDate: dateFromISO(due) },
    [{ item: 'Lantern Service', quantity: 1, rate: fyo.pesa(amount) }]
  );

export const bill = (
  fyo: Fyo,
  party: string,
  date: string,
  due: string,
  amount: number
) =>
  submitted(
    fyo,
    'PurchaseInvoice',
    { party, date: dateFromISO(date), dueDate: dateFromISO(due) },
    [{ item: 'Lantern Service', quantity: 1, rate: fyo.pesa(amount) }]
  );

export async function receive(
  fyo: Fyo,
  party: string,
  date: string,
  invoice: string,
  amount: number
) {
  const doc = fyo.doc.getNewDoc('Payment', {
    party,
    date: dateFromISO(date),
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: 'Debtors',
    paymentAccount: BANK,
    amount: fyo.pesa(amount),
  });
  await doc.append('for', {
    referenceType: 'SalesInvoice',
    referenceName: invoice,
    amount: fyo.pesa(amount),
  });
  await doc.sync();
  await doc.submit();
}

export async function template(
  fyo: Fyo,
  name: string,
  documentType: string,
  body: Record<string, unknown>,
  startDate: string,
  interval = 1
) {
  await fyo.doc
    .getNewDoc('RecurringTemplate', {
      name,
      documentType,
      body: JSON.stringify(body),
      frequency: 'monthly',
      interval,
      startDate: dateFromISO(startDate),
      dayOfMonth: Number(startDate.slice(8)),
    })
    .sync();
}

export async function party(
  fyo: Fyo,
  name: string,
  role: 'Customer' | 'Supplier',
  extra: DocValueMap = {}
) {
  await fyo.doc
    .getNewDoc('Party', {
      name,
      role,
      defaultAccount: role === 'Customer' ? 'Debtors' : 'Creditors',
      ...extra,
    })
    .sync();
}

export const opened: Fyo[] = [];

export async function companyL(
  opts: { dividend?: boolean } = {}
): Promise<Fyo> {
  const fyo = getTestFyo();
  opened.push(fyo);
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: opts.dividend
      ? 'Sample Lantern Two Pte. Ltd.'
      : 'Sample Lantern Pte. Ltd.',
    bankName: BANK,
    country: 'Singapore',
    fiscalYearStart: '2026-01-01',
  } as Parameters<typeof resolveSetupWizardOptions>[1]);
  await setupInstance(':memory:', options, fyo);
  // Issue 243 piece 2: L was set up before Singapore's Cost of Sales had
  // the type Cost of Goods Sold, as the pack tests' figures (DIO and the
  // cycle refused, NO_COST_OF_SALES) were recorded with; a company set up
  // now has it typed (testCostOfSales243).
  await fyo.db.update('Account', { name: 'Cost of Sales', accountType: null });
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Income Tax',
      parentAccount: 'Tax Expenses',
      rootType: 'Expense',
      accountType: 'Tax',
      isGroup: false,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Lantern Service',
      rate: fyo.pesa(1),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales Income',
      expenseAccount: 'Cost of Sales',
    })
    .sync();
  for (const c of ['Customer C1', 'Customer C2', 'Customer C3', 'Customer O'])
    await party(fyo, c, 'Customer');
  await party(fyo, 'Retainer Client R', 'Customer', { paymentTermDays: 14 });
  for (const s of ['Supplier P', 'Supplier S9', 'Supplier Q'])
    await party(fyo, s, 'Supplier');

  await je(
    fyo,
    '2026-01-01',
    [
      [BANK, 63565, 0],
      ['Debtors', 220000, 0],
      ['Stock in Hand', 150000, 0],
      ['Prepayments', 18000, 0],
      ['Plant and Machinery', 800000, 0],
      ['AccDep-Plant and Machinery', 0, 200000],
      ['Creditors', 0, 105000],
      ['Accr-Sundry', 0, 7000],
      ['Accr-CPF', 0, 9250],
      ['GST-Output', 0, 28800],
      ['Income Tax Payable', 0, 12000],
      ['Secured Loans', 0, 120000],
      ['Loans-Non Current', 0, 480000],
      ['Share Capital', 0, 100000],
      ['Retained Earnings', 0, 189515],
    ],
    'Opening Entry'
  );
  // The opening items, settled.
  await je(fyo, '2026-01-20', [
    [BANK, 220000, 0],
    ['Debtors', 0, 220000],
  ]);
  await je(fyo, '2026-01-20', [
    ['Accr-Sundry', 7000, 0],
    [BANK, 0, 7000],
  ]);
  await je(fyo, '2026-01-14', [
    ['Accr-CPF', 9250, 0],
    [BANK, 0, 9250],
  ]);
  await je(fyo, '2026-01-31', [
    ['GST-Output', 28800, 0],
    [BANK, 0, 28800],
  ]);
  await je(fyo, '2026-08-20', [
    ['Creditors', 105000, 0],
    [BANK, 0, 105000],
  ]);
  await je(fyo, '2026-09-25', [
    ['Income Tax Payable', 12000, 0],
    [BANK, 0, 12000],
  ]);
  // Payroll and rent.
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    await je(fyo, `2026-${mm}-01`, [
      ['Rental-Premises', 8000, 0],
      [BANK, 0, 8000],
    ]);
    await je(fyo, `2026-${mm}-25`, [
      ['Salary-Non Executive-Full Time', 25000, 0],
      ['CPF', 4250, 0],
      [BANK, 0, 20000],
      ['Accr-CPF', 0, 9250],
    ]);
    if (m >= 2)
      await je(fyo, `2026-${mm}-14`, [
        ['Accr-CPF', 9250, 0],
        [BANK, 0, 9250],
      ]);
  }
  // Bank D's loan.
  for (const m of ['02', '05', '08', '11'])
    await je(fyo, `2026-${m}-15`, [
      ['Secured Loans', 30000, 0],
      ['Interest on Loan', 9000, 0],
      [BANK, 0, 39000],
    ]);
  await je(fyo, '2026-12-31', [
    ['Loans-Non Current', 120000, 0],
    ['Secured Loans', 0, 120000],
  ]);
  // Other expenses.
  await je(fyo, '2026-06-30', [
    ['General Expenses', 18000, 0],
    ['Prepayments', 0, 18000],
  ]);
  await je(fyo, '2026-05-20', [
    ['General Expenses', 16678, 0],
    [BANK, 0, 16678],
  ]);
  await je(fyo, '2026-11-25', [
    ['General Expenses', 10322, 0],
    [BANK, 0, 10322],
  ]);
  await je(fyo, '2026-12-20', [
    ['Prepayments', 20000, 0],
    [BANK, 0, 20000],
  ]);
  await je(fyo, '2026-12-31', [
    ['General Expenses', 8000, 0],
    ['Accr-Sundry', 0, 8000],
  ]);
  await je(fyo, '2026-12-31', [
    ['Dep-Plant & Machinery', 100000, 0],
    ['AccDep-Plant and Machinery', 0, 100000],
  ]);
  await je(fyo, '2026-12-31', [
    ['Income Tax', 13515, 0],
    ['Income Tax Payable', 0, 13515],
  ]);
  await je(fyo, '2026-12-31', [
    ['Stock in Hand', 10000, 0],
    ['Cost of Sales', 0, 10000],
  ]);
  // Cash sales and purchases with GST, by quarter; each net paid next month.
  const quarters: [string, number, number, string | null][] = [
    ['02', 370000, 294089, '2026-04-28'],
    ['05', 370000, 294088, '2026-07-28'],
    ['08', 370000, 144000, '2026-10-28'],
    ['11', 560000, 210000, null],
  ];
  for (const [mid, sales, purchases, paidOn] of quarters) {
    // Cents, exactly: 9% of a whole amount has at most two places.
    const c = (x: number, pct: number) => ((x * pct) / 100).toFixed(2);
    const out = c(sales, 9);
    const inp = c(purchases, 9);
    await je(fyo, `2026-${mid}-15`, [
      [BANK, c(sales, 109), 0],
      ['Sales Income', 0, sales],
      ['GST-Output', 0, out],
    ]);
    await je(fyo, `2026-${mid}-15`, [
      ['Cost of Sales', purchases, 0],
      ['GST-Input', inp, 0],
      [BANK, 0, c(purchases, 109)],
    ]);
    const end = `2026-${String(Number(mid) + 1).padStart(2, '0')}-28`;
    await je(fyo, end, [
      ['GST-Output', inp, 0],
      ['GST-Input', 0, inp],
    ]);
    if (paidOn) {
      const net =
        (Math.round(Number(out) * 100) - Math.round(Number(inp) * 100)) / 100;
      await je(fyo, paidOn, [
        ['GST-Output', net.toFixed(2), 0],
        [BANK, 0, net.toFixed(2)],
      ]);
    }
  }
  await je(fyo, '2026-11-20', [
    ['Cost of Sales', 150088, 0],
    [BANK, 0, 150088],
  ]);
  // How C1, C2 and C3 pay: three invoices each, paid 0, 20 and 10 days late.
  const history: [string, number, number][] = [
    ['Customer C1', 1, 0],
    ['Customer C2', 5, 20],
    ['Customer C3', 10, 10],
  ];
  for (const [c, day, late] of history)
    for (const m of [6, 7, 8]) {
      const date = `2026-0${m}-${String(day).padStart(2, '0')}`;
      const due = addDays(date, 30);
      const inv = await sale(fyo, c, date, due, 10000);
      await receive(fyo, c, addDays(due, late), inv, 10000);
    }
  // Open at 12-31.
  await sale(fyo, 'Customer C1', '2026-11-09', '2026-12-09', 40000);
  await sale(fyo, 'Customer C2', '2026-11-21', '2026-12-21', 25000);
  await sale(fyo, 'Customer C3', '2026-12-06', '2027-01-05', 18000);
  await sale(fyo, 'Customer O', '2026-12-11', '2027-02-10', 34100);
  await sale(fyo, 'Customer O', '2026-12-27', '2027-02-26', 60000);
  await sale(fyo, 'Customer O', '2026-12-10', '2027-03-10', 40000);
  await sale(fyo, 'Customer O', '2026-12-10', '2027-04-09', 22900);
  await bill(fyo, 'Supplier P', '2026-12-16', '2027-01-15', 60000);
  await bill(fyo, 'Supplier P', '2026-12-13', '2027-02-12', 50000);
  await bill(fyo, 'Supplier S9', '2026-12-12', '2027-04-15', 3270);
  await bill(fyo, 'Supplier S9', '2026-12-15', '2027-04-15', 3270);
  await bill(fyo, 'Supplier P', '2026-12-20', '2027-04-15', 1195);
  // Three draft bills waiting for approval (in no figure).
  for (const amount of [1200, 2400, 3600]) {
    const doc = fyo.doc.getNewDoc('PurchaseInvoice', {
      party: 'Supplier Q',
      date: dateFromISO('2026-12-30'),
    });
    await doc.append('items', {
      item: 'Lantern Service',
      quantity: 1,
      rate: fyo.pesa(amount),
    });
    await doc.sync();
    await write(fyo, 'request_approval', {
      schemaName: 'PurchaseInvoice',
      name: doc.name,
    });
  }
  // What drives the forecast from 2027.
  await template(
    fyo,
    'Rent',
    'JournalEntry',
    {
      lines: [
        { account: 'Rental-Premises', debit: '8000.00' },
        { account: BANK, credit: '8000.00' },
      ],
    },
    '2027-01-01'
  );
  await template(
    fyo,
    'CPF',
    'JournalEntry',
    {
      lines: [
        { account: 'Accr-CPF', debit: '9250.00' },
        { account: BANK, credit: '9250.00' },
      ],
    },
    '2027-01-14'
  );
  await template(
    fyo,
    'Net wages',
    'JournalEntry',
    {
      lines: [
        { account: 'Salary-Non Executive-Full Time', debit: '25000.00' },
        { account: 'CPF', debit: '4250.00' },
        { account: BANK, credit: '20000.00' },
        { account: 'Accr-CPF', credit: '9250.00' },
      ],
    },
    '2027-01-25'
  );
  await template(
    fyo,
    'Bank D repayment',
    'JournalEntry',
    {
      lines: [
        { account: 'Secured Loans', debit: '30000.00' },
        { account: 'Interest on Loan', debit: '7000.00' },
        { account: BANK, credit: '37000.00' },
      ],
    },
    '2027-02-15',
    3
  );
  await template(
    fyo,
    'Retainer',
    'SalesInvoice',
    {
      party: 'Retainer Client R',
      items: [
        { item: 'Lantern Service', quantity: 1, rate: '32700.00', tax: null },
      ],
    },
    '2027-01-01'
  );
  // The 2026 budget (6.1), approved by the owner and in force: revenue
  // 2,100,000, spread evenly over the months (round 3's board summary).
  await write(fyo, 'set_budget', {
    name: 'Plan 2026',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    annual: [{ account: 'Sales Income', amount: '2100000' }],
  });
  const asked = (await write(fyo, 'request_approval', {
    schemaName: 'Budget',
    name: 'Plan 2026',
  })) as { approval: { id: string | number } };
  const token = 'lantern-241-approver-token-0123456789';
  const before = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = token;
  try {
    await decideApproval(
      fyo,
      String(asked.approval.id),
      {
        decision: 'approve',
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'the 2026 plan (synthetic)',
      },
      token
    );
  } finally {
    if (before === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = before;
  }
  if (opts.dividend)
    await je(fyo, '2026-12-31', [
      ['Retained Earnings', 110000, 0],
      [BANK, 0, 110000],
    ]);
  return fyo;
}

export function addDays(iso: string, days: number) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

/** Counts of every table (check 12). */
export async function counts(fyo: Fyo) {
  const out: Record<string, number> = {};
  for (const [name, schema] of Object.entries(fyo.schemaMap)) {
    if (!schema || schema.isSingle || schema.isAbstract) continue;
    try {
      out[name] = (
        (await fyo.db.getAllRaw(name, { fields: ['name'] })) as unknown[]
      ).length;
    } catch {
      continue;
    }
  }
  return out;
}

export async function inZone<T>(
  zone: string,
  fn: () => Promise<T>
): Promise<T> {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    return await fn();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}
