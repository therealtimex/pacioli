/**
 * Issue 263 (task wo1; the lead's terms of 2026-12-22): a batch whose totals
 * are a unit apart says so without the page's red stop only when the server
 * has proved that payments' rounding is all of it (`roundedApart`): from
 * the exact amounts, to the unit, payments with a write-off only, each
 * document judged by itself. Anything else keeps `balanced: false` alone,
 * and the stop. Nothing signed changes. VND, JPY and USD; synthetic (rule 9).
 */
import type { Fyo } from 'fyo';
import { Payment } from 'models/baseModels/Payment/Payment';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import {
  batchRoundedApart,
  decideBatch,
  getBatchItems,
  summarizeBatch,
} from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { postingOf } from '../postingPreview';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-batch-rounded-apart-263';
const opened: Fyo[] = [];

for (const [country, currency, half, whole, writeoff, unit] of [
  ['Vietnam', 'VND', '1000000.5', '1000000', '1', '1.00'],
  ['Japan', 'JPY', '1000000.5', '1000000', '1', '1.00'],
  ['United States', 'USD', '100.1250', '100.12', '0.77', '0.01'],
] as [string, string, string, string, string, string][]) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  opened.push(fyo);
  let seq = 0;
  const tool = async (name: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(fyo, name, {
        idempotencyKey: `apart-${currency}-${name}-${++seq}`,
        agentId: 'apart-agent',
        reason: 'issue 263 test (synthetic)',
        ...input,
      })
    ).result as Any;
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

  test(`${currency}: a batch ${unit} apart by a payment's rounding is explained; anything else isn't`, async (t) => {
    const inv = await tool('create_draft_sales_invoice', {
      party: 'Cust',
      date: '2026-03-01',
      items: [{ item: 'Thing', quantity: 3, rate: whole, tax: null }],
    });
    await post([{ schemaName: 'SalesInvoice', name: inv.name }]);
    // It is left owing a fraction of a unit: written past the tools.
    const je = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: new Date('2026-03-02'),
      accounts: [
        { account: cash, debit: fyo.pesa(half), credit: fyo.pesa(0) },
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
    // Four decimals: "200.235" as text is asked about (#471).
    const amount = Number(
      (
        (await fyo.db.getAllRaw('SalesInvoice', {
          fields: ['outstandingAmount'],
          filters: { name: inv.name },
        })) as Any[]
      )[0].outstandingAmount
    ).toFixed(4);
    const pay = await tool('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: inv.name,
      date: '2026-03-05',
      amount,
      writeoff,
      cashAccount: cash,
      paymentMethod: 'Cash',
    });
    const other = await tool('create_draft_journal_entry', {
      date: '2026-03-05',
      lines: [
        { account: cash, debit: whole },
        { account: income, credit: whole },
      ],
    });
    const { batch } = await tool('request_batch_approval', {
      documents: [
        { schemaName: 'Payment', name: pay.payment.name },
        { schemaName: 'JournalEntry', name: other.name },
      ],
    });
    const shown = async () => {
      const x = (
        await invokeAgentTool(fyo, 'get_batch_approval', { id: batch.id })
      ).result as Any;
      return (x.batch ?? x) as Any;
    };
    const view = await shown();
    t.equal(view.summary.balanced, false, 'balanced stays false');
    t.notOk('roundedApart' in view.summary, 'the summary is as it was');
    t.deepEqual(
      view.roundedApart,
      { difference: `-${unit}` },
      `explained: ${unit}, the whole difference`
    );

    const items = await getBatchItems(fyo, batch.id);
    const explained = (list: Any[]) =>
      batchRoundedApart(fyo, list, summarizeBatch(list));
    const [payment, journal] = items as Any[];
    t.deepEqual(
      await explained(items),
      { difference: `-${unit}` },
      'the same from the stored items'
    );
    /** An item with one row moved by `by` units more on a side. */
    const off = (item: Any, side: 'debit' | 'credit', by = 1) => {
      const posting = item.posting.map((l: Any) => ({ ...l }));
      const row = posting.find((l: Any) => Number(l[side]) > 0);
      row[side] = (Number(row[side]) + by * Number(unit)).toFixed(2);
      return { ...item, posting };
    };
    const red = async (what: string, list: Any[]) => {
      t.equal(summarizeBatch(list).balanced, false, `${what}: not balanced`);
      t.equal(await explained(list), null, `${what}: not explained`);
    };
    await red('a second document one unit out', [
      payment,
      off(journal, 'credit'),
    ]);
    await red('two others that cancel each other out', [
      payment,
      off(journal, 'debit'),
      off({ ...journal, id: 'x' }, 'credit'),
    ]);
    await red('the payment one unit more than its rounding', [
      off(payment, 'credit'),
      journal,
    ]);
    await red('only another document out', [off(journal, 'debit')]);
    await red('the same rows under another type', [
      { ...payment, schemaName: 'JournalEntry' },
    ]);
    await red('a payment that is gone', [{ ...payment, name: 'PAY-NONE' }]);
    t.equal(
      await batchRoundedApart(
        fyo,
        [payment, { ...journal, posting: null }] as Any,
        summarizeBatch(items)
      ),
      null,
      'a document with no stored posting: not explained'
    );
    t.equal(
      await batchRoundedApart(
        fyo,
        items,
        summarizeBatch([payment, off(journal, 'credit')])
      ),
      null,
      'totals further apart than the payments prove: not explained'
    );
    t.equal(await explained([journal]), null, 'a balanced batch: nothing');
    // The signed rows are what it posts now, but its exact rows don't
    // balance either: not rounding.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const build = Payment.prototype.buildPosting;
    Payment.prototype.buildPosting = async function (this: Payment) {
      const posting = await build.call(this);
      await posting.debit(cash, fyo.pesa(unit).mul(2));
      return posting;
    };
    try {
      const doc = await fyo.doc.getDoc('Payment', pay.payment.name, {
        skipDocumentCache: true,
      });
      await red('exact rows that do not balance', [
        { ...payment, posting: await postingOf(doc) },
        journal,
      ]);
    } finally {
      Payment.prototype.buildPosting = build;
    }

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
    const approved = await shown();
    t.deepEqual(
      [approved.effectiveStatus, approved.batchHash, approved.integrity.ok],
      ['approved', view.batchHash, true],
      'approved; its hash is the one asked for'
    );
    const out = await tool('submit_batch', { batchId: batch.id });
    t.ok(out.complete, 'posted');
    const after = await shown();
    t.deepEqual(
      [after.effectiveStatus, after.summary.balanced, after.roundedApart],
      ['posted', false, { difference: `-${unit}` }],
      'posted: still explained'
    );
  });

  test(`${currency}: a payment with no write-off is never explained`, async (t) => {
    const inv = await tool('create_draft_sales_invoice', {
      party: 'Cust',
      date: '2026-03-01',
      items: [{ item: 'Thing', quantity: 1, rate: whole, tax: null }],
    });
    await post([{ schemaName: 'SalesInvoice', name: inv.name }]);
    const pay = await tool('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: inv.name,
      date: '2026-03-05',
      amount: whole,
      cashAccount: cash,
      paymentMethod: 'Cash',
    });
    const { batch } = await tool('request_batch_approval', {
      documents: [{ schemaName: 'Payment', name: pay.payment.name }],
    });
    const [item] = (await getBatchItems(fyo, batch.id)) as Any[];
    const posting = item.posting.map((l: Any) => ({ ...l }));
    posting[0].debit = (Number(posting[0].debit) + Number(unit)).toFixed(2);
    const list = [{ ...item, posting }];
    t.equal(summarizeBatch(list).balanced, false);
    t.equal(await batchRoundedApart(fyo, list, summarizeBatch(list)), null);

    // Even with exact rows that balance and round a unit apart.
    const half = fyo.pesa(unit).div(2);
    const expense = await leaf({ rootType: 'Expense' });
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const build = Payment.prototype.buildPosting;
    Payment.prototype.buildPosting = async function (this: Payment) {
      const posting = await build.call(this);
      await posting.debit(income, half);
      await posting.debit(expense, half);
      await posting.credit(receivable, fyo.pesa(unit));
      return posting;
    };
    try {
      const doc = await fyo.doc.getDoc('Payment', pay.payment.name, {
        skipDocumentCache: true,
      });
      const rounded = [{ ...item, posting: await postingOf(doc) }];
      t.equal(summarizeBatch(rounded).balanced, false, 'a unit apart');
      t.equal(
        await batchRoundedApart(fyo, rounded, summarizeBatch(rounded)),
        null,
        'and not explained'
      );
    } finally {
      Payment.prototype.buildPosting = build;
    }
  });
}

test('teardown', async () => {
  for (const f of opened) await f.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
});
