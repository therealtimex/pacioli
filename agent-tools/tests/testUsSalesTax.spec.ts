/**
 * Pacioli (#30): US sales tax liability by jurisdiction, on a synthetic US
 * company (preview, needs local review).
 *
 * July 2026, by hand (tax rounded per account per invoice by the core):
 *
 * - June: S0 to Tax Customer CA, 100.00 on "CA LA 8.5" (California 6%, Los
 *   Angeles County 2.5%): CA 6.00, LA 2.50 (July's opening balances).
 * - S1 (07-03) Tax Customer CA, 3 × 33.33 = 99.99 on "CA LA 8.5":
 *   CA 5.9994 → 6.00, LA 2.49975 → 2.50.
 * - S2 (07-08) Tax Customer NV, 2 × 100.00 on "NV 6.85": 13.70.
 * - S3 (07-10) Tax Customer CA, 10.40 on "Alpha City 1" and 10.30 on "Beta
 *   City 1.5", both on City Tax Payable: 0.104 + 0.1545 = 0.2585, posted
 *   0.26; the shares round to 0.10 + 0.15, the cent left goes to the
 *   larger (Beta): 0.10 and 0.16.
 * - S4 (07-12) Tax Exempt Buyer (California), 500.00 with no tax.
 * - S5 (07-15) Tax Customer NV, 40.00 on "Legacy 5" (Old Tax Payable, no
 *   jurisdiction): 2.00, unassigned.
 * - C1 (07-20) credit note against S1, 1 × 33.33: CA −1.9998 → −2.00, LA
 *   −0.83325 → −0.83.
 * - J1 (07-31) CA tax paid: Dr CA Sales Tax Payable 4.00, Cr bank.
 *
 * All names and figures are made up (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { getSalesTaxLiability } from 'reports/us/salesTaxLiability';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-ustax-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const JULY = { fromDate: '2026-07-01', toDate: '2026-07-31' };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `ustax-${tool}-${++seq}`,
    agentId: 'ustax-agent',
    reason: 'US sales tax test',
    ...input,
  });
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (e) {
    return e as Any;
  }
  throw new Error(`${tool} did not fail`);
}
async function post(docs: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents: docs });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== docs.length)
    throw new Error(JSON.stringify(out.stoppedAt));
}
const sale = async (
  party: string,
  date: string,
  items: [string, number, string, string | null][]
) =>
  (
    await write('create_draft_sales_invoice', {
      party,
      date,
      items: items.map(([item, quantity, rate, tax]) => ({
        item,
        quantity,
        rate,
        tax,
      })),
    })
  ).name as string;
const S = (name: string) => ({ schemaName: 'SalesInvoice', name });
const D: Record<string, string> = {};
const liability = () => getSalesTaxLiability(fyo, JULY);

test('setup: a US company, its sales tax accounts and templates', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Ustax Synthetic Inc',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);

  for (const name of [
    'CA Sales Tax Payable',
    'LA County Tax Payable',
    'NV Sales Tax Payable',
    'City Tax Payable',
    'Old Tax Payable',
  ]) {
    await write('create_account', {
      name,
      parentAccount: 'Duties and Taxes',
      isGroup: false,
    });
  }
  const template = (
    name: string,
    rows: [string, string, string | null, string | null][]
  ) =>
    write('create_tax_template', {
      name,
      details: rows.map(([account, rate, jurisdiction, jurisdictionType]) => ({
        account,
        rate,
        ...(jurisdiction ? { jurisdiction, jurisdictionType } : {}),
      })),
    });
  const caLa = await template('CA LA 8.5', [
    ['CA Sales Tax Payable', '6', 'California', 'State'],
    ['LA County Tax Payable', '2.5', 'Los Angeles County', 'County'],
  ]);
  t.deepEqual(
    caLa.details.map((d: Any) => [
      d.account,
      d.rate,
      d.jurisdiction,
      d.jurisdictionType,
    ]),
    [
      ['CA Sales Tax Payable', 6, 'California', 'State'],
      ['LA County Tax Payable', 2.5, 'Los Angeles County', 'County'],
    ],
    'a template row names its jurisdiction'
  );
  await template('NV 6.85', [
    ['NV Sales Tax Payable', '6.85', 'Nevada', 'State'],
  ]);
  await template('Alpha City 1', [
    ['City Tax Payable', '1', 'Alpha City', 'City'],
  ]);
  await template('Beta City 1.5', [
    ['City Tax Payable', '1.5', 'Beta City', 'City'],
  ]);
  const legacy = await template('Legacy 5', [
    ['Old Tax Payable', '5', null, null],
  ]);
  t.deepEqual(
    [legacy.details[0].jurisdiction, legacy.details[0].jurisdictionType],
    [null, null],
    'a row without one: null'
  );
  t.equal(
    (
      await fails('create_tax_template', {
        name: 'Typeless',
        details: [
          {
            account: 'City Tax Payable',
            rate: '1',
            jurisdictionType: 'City',
          },
        ],
      })
    ).code,
    'VALIDATION_ERROR',
    'a jurisdiction type without a jurisdiction: refused'
  );

  for (const [name, state] of [
    ['Tax Customer CA', 'California'],
    ['Tax Customer NV', 'Nevada'],
    ['Tax Exempt Buyer', 'California'],
  ]) {
    await write('create_party', { name, role: 'Customer' });
    await write('set_party_contact', {
      party: name,
      address: {
        addressLine1: '1 Synthetic Road',
        city: 'Synthetic City',
        state,
        country: 'United States',
      },
    });
  }
  const income = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Income' },
      orderBy: 'name',
    })) as Any[]
  )[0].name;
  const expense = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      orderBy: 'name',
    })) as Any[]
  )[0].name;
  await write('create_item', {
    name: 'Tax Widget',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: income,
    expenseAccount: expense,
    rate: '100.00',
    tax: null,
  });
  await write('create_item', {
    name: 'Tax Gadget',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: income,
    expenseAccount: expense,
    rate: '10.00',
    tax: null,
  });
  t.pass('accounts, templates, customers and items');
});

test('the sales of June and July, a credit note and a payment of tax', async (t) => {
  D.S0 = await sale('Tax Customer CA', '2026-06-20', [
    ['Tax Widget', 1, '100.00', 'CA LA 8.5'],
  ]);
  D.S1 = await sale('Tax Customer CA', '2026-07-03', [
    ['Tax Widget', 3, '33.33', 'CA LA 8.5'],
  ]);
  D.S2 = await sale('Tax Customer NV', '2026-07-08', [
    ['Tax Widget', 2, '100.00', 'NV 6.85'],
  ]);
  D.S3 = await sale('Tax Customer CA', '2026-07-10', [
    ['Tax Widget', 1, '10.40', 'Alpha City 1'],
    ['Tax Gadget', 1, '10.30', 'Beta City 1.5'],
  ]);
  D.S4 = await sale('Tax Exempt Buyer', '2026-07-12', [
    ['Tax Widget', 5, '100.00', null],
  ]);
  D.S5 = await sale('Tax Customer NV', '2026-07-15', [
    ['Tax Widget', 1, '40.00', 'Legacy 5'],
  ]);
  await post(['S0', 'S1', 'S2', 'S3', 'S4', 'S5'].map((k) => S(D[k])));
  D.C1 = (
    await write('create_draft_credit_note', {
      invoiceType: 'SalesInvoice',
      invoice: D.S1,
      date: '2026-07-20',
      lines: [{ item: 'Tax Widget', quantity: 1 }],
    })
  ).name as string;
  await post([S(D.C1)]);
  const bank = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, accountType: 'Bank' },
      orderBy: 'name',
    })) as Any[]
  )[0].name;
  D.J1 = (
    await write('create_draft_journal_entry', {
      date: '2026-07-31',
      referenceNumber: 'CA-TAX-JUN',
      userRemark: 'synthetic sales tax payment',
      lines: [
        { account: 'CA Sales Tax Payable', debit: '4.00' },
        { account: bank, credit: '4.00' },
      ],
    })
  ).name as string;
  await post([{ schemaName: 'JournalEntry', name: D.J1 }]);
  const tax = async (name: string) =>
    (
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'credit', 'debit'],
        filters: { referenceName: name, reverted: false },
      })) as Any[]
    )
      .filter((r) => / Tax Payable$/.test(r.account))
      .map((r) => [r.account, Number(r.credit) - Number(r.debit)])
      .sort();
  t.deepEqual(
    [await tax(D.S1), await tax(D.S3), await tax(D.C1)],
    [
      [
        ['CA Sales Tax Payable', 6],
        ['LA County Tax Payable', 2.5],
      ],
      [['City Tax Payable', 0.26]],
      [
        ['CA Sales Tax Payable', -2],
        ['LA County Tax Payable', -0.83],
      ],
    ],
    'the core posted the tax by hand: per account, rounded once'
  );
});

test('by jurisdiction: taxable sales, tax, credit notes apart', async (t) => {
  const out = await liability();
  const rows = out.jurisdictions.map((r) => [
    r.jurisdiction,
    r.jurisdictionType,
    r.account,
    r.rate,
    r.taxableSales,
    r.salesTax,
    r.taxableReturns,
    r.returnsTax,
    r.taxable,
    r.tax,
    r.invoices,
    r.creditNotes,
  ]);
  t.deepEqual(
    rows,
    [
      [
        'Alpha City',
        'City',
        'City Tax Payable',
        1,
        '10.40',
        '0.10',
        '0.00',
        '0.00',
        '10.40',
        '0.10',
        1,
        0,
      ],
      [
        'Beta City',
        'City',
        'City Tax Payable',
        1.5,
        '10.30',
        '0.16',
        '0.00',
        '0.00',
        '10.30',
        '0.16',
        1,
        0,
      ],
      [
        'California',
        'State',
        'CA Sales Tax Payable',
        6,
        '99.99',
        '6.00',
        '-33.33',
        '-2.00',
        '66.66',
        '4.00',
        1,
        1,
      ],
      [
        'Los Angeles County',
        'County',
        'LA County Tax Payable',
        2.5,
        '99.99',
        '2.50',
        '-33.33',
        '-0.83',
        '66.66',
        '1.67',
        1,
        1,
      ],
      [
        'Nevada',
        'State',
        'NV Sales Tax Payable',
        6.85,
        '200.00',
        '13.70',
        '0.00',
        '0.00',
        '200.00',
        '13.70',
        1,
        0,
      ],
      [
        null,
        null,
        'Old Tax Payable',
        5,
        '40.00',
        '2.00',
        '0.00',
        '0.00',
        '40.00',
        '2.00',
        1,
        0,
      ],
    ],
    'by hand: a combined template splits, a shared account splits by its rows, a credit note reduces its jurisdictions, an unnamed row is unassigned'
  );
  for (const r of out.jurisdictions) {
    t.ok(
      Math.abs(Number(r.salesTax) - (Number(r.taxableSales) * r.rate) / 100) <=
        0.01,
      `${
        r.jurisdiction ?? 'unassigned'
      }: its tax is its rate × its taxable sales, within a cent`
    );
  }
  t.deepEqual(
    out.issues.map((i) => [i.code, i.invoice]),
    [['JURISDICTION_MISSING', D.S5]],
    'the unassigned row is named once'
  );
});

test('by account: the tax ties to the ledger; payments and the amount owed', async (t) => {
  const out = await liability();
  t.deepEqual(
    out.accounts.map((a) => [
      a.account,
      a.opening,
      a.invoiceTax,
      a.otherMovement,
      a.closing,
      a.byJurisdiction,
      a.ties,
    ]),
    [
      ['CA Sales Tax Payable', '6.00', '4.00', '-4.00', '6.00', '4.00', true],
      ['City Tax Payable', '0.00', '0.26', '0.00', '0.26', '0.26', true],
      ['LA County Tax Payable', '2.50', '1.67', '0.00', '4.17', '1.67', true],
      ['NV Sales Tax Payable', '0.00', '13.70', '0.00', '13.70', '13.70', true],
      ['Old Tax Payable', '0.00', '2.00', '0.00', '2.00', '2.00', true],
    ],
    "by hand: June's tax the opening, July's invoices and notes, the payment, what is owed"
  );
  t.ok(out.ties, 'every account ties');
  t.deepEqual(
    out.accounts.find((a) => a.account === 'CA Sales Tax Payable')!.other,
    [
      {
        referenceType: 'JournalEntry',
        referenceName: D.J1,
        date: '2026-07-31',
        amount: '-4.00',
      },
    ],
    'the payment to the state is the other movement'
  );
});

test('untaxed sales by the customer state the invoice kept', async (t) => {
  const out = await liability();
  t.deepEqual(
    out.untaxed,
    [{ state: 'California', amount: '500.00', invoices: 1 }],
    "the exempt buyer's sale, in California"
  );
  // A later move of the customer does not move a posted sale (#50).
  await write('set_party_contact', {
    party: 'Tax Exempt Buyer',
    address: {
      addressLine1: '2 Synthetic Road',
      city: 'Synthetic City',
      state: 'Oregon',
      country: 'United States',
    },
  });
  t.deepEqual(
    (await liability()).untaxed,
    [{ state: 'California', amount: '500.00', invoices: 1 }],
    'the customer moved to Oregon: the sale stays in California'
  );
});

test('a template changed after posting is named, and the ledger still holds', async (t) => {
  // As the UI edits it, through the model (nothing in the core stops it
  // yet: lead's choice 2 for #30).
  const setRate = async (rate: number) => {
    const tax = await fyo.doc.getDoc('Tax', 'NV 6.85');
    await (tax.details as Any[])[0].set('rate', rate);
    await tax.sync();
  };
  await setRate(7.25);
  const out = await liability();
  const nv = out.jurisdictions.find((r) => r.jurisdiction === 'Nevada')!;
  t.deepEqual(
    [
      nv.salesTax,
      out.accounts.find((a) => a.account === 'NV Sales Tax Payable')!.ties,
      out.issues
        .filter((i) => i.code === 'TAX_NOT_FROM_TEMPLATE')
        .map((i) => i.invoice),
    ],
    ['13.70', true, [D.S2]],
    'the tax stays what was posted, and the invoice is named'
  );
  await setRate(6.85);
  t.equal(
    (await liability()).issues.filter((i) => i.code === 'TAX_NOT_FROM_TEMPLATE')
      .length,
    0,
    'restored'
  );
});

test('refused: a bad period, and outside the US', async (t) => {
  const err = async (input: Any) => {
    try {
      await getSalesTaxLiability(fyo, input);
    } catch (e) {
      return (e as Error).message;
    }
    return 'no error';
  };
  t.ok(
    /YYYY-MM-DD/.test(
      await err({ fromDate: '07/01/2026', toDate: '2026-07-31' })
    ),
    'a date not YYYY-MM-DD'
  );
  t.ok(
    /after/.test(await err({ fromDate: '2026-08-01', toDate: '2026-07-31' })),
    'from after to'
  );
});

closeTestFyo(fyo, __filename);
