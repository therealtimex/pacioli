/**
 * Issue 263 (task wo1; the lead's condition 2 on the half-đồng case): no
 * tool, page or import leaves a new invoice owing, or a new payment holding,
 * an amount finer than its currency. Only an older file has one. In VND and
 * JPY (no decimals) and USD (2). Synthetic companies (rule 9).
 */
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { inexactAt } from 'models/baseModels/Payment/moneyPrecision';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-finer-than-currency-263';
const opened: Fyo[] = [];

for (const [country, currency, decimals, half, whole] of [
  ['Vietnam', 'VND', 0, '1000000.5', '1000000'],
  ['Japan', 'JPY', 0, '1000000.5', '1000000'],
  ['United States', 'USD', 2, '100.1250', '100.12'],
] as [string, string, number, string, string][]) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  opened.push(fyo);
  let seq = 0;
  const tool = async (name: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(fyo, name, {
        idempotencyKey: `finer-${currency}-${name}-${++seq}`,
        agentId: 'finer-agent',
        reason: 'issue 263 test (synthetic)',
        ...input,
      })
    ).result as Any;
  const refusal = async (name: string, input: Record<string, unknown>) => {
    try {
      await tool(name, input);
    } catch (e) {
      const x = e as Any;
      return JSON.stringify([x.code, x.message, x.details?.issues]);
    }
    return '(taken)';
  };
  const leaf = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    )[0].name;
  const post = async (documents: { schemaName: string; name: string }[]) => {
    const { batch } = await tool('request_batch_approval', { documents });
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
    const out = await tool('submit_batch', { batchId: batch.id });
    if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
  };
  /** Every stored amount an approval or a payment can start from. */
  const finer = async () => {
    const bad: string[] = [];
    const look = (where: string, r: Any, fields: string[]) => {
      for (const f of fields)
        if (r[f] != null && inexactAt(String(r[f]), decimals))
          bad.push(`${where} ${f} ${r[f]}`);
    };
    for (const s of ['SalesInvoice', 'PurchaseInvoice'])
      for (const r of (await fyo.db.getAllRaw(s, {
        fields: ['name', 'baseGrandTotal', 'outstandingAmount'],
      })) as Any[])
        look(r.name, r, ['baseGrandTotal', 'outstandingAmount']);
    for (const r of (await fyo.db.getAllRaw('Payment', {
      fields: ['name', 'amount', 'writeoff'],
    })) as Any[])
      look(r.name, r, ['amount', 'writeoff']);
    for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['referenceName', 'debit', 'credit'],
    })) as Any[])
      look(`ledger ${r.referenceName}`, r, ['debit', 'credit']);
    return bad;
  };
  let cash = '';
  let receivable = '';
  let income = '';

  test(`${currency}: setup`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        country,
        currency,
        companyName: `Sample ${currency} (synthetic)`,
        bankName: 'Sample Bank',
        fiscalYearStart: '2026-01-01',
        fiscalYearEnd: '2026-12-31',
      } as Any),
      fyo
    );
    cash = await leaf({ accountType: 'Cash' });
    receivable = await leaf({ accountType: 'Receivable' });
    income = await leaf({ rootType: 'Income' });
    await tool('update_accounting_settings', {
      writeOffAccount: await leaf({ rootType: 'Expense' }),
      enablePartialPayment: true,
    });
    await tool('create_party', { name: 'Cust', role: 'Customer' });
    await tool('create_party', { name: 'Supp', role: 'Supplier' });
    await tool('create_item', {
      name: 'Thing',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: income,
      expenseAccount: await leaf({ rootType: 'Expense' }),
      tax: null,
    });
    t.equal(
      (await fyo.getValue('SystemSettings', 'currency')) as string,
      currency
    );
  });

  test(`${currency}: invoices typed, imported and made on a page owe whole units`, async (t) => {
    const drafts: { schemaName: string; name: string }[] = [];
    for (const schemaName of ['SalesInvoice', 'PurchaseInvoice']) {
      const sales = schemaName === 'SalesInvoice';
      const party = sales ? 'Cust' : 'Supp';
      const typed = await tool(
        sales ? 'create_draft_sales_invoice' : 'create_draft_purchase_invoice',
        {
          party,
          date: '2026-03-01',
          items: [{ item: 'Thing', quantity: 1, rate: half, tax: null }],
        }
      );
      drafts.push({ schemaName, name: typed.name });
      await tool('set_csv_mapping', {
        name: `Old ${schemaName}`,
        documentType: schemaName,
        fields: [
          { field: 'invoice', column: 'No' },
          { field: 'party', constant: party },
          { field: 'date', column: 'Date' },
          { field: 'item', column: 'Item' },
          { field: 'quantity', column: 'Qty' },
          { field: 'rate', column: 'Rate' },
          { field: 'tax', constant: '' },
        ],
      });
      const csv = await tool('import_csv', {
        mapping: `Old ${schemaName}`,
        content: `No,Date,Item,Qty,Rate\nA-1,2026-03-10,Thing,1,${half}`,
      });
      drafts.push({ schemaName, name: csv.drafts[0].name });
      const page = fyo.doc.getNewDoc(schemaName, {
        party,
        date: new Date('2026-03-11'),
        items: [{ item: 'Thing', quantity: 3, rate: fyo.pesa(half) }],
      }) as Any;
      await page.runFormulas();
      await page.sync();
      drafts.push({ schemaName, name: page.name });
    }
    await post(drafts);
    t.equal(drafts.length, 6, 'six invoices posted');
    t.deepEqual(await finer(), [], 'nothing finer stored');
  });

  test(`${currency}: a journal line or a payment finer than the currency is refused`, async (t) => {
    const inv = await tool('create_draft_sales_invoice', {
      party: 'Cust',
      date: '2026-03-01',
      items: [{ item: 'Thing', quantity: 3, rate: whole, tax: null }],
    });
    await post([{ schemaName: 'SalesInvoice', name: inv.name }]);
    const lines = [
      { account: cash, debit: half },
      {
        account: receivable,
        credit: half,
        party: 'Cust',
        against: { schemaName: 'SalesInvoice', name: inv.name },
      },
    ];
    t.match(
      await refusal('create_draft_journal_entry', {
        date: '2026-03-05',
        lines,
      }),
      /decimals/,
      'a journal settling part of the invoice'
    );
    t.match(
      await refusal('create_draft_payment', {
        invoiceType: 'SalesInvoice',
        invoice: inv.name,
        date: '2026-03-05',
        amount: half,
        cashAccount: cash,
        paymentMethod: 'Cash',
      }),
      /AMOUNT_TOO_PRECISE/,
      'an amount'
    );
    t.match(
      await refusal('create_draft_payment', {
        invoiceType: 'SalesInvoice',
        invoice: inv.name,
        date: '2026-03-05',
        amount: whole,
        writeoff: decimals ? '0.125' : '0.5',
        cashAccount: cash,
        paymentMethod: 'Cash',
      }),
      /WRITE_OFF_TOO_PRECISE/,
      'a write-off'
    );
    // Money on account, then set against part of the invoice.
    const onAccount = await tool('create_draft_journal_entry', {
      date: '2026-03-05',
      lines: [
        { account: cash, debit: whole },
        { account: receivable, credit: whole, party: 'Cust' },
      ],
    });
    await post([{ schemaName: 'JournalEntry', name: onAccount.name }]);
    t.match(
      await refusal('create_draft_settlement', {
        party: 'Cust',
        date: '2026-03-06',
        invoices: [
          {
            schemaName: 'SalesInvoice',
            name: inv.name,
            amount: decimals ? '10.1250' : '1000.5',
          },
        ],
      }),
      /AMOUNT_TOO_PRECISE.*invoices\[0\]\.amount|invoices\[0\]\.amount.*AMOUNT_TOO_PRECISE/,
      'a settlement from the amount on account (issue 275)'
    );
    t.deepEqual(await finer(), [], 'nothing finer stored');
  });

  test(`${currency}: an invoice left with a fraction of a unit is finished to exactly zero (issue 275)`, async (t) => {
    const inv = await tool('create_draft_sales_invoice', {
      party: 'Cust',
      date: '2026-03-01',
      items: [{ item: 'Thing', quantity: 3, rate: whole, tax: null }],
    });
    await post([{ schemaName: 'SalesInvoice', name: inv.name }]);
    const on = await tool('create_draft_journal_entry', {
      date: '2026-03-05',
      lines: [
        { account: cash, debit: '5000000' },
        { account: receivable, credit: '5000000', party: 'Cust' },
      ],
    });
    await post([{ schemaName: 'JournalEntry', name: on.name }]);
    // As a settlement posted before issue 275 left it: written past the
    // tools, which the core still takes (its own check is a follow-up).
    const je = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: new Date('2026-03-07'),
      accounts: [
        {
          account: receivable,
          debit: fyo.pesa(half),
          credit: fyo.pesa(0),
          party: 'Cust',
        },
        {
          account: receivable,
          debit: fyo.pesa(0),
          credit: fyo.pesa(half),
          party: 'Cust',
          referenceType: 'SalesInvoice',
          referenceName: inv.name,
        },
      ],
    } as Any);
    await je.sync();
    await post([{ schemaName: 'JournalEntry', name: je.name! }]);
    const owed = async () =>
      String(
        (
          (await fyo.db.getAllRaw('SalesInvoice', {
            fields: ['outstandingAmount'],
            filters: { name: inv.name },
          })) as Any[]
        )[0].outstandingAmount
      );
    const left = await owed();
    t.ok(inexactAt(left, decimals), `it owes ${left}`);
    const settle = (amount?: string) => ({
      party: 'Cust',
      date: '2026-03-08',
      invoices: [
        {
          schemaName: 'SalesInvoice',
          name: inv.name,
          ...(amount ? { amount } : {}),
        },
      ],
    });
    t.match(
      await refusal(
        'create_draft_settlement',
        settle(decimals ? '10.1250' : '1000.5')
      ),
      /AMOUNT_TOO_PRECISE/,
      'another finer amount against it is still refused'
    );
    const last = await tool(
      'create_draft_settlement',
      settle(left.replace(/0+$/, '0'))
    );
    await post([{ schemaName: 'JournalEntry', name: last.name }]);
    t.equal(Number(await owed()), 0, 'exactly what it owes: settled to zero');
  });
}

test('teardown', async () => {
  for (const f of opened) await f.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
});
