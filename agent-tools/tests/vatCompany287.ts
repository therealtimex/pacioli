/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 287: a Vietnamese company of any type in memory, with a supplier, a
 * customer, a service and a stock item, for the specs on VAT it can't deduct.
 * Synthetic (shared rule 9).
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import type { PostingGate } from 'models/posting/gate';
import { MICRO_GROUPS } from 'regional/vnMicro';
import { resolveSetupWizardOptions } from 'server/core';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { vatNotDeductedNote } from '../vatNotDeducted';
import { checkNamed } from './namedAgrees455';

export type Any = any;
export const TOKEN = 'test-approver-token-vat-not-deducted-0123456789';
const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
export const PI = 'PurchaseInvoice';
export const JE = 'JournalEntry';
let seq = 0;
const opened: Fyo[] = [];

export async function make(
  organizationType: string | null,
  settings?: Any,
  /** False: documents post without an approval, for the posting's specs. */
  gated: boolean | PostingGate = true,
  /** More of the setup's choices, such as the currency of the books. */
  setup: Any = {}
) {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const micro = organizationType === 'micro';
  const fyo = getTestFyo(
    gated
      ? { postingGate: gated === true ? approvalsPostingGate : gated }
      : undefined
  );
  opened.push(fyo);
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: `Mẫu ${++seq}`,
      bankName: 'Ngân hàng Mẫu',
      currency: 'VND',
      fiscalYearStart: micro ? '2026-07-01' : '2026-01-01',
      fiscalYearEnd: micro ? '2027-06-30' : '2026-12-31',
      ...(organizationType ? { organizationType } : {}),
      ...setup,
    }),
    fyo
  );
  const set = async (body: Any) => {
    const r = (await handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: {
          ...body,
          approverId: 'Chủ',
          approverKind: 'human',
          reason: 'test',
        },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => fyo } as Any
    )) as Any;
    if (r.status !== 200) throw new Error(JSON.stringify(r));
  };
  if (settings) await set(settings);
  const read = async (tool: string, input: Any = {}) => {
    const answer = (await invokeAgentTool(fyo, tool, input)).result as Any;
    checkNamed(answer);
    return answer;
  };
  const write = (tool: string, input: Any) =>
    read(tool, {
      idempotencyKey: `vat-not-deducted-${++seq}`,
      agentId: 'agent',
      reason: 'test',
      ...input,
    });
  const post = async (schemaName: string, name: string, action?: string) => {
    const asked = await write('request_approval', {
      schemaName,
      name,
      ...(action ? { action } : {}),
    });
    await decideApproval(
      fyo,
      asked.approval.id,
      {
        decision: 'approve',
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'ok',
      },
      TOKEN
    );
    await write(action ? 'cancel_document' : 'submit_document', {
      schemaName,
      name,
    });
    return asked.approval;
  };
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as { name: string; accountNumber: string }[];
  const acc = (code: string) =>
    accounts.find((a) => a.accountNumber === code)!.name;
  /** Balances by account number, each with everything under it. */
  const balances = async (...codes: string[]) => {
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
    })) as { account: string; debit: string; credit: string }[];
    const number = new Map(accounts.map((a) => [a.name, a.accountNumber]));
    return Object.fromEntries(
      codes.map((code) => [
        code,
        rows
          .filter((r) => (number.get(r.account) ?? '').startsWith(code))
          .reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0),
      ])
    );
  };
  const doc = (schemaName: string, name: string) =>
    fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true });
  const note = async (schemaName: string, name: string) =>
    vatNotDeductedNote(await doc(schemaName, name));
  const discard = (name: string) =>
    write('discard_draft', { schemaName: PI, name });
  await write('create_party', {
    name: 'NCC',
    role: 'Supplier',
    taxId: '0109990009',
  });
  await write('create_party', { name: 'KH', role: 'Customer' });
  await write('create_item', {
    name: 'Dịch vụ',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: acc('5113'),
    expenseAccount: acc('6422'),
    tax: null,
  });
  await write('create_item', {
    name: 'Hàng',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: acc('5111'),
    tax: null,
    trackItem: true,
  });
  const location = fyo.singles.InventorySettings!.defaultLocation as string;
  const bill = (more: Any = {}) =>
    write('create_draft_purchase_invoice', {
      party: 'NCC',
      date: '2026-08-05',
      items: [LINE],
      ...more,
    });
  return {
    fyo,
    set,
    read,
    write,
    post,
    acc,
    balances,
    doc,
    note,
    discard,
    bill,
    location,
  };
}
export type Company = Awaited<ReturnType<typeof make>>;

export const LINE = {
  item: 'Dịch vụ',
  quantity: 1,
  rate: '1000000',
  tax: 'VAT-10-IN',
};
export const GROSS = { ...LINE, rate: '1100000', tax: null };
export const group = (n: number, effectiveFrom = '2026-07-01') => ({
  microTaxGroup: {
    vat: MICRO_GROUPS[n - 1].vat,
    cit: MICRO_GROUPS[n - 1].cit,
    effectiveFrom,
  },
});
export const status = (value: string) => ({
  householdTaxStatus: { status: value, effectiveFrom: '2026-01-01' },
});

/**
 * Closes the companies this file made and puts the token back. Emptied as it
 * goes: specs that share this module may run in one process.
 */
export async function closeAll() {
  for (const fyo of opened.splice(0)) await fyo.close();
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
}
