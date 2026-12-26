/**
 * Task al1 (#283): allocationCompany with a bill or an invoice on the balance
 * account, and its returns. Every name and figure is made up (shared rule 9).
 */
/* A test helper (like the *.spec.ts files, which eslint ignores). */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { allocationCompany } from './allocationCompany';
import { APPROVER_TOKEN, Any } from './fa3Company';

export const M = 1000000;
let n = 0;

export async function returnsCompany(fyo: Any, sale: boolean) {
  const c = await allocationCompany(fyo, `al1r${++n}`);
  const schemaName = sale ? 'SalesInvoice' : 'PurchaseInvoice';
  const [balance, target] = sale ? ['3387', '5113'] : ['242', '6422'];
  // Income in advance: only where the owner has said how VAT is paid.
  if (sale) {
    const { status, payload } = (await handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: {
          vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'thử',
        },
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      } as Any,
      { getFyo: () => fyo } as Any
    )) as Any;
    if (status !== 200) throw new Error(JSON.stringify(payload));
  }
  const tax = 'Không thuế';
  await fyo.doc
    .getNewDoc('Tax', {
      name: tax,
      details: [{ account: c.acc(sale ? '33311' : '1331'), rate: 0 }],
    })
    .sync();
  await c.write('create_party', {
    name: 'Bên Thử',
    role: sale ? 'Customer' : 'Supplier',
  });
  await c.write('create_item', {
    name: 'Gói thử',
    for: sale ? 'Sales' : 'Purchases',
    itemType: 'Service',
    incomeAccount: c.acc('5113'),
    expenseAccount: c.acc('6422'),
    tax,
  });
  const approve = async (name: string, action?: 'cancel') => {
    const r = await c.write('request_approval', {
      schemaName,
      name,
      ...(action ? { action } : {}),
    });
    await decideApproval(
      fyo,
      r.approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'thử',
      },
      APPROVER_TOKEN
    );
  };
  const post = async (name: string) => {
    await approve(name);
    await c.write('submit_document', { schemaName, name });
    return name;
  };
  /** A posted invoice of `quantity` million on the balance account. */
  const invoice = async (date: string, quantity: number) => {
    const d = await c.write(
      sale ? 'create_draft_sales_invoice' : 'create_draft_purchase_invoice',
      {
        party: 'Bên Thử',
        date,
        items: [{ item: 'Gói thử', quantity, rate: String(M), tax }],
      }
    );
    const doc = await fyo.doc.getDoc(schemaName, d.name);
    await doc.items[0].set('account', c.acc(balance));
    await doc.sync();
    return post(d.name as string);
  };
  /** A return that is still a draft. */
  const draftBack = async (against: string, date: string, quantity: number) => {
    const d = await c.write('create_draft_credit_note', {
      invoiceType: schemaName,
      invoice: against,
      date,
      returnReason: 'trả lại thử',
      lines: [{ item: 'Gói thử', quantity }],
    });
    return d.name as string;
  };
  const giveBack = async (against: string, date: string, quantity: number) =>
    post(await draftBack(against, date, quantity));
  const takeBack = async (name: string) => {
    await approve(name, 'cancel');
    await c.write('cancel_document', { schemaName, name });
  };
  const plan = (code: string, sourceName: string, extra: Any = {}) =>
    c.write('create_allocation_schedule', {
      code,
      kind: sale ? 'Deferred Revenue' : 'Prepaid Expense',
      sourceType: schemaName,
      sourceName,
      balanceAccount: balance,
      targetAccount: target,
      months: 6,
      ...extra,
    });
  /** Drafts the month and posts it, if it holds anything. */
  const month = async (m: string) => {
    const out = await c.allocate(m);
    if (out.journalEntry) await c.post(out.journalEntry.name);
    return out;
  };
  const submit = (name: string) =>
    c.write('submit_document', { schemaName: 'JournalEntry', name });
  const at = (asOf: string) => c.read('get_allocation_schedules', { asOf });
  /**
   * An entry by hand that takes `amount` million back, naming no schedule;
   * a negative one books more.
   */
  const byHand = (date: string, amount: number) => {
    const v = String(Math.abs(amount) * M);
    const [debit, credit] =
      sale === amount > 0 ? [target, balance] : [balance, target];
    return c.je(date, [
      { account: debit, debit: v },
      { account: credit, credit: v },
    ]);
  };
  return {
    ...c,
    schemaName,
    invoice,
    draftBack,
    postInvoice: post,
    giveBack,
    takeBack,
    plan,
    month,
    submit,
    at,
    byHand,
  };
}
