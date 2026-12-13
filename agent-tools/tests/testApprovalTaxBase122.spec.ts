/**
 * #122 (task b122): the approval gate is untouched. A draft approved while
 * its tax was worked out the old way (GST 90 on SGD 1,000 less an invoice
 * discount of 100) posts no differently than approved: once its tax is
 * worked out on the discounted price (81), the approval is stale and the
 * gate refuses it. Nothing is posted. Asked and approved again, it posts
 * with GST 81.
 *
 * A synthetic Singapore company; all names and figures are made up (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-b122-taxbase-001';
const HUMAN = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `b122-${tool}-${++seq}`,
    agentId: 'b122-agent',
    reason: 'b122 test',
    ...input,
  });
async function approve(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(
    fyo,
    req.approval.id,
    { decision: 'approve', ...HUMAN },
    APPROVER_TOKEN
  );
}
async function ledger(name: string): Promise<Record<string, string>> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Any[];
  const out: Record<string, string> = {};
  for (const r of rows) {
    out[r.account] = fyo
      .pesa(out[r.account] ?? 0)
      .add(fyo.pesa(r.debit).sub(fyo.pesa(r.credit)))
      .round(2);
  }
  return out;
}

/** The tax base the old way (as before #122) while `fn` runs. */
async function oldWay<T>(fn: () => Promise<T>): Promise<T> {
  const proto = Invoice.prototype as { taxBaseWay: Invoice['taxBaseWay'] };
  const was = proto.taxBaseWay;
  proto.taxBaseWay = async function (this: Invoice) {
    return this.keepsStoredAmounts ? await was.call(this) : 'old';
  };
  try {
    return await fn();
  } finally {
    proto.taxBaseWay = was;
  }
}

test('setup: a Singapore company, GST-registered, discounting on', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: 'Sample Gate Pte. Ltd.',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_party', { name: 'Gate Customer', role: 'Customer' });
  await write('create_item', {
    name: 'Gate Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Legal and Professional Fees',
    tax: null,
  });
  const s = await fyo.doc.getDoc('AccountingSettings');
  await s.setAndSync({
    gstRegistrationNumber: 'M91234567X',
    enableDiscounting: true,
  } as DocValueMap);
  t.ok(fyo.singles.AccountingSettings?.discountAccount, 'a discount account');
});

test('#122: a draft approved with the old tax goes stale; approved again, it posts GST 81', async (t) => {
  const draft = (await oldWay(async () => {
    const doc = fyo.doc.getNewDoc('SalesInvoice', {
      party: 'Gate Customer',
      date: parseCalendarDate('2026-09-15'),
      setDiscountAmount: true,
      discountAmount: fyo.pesa(100),
      items: [
        { item: 'Gate Service', quantity: 1, rate: fyo.pesa(1000), tax: 'SR' },
      ],
    } as DocValueMap) as Invoice;
    await doc.runFormulas();
    await doc.sync();
    await approve('SalesInvoice', doc.name!);
    return doc;
  })) as Invoice;
  const taxOf = (doc: Invoice) =>
    ((doc.taxes ?? []) as Any[])
      .reduce((a, r) => a.add(r.amount), fyo.pesa(0))
      .round(2);
  t.equal(taxOf(draft), '90.00', 'approved with GST 90 (the old way)');

  try {
    await write('submit_document', {
      schemaName: 'SalesInvoice',
      name: draft.name,
    });
    t.fail('posted under an approval of other figures');
  } catch (error) {
    t.pass(`refused: ${String((error as Error).message).slice(0, 120)}…`);
  }
  t.deepEqual(await ledger(draft.name!), {}, 'nothing posted');

  await approve('SalesInvoice', draft.name!);
  await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: draft.name,
  });
  const rows = await ledger(draft.name!);
  t.equal(rows['GST-Output'], '-81.00', 'approved again: GST 81');
  t.equal(
    Object.values(rows)
      .reduce((a, v) => a.add(v), fyo.pesa(0))
      .round(2),
    '0.00',
    'the posting balances'
  );
});

test('#133: approval signs the re-coded credit note own tax rows', async (t) => {
  const sale = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Gate Customer',
    date: parseCalendarDate('2026-09-16'),
    items: [
      { item: 'Gate Service', quantity: 1, rate: fyo.pesa(1000), tax: 'SR' },
    ],
  }) as Invoice;
  await sale.runFormulas();
  await sale.sync();
  await approve('SalesInvoice', sale.name!);
  await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: sale.name,
  });
  const note = withReturnReason(await sale.getReturnDoc())!;
  await note.items![0].set('tax', 'ZR');
  await note.runFormulas();
  await note.sync();
  const request = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: note.name,
  });
  const preview = await read('get_approval', {
    id: request.approval.id,
  });
  t.ok(
    JSON.stringify(preview).includes(note.name!),
    'approval identifies the note'
  );
  t.equal(note.taxes!.length, 0, 'approval draft carries no GST');
  t.ok(Array.isArray(preview.posting), 'approval stores the posting preview');
  t.notOk(
    preview.posting.some((row: Any) => row.account === 'GST-Output'),
    'signed preview has no GST row'
  );
  const posting = await note.getPosting();
  t.notOk(
    posting!.entries.some((e) => e.account === 'GST-Output'),
    'preview posting contains no GST entry'
  );
  await decideApproval(
    fyo,
    request.approval.id,
    { decision: 'approve', ...HUMAN },
    APPROVER_TOKEN
  );
  await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: note.name,
  });
  const rows = await ledger(note.name!);
  t.notOk(rows['GST-Output'], 'approved note posts no GST');
  t.equal(rows['Debtors'], '-1000.00', 'approved credit is 1000');
});

test('#133: approval and posting preserve an after-tax discount on a re-coded credit', async (t) => {
  const sale = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Gate Customer',
    date: parseCalendarDate('2026-09-17'),
    discountAfterTax: true,
    items: [
      {
        item: 'Gate Service',
        quantity: 1,
        rate: fyo.pesa(1000),
        tax: 'SR',
        itemDiscountPercent: 10,
      },
    ],
  }) as Invoice;
  await sale.runFormulas();
  await sale.sync();
  await approve('SalesInvoice', sale.name!);
  await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: sale.name,
  });
  const note = withReturnReason(await sale.getReturnDoc())!;
  await note.items![0].set('tax', 'ZR');
  await note.runFormulas();
  await note.sync();
  fyo.doc.removeFromCache('SalesInvoice', note.name!);
  const fresh = (await fyo.doc.getDoc('SalesInvoice', note.name!)) as Invoice;
  t.equal(
    fresh.grandTotal!.float,
    -900,
    'saved credit keeps the entered 10 percent discount'
  );
  const request = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: fresh.name,
  });
  const preview = await read('get_approval', { id: request.approval.id });
  t.notOk(
    preview.posting.some((row: Any) => row.account === 'GST-Output'),
    'signed preview has no tax'
  );
  await decideApproval(
    fyo,
    request.approval.id,
    { decision: 'approve', ...HUMAN },
    APPROVER_TOKEN
  );
  await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: fresh.name,
  });
  const rows = await ledger(fresh.name!);
  t.equal(rows['Debtors'], '-900.00', 'approved credit posts 900');
  t.notOk(rows['GST-Output'], 'posting has no tax');
  t.equal(
    Object.values(rows).reduce((sum, n) => sum.add(n), fyo.pesa(0)).float,
    0,
    'posting balances'
  );
});

closeTestFyo(fyo, __filename);
