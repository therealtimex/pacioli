/**
 * Issue 317's agent specs: a company with a customer or supplier per case, a
 * paid and returned invoice, and its refund by the tools, each document posted
 * through its own approval. Synthetic parties and figures (rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/restrict-plus-operands */
import type { Fyo } from 'fyo';
import type { Test } from 'tape';
import { getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';

const TOKEN = 'test-approver-token-refunds-0123456789';
const headers = { authorization: `Bearer ${TOKEN}` };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Any = any;
export type Ref = { schemaName: string; name: string };
export type Side = 'SalesInvoice' | 'PurchaseInvoice';
export const SIDES: Side[] = ['SalesInvoice', 'PurchaseInvoice'];
export const TOTAL = '590.00';

export function refundRig() {
  const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let seq = 0;

  const run = async (tool: string, input: Any): Promise<Any> =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `refund-317-${++seq}`,
        agentId: 'agent-317',
        reason: 'refund spec',
        ...input,
      })
    ).result;

  /** The refusal, or null when nothing was refused. */
  const fails = async (f: () => Promise<unknown>): Promise<Any> => {
    try {
      await f();
    } catch (err) {
      if (err instanceof AgentToolError) return err;
      throw err;
    }
    return null;
  };
  const refused = async (
    t: Test,
    what: string,
    code: string,
    words: RegExp,
    f: () => Promise<unknown>
  ) => {
    const err = await fails(f);
    if (!err) return t.fail(`${what}: not refused`);
    const d = err.details ?? {};
    t.equal(
      d.issues?.[0]?.code ?? d.coreCode ?? d.bankCode ?? d.reason,
      code,
      `${what}: ${code}`
    );
    t.match(String(err.message), words, `${what}: its words`);
  };

  const ask = async (doc: Ref, action?: string): Promise<string> =>
    (await run('request_approval', { ...doc, ...(action ? { action } : {}) }))
      .approval.id;
  const http = async (method: string, id: string, body?: Any) =>
    (await handleApprovalsRequest(
      {
        method,
        id,
        ...(body ? { action: 'decide', body } : {}),
        headers,
      } as Any,
      { getFyo: () => fyo }
    )) as Any;
  const detail = async (id: string) => {
    const { payload } = await http('GET', id);
    return payload.approval ?? payload.batch ?? payload;
  };
  const decide = (id: string, decision = 'approve') =>
    http('POST', id, {
      decision,
      approverId: 'owner',
      approverKind: 'human',
      reason: 'checked',
    });
  const approve = async (id: string) => {
    const out = await decide(id);
    if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  };
  const submit = (doc: Ref) => run('submit_document', { ...doc });
  const post = async (doc: Ref) => {
    await approve(await ask(doc));
    return submit(doc);
  };
  const cancel = async (doc: Ref) => {
    await approve(await ask(doc, 'cancel'));
    return run('cancel_document', { ...doc });
  };
  const view = async (doc: Ref) =>
    (
      (await handleViewRequest(
        { method: 'GET', route: 'document', params: { ...doc }, headers },
        { getFyo: () => fyo }
      )) as Any
    ).payload.document;

  /** The party's live ledger on its account: debit less credit. */
  const ledger = async (party: string) =>
    (
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['debit', 'credit'],
        filters: {
          party,
          account: ['in', ['Debtors', 'Creditors']],
          reverted: false,
        },
      })) as Any[]
    ).reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0);

  const setup = async () => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    await run('create_item', {
      name: 'Repair',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales',
      expenseAccount: 'Cost of Goods Sold',
      tax: 'GST-18',
      rate: '100',
    });
  };
  const partial = (on: boolean) =>
    fyo.singles.AccountingSettings!.setAndSync('enablePartialPayment', on);

  const party = async (side: Side, tag: string) => {
    const name = `${side === 'SalesInvoice' ? 'Customer' : 'Supplier'} ${tag}`;
    await run('create_party', {
      name,
      role: side === 'SalesInvoice' ? 'Customer' : 'Supplier',
    });
    return name;
  };

  const invoice = async (
    side: Side,
    name: string,
    { quantity = 5, date = '2026-06-01', tax = 'GST-18', more = {} } = {}
  ): Promise<Ref & { total: string }> => {
    const d = await run(
      side === 'SalesInvoice'
        ? 'create_draft_sales_invoice'
        : 'create_draft_purchase_invoice',
      {
        party: name,
        date,
        items: [{ item: 'Repair', quantity, rate: '100', tax }],
        ...more,
      }
    );
    await post({ schemaName: side, name: d.name });
    return { schemaName: side, name: d.name, total: d.grandTotal };
  };
  const payment = async (of: Ref, amount: string, more: Any = {}) =>
    run('create_draft_payment', {
      invoiceType: of.schemaName,
      invoice: of.name,
      amount,
      date: '2026-06-02',
      cashAccount: 'Cash',
      paymentMethod: 'Cash',
      ...more,
    });
  const draftReturn = async (inv: Ref): Promise<Ref> => {
    const d = await run('create_draft_credit_note', {
      invoiceType: inv.schemaName,
      invoice: inv.name,
      date: '2026-06-05',
      returnReason: 'sent back',
    });
    return { schemaName: inv.schemaName, name: d.name };
  };
  /** An invoice of 590.00, paid (or not) and returned whole: its note. */
  const note = async (
    side: Side,
    name: string,
    { paid = true, tax = 'GST-18', more = {} } = {}
  ) => {
    const inv = await invoice(side, name, { tax, more });
    if (paid) {
      const p = await payment(inv, inv.total);
      await post({ schemaName: 'Payment', name: p.payment.name });
    }
    const ret = await draftReturn(inv);
    await post(ret);
    return { ...ret, original: inv.name };
  };

  const refund = (of: Ref, amount = TOTAL, more: Any = {}) =>
    payment(of, amount, { date: '2026-06-12', ...more });

  /**
   * Money on account, naming no note. `back`: the way a refund goes (out to a
   * customer, in from a supplier), else as an advance does.
   */
  const onAccount = async (
    side: Side,
    name: string,
    amount = TOTAL,
    { date = '2026-06-10', back = true, as = 'JournalEntry' } = {}
  ): Promise<Ref> => {
    const own = side === 'SalesInvoice' ? 'Debtors' : 'Creditors';
    const out = (side === 'SalesInvoice') === back;
    if (as === 'Payment') {
      const p = fyo.doc.getNewDoc('Payment', {}, false);
      await p.set('party', name);
      await p.set('paymentType', out ? 'Pay' : 'Receive');
      await p.set('date', new Date(`${date}T00:00:00.000Z`));
      await p.set('paymentMethod', 'Cash');
      await p.set('account', out ? 'Cash' : own);
      await p.set('paymentAccount', out ? own : 'Cash');
      await p.set('amount', fyo.pesa(amount));
      await p.sync();
      return { schemaName: 'Payment', name: p.name! };
    }
    const d = await run('create_draft_journal_entry', {
      date,
      userRemark: 'on account',
      lines: [
        {
          account: own,
          party: name,
          [out ? 'debit' : 'credit']: amount,
        },
        { account: 'Cash', [out ? 'credit' : 'debit']: amount },
      ],
    });
    return { schemaName: 'JournalEntry', name: d.name };
  };

  const tie = async (of: Ref, name: string, ref: Ref, more: Any = {}) => {
    const { amount, ...rest } = more;
    return run('create_draft_settlement', {
      party: name,
      refund: { schemaName: ref.schemaName, name: ref.name },
      invoices: [
        {
          schemaName: of.schemaName,
          name: of.name,
          ...(amount ? { amount } : {}),
        },
      ],
      ...rest,
    });
  };

  return {
    fyo,
    run,
    fails,
    refused,
    ask,
    detail,
    decide,
    approve,
    submit,
    post,
    cancel,
    view,
    ledger,
    setup,
    partial,
    party,
    invoice,
    payment,
    draftReturn,
    note,
    refund,
    onAccount,
    tie,
  };
}

export const pay = (d: Any): Ref => ({
  schemaName: 'Payment',
  name: d.payment.name,
});
export const je = (d: Any): Ref => ({
  schemaName: 'JournalEntry',
  name: d.name,
});
export const codes = (d: Any): string[] =>
  ((d.warnings ?? []) as Any[]).map((w) => w.code);
