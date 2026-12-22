/**
 * Task fa3 (#246 round 3): the synthetic company the depreciation-warning
 * specs share. Vietnamese (TT133, VND); one machine TS-W in service from
 * 1 March 2026, 120,000,000 over 60 months (2,000,000 a month) on 2111 /
 * 2141 / 6422. Every name and figure is made up (shared rule 9).
 */
/* A test helper (like the *.spec.ts files, which eslint ignores). */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-this-alias, @typescript-eslint/no-unnecessary-type-assertion */
import { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { DatabaseManager } from 'backend/database/manager';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { runInCompany } from '../companyContext';
import { decideFixedAssetMatch } from '../fixedAssetMatches';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Any = any;

export const APPROVER_TOKEN = 'test-approver-token-fa3-warn-246c-0123';
const OWNER = {
  approverId: 'Lan Chủ',
  approverKind: 'human' as const,
  credential: 'owner',
};

/** The knex instance under fyo.db (as testFixedAssetMatch246 does). */
async function knexOf(fyo: Fyo): Promise<Any> {
  const proto = DatabaseManager.prototype as Any;
  const call = proto.call;
  let manager: Any;
  proto.call = function (this: Any, ...args: Any[]) {
    manager = this;
    return (call as Any).apply(this, args);
  };
  try {
    await fyo.db.exists('Party', 'none');
  } finally {
    proto.call = call;
  }
  return manager.db.knex;
}

/** Depreciation booked by hand, naming no asset (or naming `asset`). */
export const byHand = (amount: string, asset?: string) => [
  { account: '6422', debit: amount, ...(asset ? { fixedAsset: asset } : {}) },
  { account: '2141', credit: amount, ...(asset ? { fixedAsset: asset } : {}) },
];

/** [code, asset, entry names] per warning. */
export const codes = (ws: Any[] | undefined) =>
  (ws ?? []).map((w: Any) => [
    w.code,
    w.asset,
    (w.entries ?? []).map((e: Any) => e.name),
  ]);

export async function fa3Company(fyo: Fyo, prefix: string) {
  let seq = 0;
  const who = { agentId: 'fa3-agent', reason: 'depreciation warning test' };
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, { idempotencyKey: `${prefix}-key-${++seq}`, ...who, ...input });
  const requestFull = async (name: string, action?: 'cancel') =>
    write('request_approval', {
      schemaName: 'JournalEntry',
      name,
      ...(action ? { action } : {}),
    });
  const request = async (name: string, action?: 'cancel') =>
    (await requestFull(name, action)).approval.id as string;
  const approve = async (name: string, action?: 'cancel') =>
    decideApproval(
      fyo,
      await request(name, action),
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
  const post = async (name: string) => {
    await approve(name);
    return write('submit_document', { schemaName: 'JournalEntry', name });
  };
  const cancel = async (name: string) => {
    await approve(name, 'cancel');
    return write('cancel_document', { schemaName: 'JournalEntry', name });
  };
  const draft = async (date: string, lines: Any[], extra: Any = {}) =>
    (
      await write('create_draft_journal_entry', {
        date,
        lines,
        ...extra,
      })
    ).name as string;
  const je = async (date: string, lines: Any[], extra: Any = {}) => {
    const name = await draft(date, lines, extra);
    await post(name);
    return name;
  };
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: `Công ty Thử ${prefix}`,
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    }),
    fyo
  );
  const code = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  const bank = await createSubAccount(fyo, {
    parent: '1121',
    code: '1121-07',
    name: `NH thử ${prefix}`,
  });
  code.set('1121-07', bank.name);
  const acc = (c: string) => code.get(c)!;
  const company = {
    id: 'main',
    fyo: () => fyo,
    approverToken: () => APPROVER_TOKEN,
    agentToken: () => undefined,
  };
  /** As the server runs a request: inside the company, with a token. */
  const http = (
    handler: 'approvals' | 'view',
    req: Any,
    token = APPROVER_TOKEN
  ): Promise<Any> =>
    runInCompany(company, async () => {
      const r = {
        ...req,
        headers: { authorization: `Bearer ${token}` },
      };
      return handler === 'approvals'
        ? handleApprovalsRequest(r, { getFyo: () => fyo })
        : handleViewRequest(r, { getFyo: () => fyo });
    }) as Promise<Any>;
  /** The approval page's read (GET /api/approvals/:id). */
  const approvalPage = async (id: string) =>
    (await http('approvals', { method: 'GET', id })).payload.approval;
  /** The approval page's Approve (POST /api/approvals/:id/decide). */
  const decidePage = async (id: string, decision = 'approve') =>
    (
      await http('approvals', {
        method: 'POST',
        id,
        action: 'decide',
        body: {
          decision,
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'đã xem cảnh báo',
        },
      })
    ).payload;
  /** The draft page's read (GET /api/view/document/JournalEntry/:name). */
  const documentPage = async (name: string) =>
    (
      await http('view', {
        method: 'GET',
        route: 'document',
        query: {},
        params: { schemaName: 'JournalEntry', name },
      })
    ).payload;
  /** The batch page's read (GET /api/approvals/:id?items=1). */
  const batchPage = async (id: string, items = true) =>
    (
      await http('approvals', {
        method: 'GET',
        id,
        query: items ? { items: '1' } : {},
        body: null,
      })
    ).payload.batch;
  const entryOf = async (asOf: string, entry: string) =>
    (await read('get_fixed_asset_match_candidates', { asOf })).accounts
      .find((a: Any) => a.account === acc('2141'))
      ?.entries.find((e: Any) => e.entry === entry);
  /** A person's match of `amount` (default: what remains) to `asset`. */
  const match = async (
    asOf: string,
    entry: string,
    asset: string,
    amount?: string
  ) => {
    const e = await entryOf(asOf, entry);
    return decideFixedAssetMatch(fyo, {
      ...OWNER,
      answer: 'matched',
      entry,
      account: acc('2141'),
      fingerprint: e.content.fingerprint,
      entryAmount: e.remaining,
      allocations: [{ asset, amount: amount ?? e.remaining }],
      note: 'bảng khấu hao mẫu, dòng 3',
    });
  };
  const knex = await knexOf(fyo);
  /** Move an asset's facts as an edit outside the tools would. */
  const setAsset = (asset: string, values: Record<string, unknown>) =>
    knex('FixedAsset').where({ name: asset }).update(values);
  // Capital in, then the machine bought on 1 March.
  await je('2026-01-02', [
    { account: '1121-07', debit: '500000000' },
    { account: '4111', credit: '500000000' },
  ]);
  await je('2026-03-01', [
    { account: '2111', debit: '120000000' },
    { account: '1121-07', credit: '120000000' },
  ]);
  await write('create_fixed_asset', {
    code: 'TS-W',
    name: 'Máy Mẫu W',
    inServiceDate: '2026-03-01',
    cost: '120000000',
    usefulLifeMonths: 60,
    assetAccount: '2111',
    accumulatedDepreciationAccount: '2141',
    depreciationExpenseAccount: '6422',
  });
  /** create_draft_depreciation's draft name for a month. */
  const depreciation = async (month: string) =>
    write('create_draft_depreciation', { month });
  return {
    read,
    write,
    requestFull,
    request,
    approve,
    post,
    cancel,
    draft,
    je,
    acc,
    http,
    approvalPage,
    decidePage,
    documentPage,
    batchPage,
    match,
    setAsset,
    /** The database, for a shape the tools refuse (an edit outside them). */
    knex,
    depreciation,
    company,
  };
}
