/**
 * Issue 183: a revaluation at a date takes in the open foreign-currency
 * invoices dated on or before it, in any time zone of the computer.
 *
 * An invoice's date is stored as midnight UTC of its day. Read in local
 * time west of UTC it was the day before, so an invoice of 1 January was
 * revalued at 31 December: a gain in the wrong year, taken back in the next
 * once the invoice was paid.
 *
 * The spec sets the process's time zone itself (put back at the end), so it
 * holds whatever zone the run is in. A synthetic US company (USD) with EUR
 * invoices at 1.10, revalued at 1.20. All names and figures are made up.
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { approvedEarlier } from './approvedEarlier';

const APPROVER_TOKEN = 'test-approver-token-reval-west-0123456';
const ZONES = ['America/Los_Angeles', 'UTC', 'Asia/Ho_Chi_Minh'];
const ACCOUNT = 'Debtors';
const approve = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

function tools(fyo: Fyo) {
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `west183-${++seq}`,
      agentId: 'west-agent',
      reason: 'time zone test',
      ...input,
    });
  const postAll = async (schemaName: string, names: string[]) => {
    const req = await write('request_batch_approval', {
      documents: names.map((name) => ({ schemaName, name })),
    });
    await decideBatch(fyo, req.batch.id, approve, APPROVER_TOKEN);
    const out = await write('submit_batch', { batchId: req.batch.id });
    if (out.posted !== names.length)
      throw new Error(JSON.stringify(out).slice(0, 600));
  };
  const invoice = async (date: string, rate: string) =>
    (
      await write('create_draft_sales_invoice', {
        party: 'Lyon Client',
        date,
        receivableAccount: ACCOUNT,
        exchangeRate: '1.10',
        items: [{ item: 'Design', quantity: 1, rate, tax: null }],
      })
    ).name as string;
  const revalue = async (date: string) => {
    const out = await write('create_draft_revaluation', {
      date,
      rates: [{ currency: 'EUR', rate: '1.20' }],
      invoices: true,
    });
    return {
      name: out.journalEntry.name as string,
      lines: (out.lines as Any[]).map(
        (l) => `${String(l.invoice?.name)} ${String(l.difference)}`
      ),
    };
  };
  const approved = async (name: string) => {
    const req = await write('request_approval', {
      schemaName: 'JournalEntry',
      name,
    });
    await decideApproval(fyo, req.approval.id, approve, APPROVER_TOKEN);
  };
  const profit = async (year: string) =>
    (
      await read('get_profit_and_loss', {
        fromDate: `${year}-01-01`,
        toDate: `${year}-12-31`,
      })
    ).netProfit.total as string;
  return { read, write, postAll, invoice, revalue, approved, profit };
}

/** Runs `body` on a fresh company with the process in `zone`. */
async function inZone(
  zone: string,
  body: (fyo: Fyo, h: ReturnType<typeof tools>) => Promise<void>
) {
  const before = process.env.TZ;
  process.env.TZ = zone;
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  try {
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'West Coast Test Co',
      fiscalYearStart: '2025-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    const groups = (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'rootType'],
      filters: { isGroup: true },
    })) as { name: string; rootType: string }[];
    for (const [name, rootType] of [
      ['FX Revaluation', 'Equity'],
      ['FX Gain', 'Income'],
      ['FX Loss', 'Expense'],
    ])
      await fyo.doc
        .getNewDoc('Account', {
          name,
          rootType,
          parentAccount: groups.find((g) => g.rootType === rootType)!.name,
          isGroup: false,
        })
        .sync();
    const h = tools(fyo);
    await h.write('update_accounting_settings', {
      exchangeGainAccount: 'FX Gain',
      exchangeLossAccount: 'FX Loss',
      exchangeRevaluationAccount: 'FX Revaluation',
    });
    await h.write('create_party', {
      name: 'Lyon Client',
      role: 'Customer',
      currency: 'EUR',
    });
    await h.write('create_item', {
      name: 'Design',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales',
      expenseAccount: 'Depreciation',
      tax: null,
    });
    await body(fyo, h);
  } finally {
    await fyo.close();
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

test('the zone this spec sets is west of UTC', (t) => {
  const before = process.env.TZ;
  process.env.TZ = 'America/Los_Angeles';
  t.equal(new Date('2026-01-01T00:00:00.000Z').getDate(), 31);
  if (before === undefined) delete process.env.TZ;
  else process.env.TZ = before;
  t.end();
});

for (const zone of ZONES)
  test(`${zone}: a year-end revaluation leaves out the invoice of 1 January`, async (t) => {
    await inZone(zone, async (fyo, h) => {
      const december = await h.invoice('2025-12-15', '1000.00');
      const lastDay = await h.invoice('2025-12-31', '200.00');
      const january = await h.invoice('2026-01-01', '5000.00');
      await h.postAll('SalesInvoice', [december, lastDay, january]);

      const check = await h.read('get_period_close_check', {
        fromDate: '2025-01-01',
        toDate: '2025-12-31',
      });
      t.deepEqual(
        (check.yearEnd.foreignInvoicesNotRevalued as Any[])
          .map((i) => `${String(i.name)} ${String(i.owed)}`)
          .sort(),
        [`${december} 1000.00`, `${lastDay} 200.00`],
        'the close check lists the two invoices of 2025'
      );

      const draft = await h.revalue('2025-12-31');
      t.deepEqual(
        draft.lines,
        [`${december} 100.00`, `${lastDay} 20.00`],
        'both revalued, the one of 31 December too; not the one of 1 January'
      );
      await h.approved(draft.name);
      await h.write('submit_document', {
        schemaName: 'JournalEntry',
        name: draft.name,
      });
      t.equal(
        await h.profit('2025'),
        '1440.00',
        '2025: sales 1,320.00 and a gain of 120.00'
      );

      // Paid at the rate it was booked at: no exchange difference at all.
      const bank = (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { accountType: 'Bank', isGroup: false },
        })) as { name: string }[]
      )[0].name;
      const paid = await h.write('create_draft_journal_entry', {
        date: '2026-02-10',
        lines: [
          { account: bank, debit: '5500.00' },
          {
            account: ACCOUNT,
            party: 'Lyon Client',
            foreignCredit: '5000.00',
            exchangeRate: '1.10',
            against: { schemaName: 'SalesInvoice', name: january },
          },
        ],
      });
      await h.postAll('JournalEntry', [paid.name]);
      t.equal(await h.profit('2026'), '5500.00', '2026: its sale, no loss');
    });
  });

for (const zone of ZONES)
  test(`${zone}: a month-end revaluation keeps the invoice of that day and leaves out the next day's`, async (t) => {
    await inZone(zone, async (_fyo, h) => {
      const onTheDay = await h.invoice('2026-01-31', '300.00');
      const nextDay = await h.invoice('2026-02-01', '700.00');
      await h.postAll('SalesInvoice', [onTheDay, nextDay]);
      t.deepEqual((await h.revalue('2026-01-31')).lines, [`${onTheDay} 30.00`]);
    });
  });

test("an entry drafted and approved with the next day's invoice in it, as before the fix, is refused and stays a draft", async (t) => {
  await inZone('America/Los_Angeles', async (fyo, h) => {
    const december = await h.invoice('2025-12-15', '1000.00');
    const january = await h.invoice('2026-01-01', '5000.00');
    await h.postAll('SalesInvoice', [december, january]);
    const { name } = await h.revalue('2025-12-31');

    // The draft as the old code made it: the January invoice's lines too.
    const doc = (await fyo.doc.getDoc('JournalEntry', name)) as Any;
    await doc.append('accounts', {
      account: ACCOUNT,
      party: 'Lyon Client',
      referenceType: 'SalesInvoice',
      referenceName: january,
      debit: fyo.pesa(500),
      credit: fyo.pesa(0),
      fxAdjustment: true,
    });
    await doc.append('accounts', {
      account: 'FX Gain',
      debit: fyo.pesa(0),
      credit: fyo.pesa(500),
    });
    await doc.sync();
    await approvedEarlier(() => h.approved(name));

    let refusal: AgentToolError | undefined;
    try {
      await h.write('submit_document', { schemaName: 'JournalEntry', name });
    } catch (e) {
      refusal = e as AgentToolError;
    }
    t.equal(refusal?.details?.fxCode, 'REVALUATION_STALE', 'refused');
    t.ok(
      /stays a draft.*Draft the revaluation again for 2025-12-31.*needs its own approval/.test(
        String(refusal?.message)
      ),
      'the refusal says to draft it again'
    );
    t.equal(
      (
        await fyo.db.getAllRaw('AccountingLedgerEntry', {
          filters: { referenceName: name },
        })
      ).length,
      0,
      'nothing is posted'
    );

    const again = await h.revalue('2025-12-31');
    t.deepEqual(again.lines, [`${december} 100.00`], 'the new draft is right');
    await h.approved(again.name);
    await h.write('submit_document', {
      schemaName: 'JournalEntry',
      name: again.name,
    });
    t.equal(await h.profit('2025'), '1200.00', 'and it posts');
  });
});
