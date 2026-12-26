/**
 * Issue 359: a made-up company whose owner has approval rules, with two named
 * approvers, for the specs of the rules. All names and figures are made up
 * (shared rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/restrict-plus-operands */
import type { Fyo } from 'fyo';
import setupInstance from 'setup/setupInstance';
import { resolveSetupWizardOptions } from 'server/core';
import test, { Test } from 'tape';
import { getTestFyo } from 'tests/helpers';
import { confirmRules, makeCredential } from '../../server/credentials';
import {
  APPROVAL_RULE_SET,
  rulesToConfirm,
  saveApprovalRules,
} from '../approvalRules';
import { decideApproval, describeApproval, getApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { knexOf } from './dbFailures';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export const TOKEN = 'test-approver-token-rules-applied-359';
export const DAY = '2026-03-02';
export const OWNER = { approverId: 'human-1', approverKind: 'human' as const };
let seq = 0;

export const INVOICE = { schemaName: 'SalesInvoice', action: 'submit' };
/** Each document by itself: nothing is added up. */
export const rule = (
  approvers: string[],
  above: string | null,
  ...kinds: Any[]
) => ({
  approvers,
  above,
  kinds: kinds.length ? kinds : [INVOICE],
  together: 0,
});

export async function refusal(run: () => Promise<unknown>): Promise<Any> {
  try {
    await run();
    return { code: 'accepted', message: '', details: {} };
  } catch (error) {
    return error;
  }
}

/** The refusal's code, and its reason if it has one. */
export const told = async (run: () => Promise<unknown>) => {
  const e = await refusal(run);
  return [e.code ?? String(e), e.details?.reason].filter(Boolean).join(' ');
};

export async function company(country = 'United States') {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: 'Rules Test Co',
      bankName: 'Bank',
      country,
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  const knex: Any = await knexOf(fyo);
  const tool = async (name: string, input: Record<string, unknown> = {}) =>
    (
      await invokeAgentTool(fyo, name, {
        idempotencyKey: `rules359-${++seq}-abcdefgh`,
        agentId: 'agent-1',
        reason: 'test',
        ...input,
      })
    ).result as Any;
  const leaf = async (filters: Record<string, unknown>) =>
    (
      await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false } as Any,
        orderBy: 'name',
        order: 'asc',
      })
    )[0].name as string;
  await tool('create_party', { name: 'Buyer', role: 'Customer' });
  await tool('create_party', { name: 'Seller', role: 'Supplier' });
  await tool('create_item', {
    name: 'Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await leaf({ rootType: 'Income' }),
    expenseAccount: await leaf({ rootType: 'Expense' }),
    tax: null,
  });
  const who = { ...OWNER, reason: 'synthetic' };
  const person = async (fullName: string) =>
    (await makeCredential(fyo, { kind: 'approver', fullName }, who)).credential
      .id;
  const lan = await person('Lan');
  const minh = await person('Minh');
  const sale = async (total: number, more: Any = {}) =>
    (
      await tool('create_draft_sales_invoice', {
        party: 'Buyer',
        date: DAY,
        items: [
          { item: 'Service', quantity: 1, rate: `${total}.00`, tax: null },
        ],
        ...more,
      })
    ).name as string;
  const draft = async (schemaName: string, values: Any) => {
    const doc = fyo.doc.getNewDoc(schemaName, values);
    await doc.sync();
    return String(doc.name);
  };
  const payment = async (
    paymentType: 'Pay' | 'Receive',
    amount: number,
    more: Any = {}
  ) => {
    const cash = await leaf({ accountType: 'Cash' });
    const party = await leaf({
      accountType: paymentType === 'Pay' ? 'Payable' : 'Receivable',
    });
    return draft('Payment', {
      party: paymentType === 'Pay' ? 'Seller' : 'Buyer',
      date: new Date(DAY),
      paymentType,
      paymentMethod: 'Cash',
      account: paymentType === 'Pay' ? cash : party,
      paymentAccount: paymentType === 'Pay' ? party : cash,
      amount: fyo.pesa(amount),
      ...more,
    });
  };
  /** Rows of debit, credit. The same account may come more than once. */
  const journal = async (...rows: [string, number, number][]) =>
    draft('JournalEntry', {
      entryType: 'Journal Entry',
      date: new Date(DAY),
      userRemark: 'synthetic',
      accounts: rows.map(([account, debit, credit]) => ({
        account,
        debit: fyo.pesa(debit),
        credit: fyo.pesa(credit),
      })),
    });
  /** Issue 375: rows of debit, credit and the row's party, if any. */
  const draftEntry = async (rows: [string, number, number, string?][]) =>
    draft('JournalEntry', {
      entryType: 'Journal Entry',
      date: new Date(DAY),
      userRemark: 'synthetic',
      accounts: rows.map(([account, debit, credit, party]) => ({
        account,
        debit: fyo.pesa(debit),
        credit: fyo.pesa(credit),
        ...(party ? { party } : {}),
      })),
    });
  const request = (name: string, schemaName = 'SalesInvoice', more: Any = {}) =>
    tool('request_approval', { schemaName, name, ...more });
  const ask = async (name: string, schemaName = 'SalesInvoice', more?: Any) =>
    (await request(name, schemaName, more)).approval.id as string;
  const askAll = async (...names: string[]) =>
    (
      await tool('request_batch_approval', {
        documents: names.map((name) => ({ schemaName: 'SalesInvoice', name })),
      })
    ).batch;
  const names: Record<string, string> = { [lan]: 'Lan', [minh]: 'Minh' };
  const input = (by: string, decision: 'approve' | 'reject', kind = 'human') =>
    ({
      decision,
      approverId: names[by] ?? 'human-1',
      approverKind: kind,
      reason: 'checked',
    } as Any);
  const decide = (
    id: string,
    by = 'owner',
    decision: 'approve' | 'reject' = 'approve',
    kind?: string
  ) => decideApproval(fyo, id, input(by, decision, kind), TOKEN, by);
  const decideAll = (
    id: string,
    by = 'owner',
    decision: 'approve' | 'reject' = 'approve'
  ) => decideBatch(fyo, id, input(by, decision), TOKEN, by);
  const post = (name: string, schemaName = 'SalesInvoice') =>
    tool('submit_document', { schemaName, name });
  const posted = async (name: string, schemaName = 'SalesInvoice') =>
    (
      await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['name'],
        filters: { referenceType: schemaName, referenceName: name },
      })
    ).length > 0;
  const rules = (...list: Any[]) =>
    saveApprovalRules(fyo, {
      rules: list,
      ...OWNER,
      credential: 'owner',
      reason: 'synthetic',
    });
  /** A version that nobody signed, as somebody without the key adds it. */
  const forge = async () => {
    const [like] = await knex(APPROVAL_RULE_SET).orderBy('version', 'desc');
    await knex(APPROVAL_RULE_SET).insert({
      ...like,
      name: `RULES-FORGED-${++seq}`,
      version: like.version + 1,
      signature: '0'.repeat(64),
    });
  };
  const confirm = async (choice?: Any) => {
    const s = (await rulesToConfirm(fyo))!;
    const { version, hash } = s.offered[0] ?? {};
    return confirmRules(fyo, {
      choice: choice ?? { version, hash },
      seen: s.seen,
      ...OWNER,
      credential: 'owner',
      reason: 'these are mine',
    });
  };
  const view = async (id: string) =>
    (await describeApproval(fyo, (await getApproval(fyo, id))!)) as Any;
  return {
    fyo,
    knex,
    tool,
    leaf,
    who,
    lan,
    minh,
    sale,
    payment,
    journal,
    draftEntry,
    request,
    ask,
    askAll,
    decide,
    decideAll,
    post,
    posted,
    rules,
    forge,
    confirm,
    view,
  };
}
export type Company = Awaited<ReturnType<typeof company>>;

export const withCompany = (
  name: string,
  run: (t: Test, c: Company) => Promise<void>
) =>
  test(name, async (t) => {
    const c = await company();
    try {
      await run(t, c);
    } finally {
      await c.fyo.close();
    }
  });
