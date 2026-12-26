/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 319: an invoice with income in advance beside the same invoice on its
 * income account, in two books: what the customer, the VAT and the lists read
 * is the same, and only the income and the account in advance differ.
 * Synthetic (shared rule 9).
 */
import setupInstance from 'setup/setupInstance';
import { resolveSetupWizardOptions } from 'server/core';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { citExemptionCheck } from '../tools/citExemption';
import { Any, closeAll, Company, make } from './vatCompany287';

const SI = 'SalesInvoice';
const DEDUCTS = {
  vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
};
const AUGUST = { fromDate: '2026-08-01', toDate: '2026-08-31' };

/** The same documents; `account` only on the first line. */
async function books(account: string | null) {
  const c = await make('tt133', DEDUCTS);
  await c.write('create_item', {
    name: 'Khác',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: c.acc('5113'),
    expenseAccount: c.acc('6422'),
    tax: null,
  });
  await c.write('create_party', {
    name: 'KH USD',
    role: 'Customer',
    currency: 'USD',
  });
  const kh = await c.doc('Party', 'KH');
  await kh.setAndSync({ relatedParty: 'a' });
  const on = account ? { account } : {};
  const sold = async (more: Any = {}, line: Any = {}) => {
    const { name } = await c.write('create_draft_sales_invoice', {
      party: 'KH',
      date: '2026-08-05',
      items: [
        {
          item: 'Dịch vụ',
          quantity: 2,
          rate: '6000000',
          tax: 'VAT-10-OUT',
          ...on,
          ...line,
        },
        {
          item: 'Khác',
          quantity: 1,
          rate: line.rate ? '40' : '1000000',
          tax: 'VAT-10-OUT',
        },
      ],
      ...more,
    });
    await c.post(SI, name);
    return name as string;
  };
  const first = await sold();
  const back = await c.write('create_draft_credit_note', {
    invoiceType: SI,
    invoice: first,
    date: '2026-08-20',
    returnReason: 'Trả lại',
    lines: [{ item: 'Dịch vụ', quantity: 1 }],
  });
  await c.post(SI, back.name);
  const gone = await sold({ date: '2026-08-06' });
  await c.post(SI, gone, 'cancel');
  const usd = await sold(
    {
      party: 'KH USD',
      receivableAccount: c.acc('131'),
      exchangeRate: '25000',
      date: '2026-08-07',
    },
    { rate: '100' }
  );
  return { c, first, back: back.name as string, gone, usd };
}
const read = async (c: Company, tool: string, input: Any) =>
  JSON.parse(JSON.stringify(await c.read(tool, input)).replace(/Mẫu \d+/g, ''));

test('319: what the same invoice on 511 reads', async (t) => {
  const ahead = await books('3387');
  const plain = await books(null);
  t.deepEqual(
    [ahead.first, ahead.back, ahead.usd],
    [plain.first, plain.back, plain.usd],
    'the same documents'
  );
  for (const [tool, input] of [
    ['get_vat_return', { period: '2026-08' }],
    ['get_vat_invoice_list', { kind: 'sales', ...AUGUST }],
    ['get_sales_vat_check', {}],
    ['get_party_statement', { party: 'KH', ...AUGUST }],
    ['get_party_statement', { party: 'KH USD', ...AUGUST }],
  ] as const)
    t.deepEqual(
      await read(ahead.c, tool, input),
      await read(plain.c, tool, input),
      `${tool} ${JSON.stringify(input)}`
    );

  const [a, p] = [ahead, plain];
  // The related parties' form: its own rows go by the documents, the
  // company's revenue in it by the income statement, so by the months.
  const form = async (c: Company) =>
    read(c, 'get_related_party_transactions', { year: 2026 });
  const [f, g] = [await form(a.c), await form(p.c)];
  const revenue = [f, g].map((x) => Number(x.sectionII.revenue.total));
  t.equal(revenue[1] - revenue[0], 11000000, 'the form’s revenue');
  for (const x of [f, g]) delete x.sectionII;
  t.deepEqual(f, g, 'the form’s transactions');
  // 13,000,000 less 6,000,000 back; the cancelled invoice isn't there.
  t.equal(
    Number(f.rows.find((x: Any) => x.id === '2')?.sold),
    7000000,
    'the related customer’s services, at once'
  );
  // The e-invoice: the same lines, whatever account they are on.
  for (const invoice of [a.first, a.back]) {
    const [x, y] = [
      await read(a.c, 'preview_einvoice', { invoice }),
      await read(p.c, 'preview_einvoice', { invoice }),
    ].map((r) => {
      const { clientRef: _own, ...request } = r.request;
      return request;
    });
    t.deepEqual(x, y, `the e-invoice of ${invoice}`);
    t.ok(JSON.stringify(x).includes('6000000'), 'with its line');
  }
  // The limits of 1 and 3 billion for 2027 read 2026's income statement: they
  // follow the months too.
  const prior = async (c: Company) =>
    Number(
      (await citExemptionCheck({ fyo: c.fyo } as Any, 2027))?.priorYearRevenue
        ?.total
    );
  t.equal((await prior(p.c)) - (await prior(a.c)), 11000000, 'the limits');
  const mine = await a.c.balances('131', '333', '511', '3387');
  const other = await p.c.balances('131', '333', '511', '3387');
  // By hand: 12,000,000 less 6,000,000 back, and 200 USD at 25,000.
  t.deepEqual(
    [mine['3387'], other['3387']],
    [-11000000, 0],
    'the cancelled invoice left nothing'
  );
  t.equal(mine['511'] - other['511'], 11000000, 'and 511 has that less');
  t.deepEqual([mine['131'], mine['333']], [other['131'], other['333']]);
  const income = async (c: Company) =>
    Number((await c.read('get_profit_and_loss', AUGUST)).income.total.total);
  t.equal((await income(p.c)) - (await income(a.c)), 11000000, 'so has profit');
  const trial = await a.c.read('get_trial_balance', AUGUST);
  t.ok(JSON.stringify(trial).includes('3387'), 'the trial balance has it');
});

test('319: months after a credit note, then all of it back', async (t) => {
  const { c, first } = await books('3387');
  await c.write('create_allocation_schedule', {
    code: 'S1',
    kind: 'Deferred Revenue',
    sourceType: SI,
    sourceName: first,
    balanceAccount: '3387',
    targetAccount: '5113',
    months: 12,
  });
  const states = await c.read('get_allocation_schedules', {
    asOf: '2026-08-31',
  });
  t.equal(Number(states.schedules[0].total), 6000000, 'what the note left');
  const aug = await c.write('create_draft_allocations', { month: '2026-08' });
  t.equal(Number(aug.journalEntry.accounts?.[0]?.debit ?? 500000), 500000);
  await c.post('JournalEntry', aug.journalEntry.name);
  const rest = await c.write('create_draft_credit_note', {
    invoiceType: SI,
    invoice: first,
    date: '2026-09-10',
    returnReason: 'Trả lại',
    lines: [{ item: 'Dịch vụ', quantity: 1 }],
  });
  await c.post(SI, rest.name);
  const after = await c.read('get_allocation_schedules', {
    asOf: '2026-09-30',
  });
  t.equal(after.returned?.[0]?.schedule, 'S1', 'the schedule names it');
  t.equal(
    after.unpaidDeferred?.some((x: Any) => x.invoice === first) ?? false,
    false,
    'nothing of it is unpaid income any more'
  );
});

test('319: the company context names the accounts', async (t) => {
  const c = await make('tt133', DEDUCTS);
  const context = await c.read('get_company_context');
  t.deepEqual(context.deferredAccounts, [c.acc('3387')]);
  t.deepEqual(context.prepaidAccounts, [c.acc('242')]);
});

/** An invoice and its credit note in another country; `account` or 511's like. */
async function abroad(country: string, tax: string, ahead: boolean) {
  const fyo = getTestFyo();
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: 'Sample Co',
      bankName: 'Bank',
      country,
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as Any),
    fyo
  );
  let seq = 0;
  const read = async (tool: string, input: Any) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Any) =>
    read(tool, {
      idempotencyKey: `readers-319-${++seq}`,
      agentId: 'agent',
      reason: 'test',
      ...input,
    });
  const leaf = async (filters: Any) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'parentAccount'],
        filters: { ...filters, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string; parentAccount: string }[]
    )[0];
  const payable = await leaf({ accountType: 'Payable' });
  const own = 'Deferred Revenue 319';
  await fyo.doc
    .getNewDoc('Account', {
      name: own,
      rootType: 'Liability',
      parentAccount: payable.parentAccount,
    })
    .sync();
  if (country === 'United States') {
    await fyo.doc
      .getNewDoc('Account', {
        name: 'Sales Tax Payable',
        rootType: 'Liability',
        accountType: 'Tax',
        parentAccount: payable.parentAccount,
      })
      .sync();
    await fyo.doc
      .getNewDoc('Tax', {
        name: tax,
        details: [{ account: 'Sales Tax Payable', rate: 8 }],
      } as Any)
      .sync();
  }
  if (country === 'Singapore')
    await (
      await fyo.doc.getDoc('AccountingSettings')
    ).setAndSync({ gstRegistrationNumber: 'M91234567X' });
  await write('create_party', { name: 'Buyer', role: 'Customer' });
  await write('create_item', {
    name: 'Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: (await leaf({ rootType: 'Income' })).name,
    expenseAccount: (await leaf({ rootType: 'Expense' })).name,
    tax: null,
  });
  const { name } = await write('create_draft_sales_invoice', {
    party: 'Buyer',
    date: '2026-08-05',
    items: [
      {
        item: 'Service',
        quantity: 2,
        rate: '600',
        tax,
        ...(ahead ? { account: own } : {}),
      },
    ],
  });
  const post = async (n: string) =>
    ((await fyo.doc.getDoc(SI, n)) as Any).submit();
  await post(name);
  const back = await write('create_draft_credit_note', {
    invoiceType: SI,
    invoice: name,
    date: '2026-08-20',
    returnReason: 'Returned',
    lines: [{ item: 'Service', quantity: 1 }],
  });
  await post(back.name);
  const held = (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['debit', 'credit'],
      filters: { account: own },
    })) as Any[]
  ).reduce((a, r) => a + Number(r.credit) - Number(r.debit), 0);
  return { fyo, read, held };
}

for (const [country, tax, reports] of [
  [
    'Singapore',
    'SR',
    [
      ['get_gst_f5_return', { period: '2026-08' }],
      ['get_sg_gst_listings', { period: '2026-08' }],
    ],
  ],
  [
    'India',
    'GST-18',
    [
      ['get_gst_register', { kind: 'sales', ...AUGUST }],
      ['get_gstr1', AUGUST],
    ],
  ],
  ['United States', 'Sales tax 8', [['get_sales_tax_liability', AUGUST]]],
] as [string, string, [string, Any][]][])
  test(`319: ${country}, the tax reads the same`, async (t) => {
    const a = await abroad(country, tax, true);
    const p = await abroad(country, tax, false);
    t.deepEqual([a.held, p.held], [600, 0], 'half came back');
    for (const [tool, input] of reports) {
      const [x, y] = [await a.read(tool, input), await p.read(tool, input)];
      // Singapore's box 13 is the revenue in the accounts: it follows the months.
      if (tool === 'get_gst_f5_return') {
        const box = (r: Any, n: number) =>
          r.boxes.find((b: Any) => b.box === n);
        t.equal(
          Number(box(y, 13).exact) - Number(box(x, 13).exact),
          600,
          'box 13 has the months only'
        );
        for (const r of [x, y])
          r.boxes = r.boxes.filter((b: Any) => b.box !== 13);
        t.equal(Number(box(x, 1).exact), 600, 'box 1 has all of it');
        t.deepEqual(x.boxes, y.boxes, tool);
      } else t.deepEqual(x, y, tool);
      t.ok(/600/.test(JSON.stringify(x)), `${tool} has the sale`);
    }
    await a.fyo.close();
    await p.fyo.close();
  });

test('close', closeAll);
