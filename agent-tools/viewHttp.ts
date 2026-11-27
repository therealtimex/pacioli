/**
 * Read-only view API for the Human (Spike 06 WP4): what the UI's read pages
 * show. GET only; nothing here writes (no AgentToolCall row either: the
 * agent tools reused are read tools, which are not logged).
 *
 *   GET /api/view/company                        get_company_context
 *   GET /api/view/trial-balance?from&to&format   get_trial_balance (plain, default)
 *                                                or get_trial_balance_tt133 (tt133)
 *   GET /api/view/ledger?account&from&to         one account's (or group's) posted
 *                                                lines with a running balance
 *   GET /api/view/document/:schemaName/:name     one document, its ledger entries,
 *                                                and the approvals and batches it is in
 *   GET /api/view/vat-invoices?kind&from&to      get_vat_invoice_list
 *   GET /api/view/bank                           each bank account: balances, latest
 *                                                statement, unreconciled lines
 *   GET /api/view/bank/lines?account&status&from&to&limit
 *                                                statement lines and their match
 *   GET /api/view/agent-actions?limit&before&referenceType&referenceName
 *                                                list_agent_actions, paged
 *
 * Auth is the approver surface's (approverHttp.ts): `Authorization: Bearer
 * <PACIOLI_APPROVER_TOKEN>`, no loopback exemption, the agent token refused
 * (403), any other token or none refused (401). Responses use the approver
 * routes' envelope ({ success: true, … } or { success: false, error, code,
 * details }) and money as decimal strings in the company currency (foreign
 * amounts in the account's currency where named so).
 */
import { IncomingMessage } from 'http';
import { Fyo } from 'fyo';
import { getBankLine } from 'models/bank/bankStatement';
import {
  describeApproval,
  listApprovalRecords,
  POSTABLE_SCHEMAS,
} from './approvals';
import { authorizeApprover } from './approverHttp';
import { getBatch } from './batches';
import {
  AgentToolError,
  FieldIssue,
  httpStatusFor,
  toAgentToolError,
  validationError,
} from './errors';
import {
  JOURNAL_ENTRY,
  PAYMENT,
  companyCurrency,
  ledgerEntriesFor,
  loadDoc,
  serializeInvoice,
  serializeJournalEntry,
} from './helpers';
import { loadAccountIndex, codeOfAccountName } from './imports/accounts';
import { invokeAgentTool, serialized } from './invoke';
import { ledgerDateToISO, moneyToString } from './money';
import { InferShape, s } from './spec';
import { bankAccountOf, serializeLine } from './tools/bank';
import { serializePaymentDoc } from './tools/payments';
import { settlingJournalEntries } from 'models/baseModels/JournalEntry/journalReference';

export const VIEW_ROUTES = [
  'company',
  'trial-balance',
  'ledger',
  'document',
  'vat-invoices',
  'bank',
  'bank-lines',
  'agent-actions',
] as const;
export type ViewRoute = typeof VIEW_ROUTES[number];

export interface ViewRequest {
  method: string;
  route: ViewRoute;
  params?: Record<string, string | undefined>;
  query?: Record<string, string | undefined>;
  headers: IncomingMessage['headers'];
}

type Payload = Record<string, unknown>;

function parse<T>(
  spec: { parse: (v: unknown, p: string, i: FieldIssue[]) => unknown },
  query: Record<string, string | undefined>,
  ints: string[] = []
): T {
  const raw: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === '') continue;
    raw[k] = ints.includes(k) && /^\d+$/.test(v) ? Number(v) : v;
  }
  const issues: FieldIssue[] = [];
  const out = spec.parse(raw, '', issues);
  if (!out || issues.length) throw validationError(issues);
  return out as T;
}

function period(from: string, to: string) {
  if (to < from) {
    throw validationError([
      { field: 'to', message: `must be on or after from (${from})` },
    ]);
  }
}

const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Payload;

export async function handleViewRequest(
  request: ViewRequest,
  options: { getFyo: () => Fyo | null | Promise<Fyo | null> }
): Promise<{ status: number; payload: unknown }> {
  try {
    authorizeApprover(request.headers);
    if (request.method !== 'GET') {
      throw new AgentToolError(
        'METHOD_NOT_ALLOWED',
        'The view API is read-only: use GET'
      );
    }
    const fyo = await options.getFyo();
    if (!fyo) {
      throw new AgentToolError(
        'SERVICE_UNAVAILABLE',
        'No company database is open yet'
      );
    }
    const query = request.query ?? {};
    const payload = await ROUTES[request.route](
      fyo,
      query,
      request.params ?? {}
    );
    return { status: 200, payload: { success: true, ...payload } };
  } catch (err) {
    const e = toAgentToolError(err);
    return {
      status: httpStatusFor(e.code),
      payload: {
        success: false,
        error: e.message,
        code: e.code,
        details: e.details ?? null,
      },
    };
  }
}

/* ------------------------------------------------------------------ */
/* Routes                                                              */
/* ------------------------------------------------------------------ */

const noQuery = s.object({});
const periodQuery = {
  from: s.date('First day (inclusive).'),
  to: s.date('Last day (inclusive).'),
};
const tbQuery = s.object({
  ...periodQuery,
  format: s.optional(s.enum(['plain', 'tt133'] as const)),
});
const ledgerQuery = s.object({
  account: s.string({
    max: 200,
    description: 'Account name or code; a group takes its leaf accounts.',
  }),
  ...periodQuery,
});
const vatQuery = s.object({
  kind: s.enum(['sales', 'purchase'] as const),
  ...periodQuery,
});
const linesQuery = s.object({
  account: s.optional(s.string({ max: 200 })),
  status: s.optional(s.enum(['unreconciled', 'reconciled', 'all'] as const)),
  from: s.optional(s.date()),
  to: s.optional(s.date()),
  limit: s.optional(s.int({ min: 1, max: 5000, description: 'Default 500.' })),
});
const actionsQuery = s.object({
  limit: s.optional(s.int({ min: 1, max: 1000, description: 'Default 50.' })),
  before: s.optional(s.string({ max: 500 })),
  referenceType: s.optional(s.string({ max: 100 })),
  referenceName: s.optional(s.string({ max: 200 })),
});

const ROUTES: Record<
  ViewRoute,
  (
    fyo: Fyo,
    query: Record<string, string | undefined>,
    params: Record<string, string | undefined>
  ) => Promise<Payload>
> = {
  async company(fyo, query) {
    parse(noQuery, query);
    return { company: await read(fyo, 'get_company_context', {}) };
  },

  async 'trial-balance'(fyo, query) {
    const q = parse<InferShape<typeof tbQuery.shape>>(tbQuery, query);
    period(q.from, q.to);
    const format = q.format ?? 'plain';
    const tool =
      format === 'tt133' ? 'get_trial_balance_tt133' : 'get_trial_balance';
    return {
      format,
      trialBalance: await read(fyo, tool, { fromDate: q.from, toDate: q.to }),
    };
  },

  async ledger(fyo, query) {
    const q = parse<InferShape<typeof ledgerQuery.shape>>(ledgerQuery, query);
    period(q.from, q.to);
    return {
      ledger: await serialized(() =>
        accountLedger(fyo, q.account, q.from, q.to)
      ),
    };
  },

  async document(fyo, query, params) {
    parse(noQuery, query);
    const schemaName = params.schemaName ?? '';
    if (!(POSTABLE_SCHEMAS as readonly string[]).includes(schemaName)) {
      throw validationError([
        {
          field: 'schemaName',
          message: `must be one of ${POSTABLE_SCHEMAS.join(', ')}`,
        },
      ]);
    }
    const name = params.name ?? '';
    return serialized(() => documentView(fyo, schemaName, name));
  },

  async 'vat-invoices'(fyo, query) {
    const q = parse<InferShape<typeof vatQuery.shape>>(vatQuery, query);
    period(q.from, q.to);
    return {
      vatInvoices: await read(fyo, 'get_vat_invoice_list', {
        kind: q.kind,
        fromDate: q.from,
        toDate: q.to,
      }),
    };
  },

  async bank(fyo, query) {
    parse(noQuery, query);
    const accounts = await serialized(() => bankAccounts(fyo));
    const out = [];
    for (const a of accounts) {
      // Tool calls run one at a time on their own; never inside serialized().
      const reconciliation = a.latestStatement
        ? await read(fyo, 'get_bank_reconciliation', {
            statement: a.latestStatement.name,
          })
        : null;
      out.push({
        account: a.account,
        currency: a.currency,
        foreign: a.foreign,
        ledgerBalance: a.ledgerBalance,
        baseLedgerBalance: a.baseLedgerBalance,
        latestStatement:
          a.latestStatement && reconciliation
            ? {
                name: a.latestStatement.name,
                date: reconciliation.date,
                closingBalance: reconciliation.statementBalance,
                ledgerBalance: reconciliation.ledgerBalance,
                difference: reconciliation.difference,
                reconciled: reconciliation.reconciled,
              }
            : null,
        unreconciledLines: a.unreconciledLines,
      });
    }
    return { count: out.length, accounts: out };
  },

  async 'bank-lines'(fyo, query) {
    const q = parse<InferShape<typeof linesQuery.shape>>(linesQuery, query, [
      'limit',
    ]);
    if (q.from && q.to) period(q.from, q.to);
    return serialized(() => bankLines(fyo, q));
  },

  async 'agent-actions'(fyo, query) {
    const q = parse<InferShape<typeof actionsQuery.shape>>(
      actionsQuery,
      query,
      ['limit']
    );
    const out = await read(fyo, 'list_agent_actions', {
      limit: q.limit ?? 50,
      ...(q.before ? { before: q.before } : {}),
      ...(q.referenceType ? { referenceType: q.referenceType } : {}),
      ...(q.referenceName ? { referenceName: q.referenceName } : {}),
    });
    return {
      count: out.count,
      actions: out.actions,
      nextBefore: out.nextBefore,
    };
  },
};

/* ------------------------------------------------------------------ */
/* Ledger                                                              */
/* ------------------------------------------------------------------ */

interface AccountRow {
  name: string;
  isGroup: boolean;
  rootType: string;
  parentAccount: string | null;
  currency: string | null;
}

async function accountRows(fyo: Fyo): Promise<Map<string, AccountRow>> {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'isGroup', 'rootType', 'parentAccount', 'currency'],
  })) as Record<string, unknown>[];
  return new Map(
    rows.map((r) => [
      r.name as string,
      {
        name: r.name as string,
        isGroup: Boolean(r.isGroup),
        rootType: r.rootType as string,
        parentAccount: (r.parentAccount as string) || null,
        currency: (r.currency as string) || null,
      },
    ])
  );
}

/** The account a name or code names; a group is allowed here (read-only). */
async function viewAccount(
  fyo: Fyo,
  value: string,
  accounts: Map<string, AccountRow>
) {
  const v = value.trim();
  const byName = accounts.get(v);
  if (byName) return byName;
  const code = codeOfAccountName(v) ?? v;
  const found = (await loadAccountIndex(fyo)).byCode.get(code) ?? [];
  if (found.length > 1) {
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `account: code ${code} matches ${found
        .map((a) => `"${a.name}"`)
        .join(', ')}; give the account name`,
      { field: 'account', matches: found.map((a) => a.name) }
    );
  }
  if (!found.length) {
    throw new AgentToolError(
      'NOT_FOUND',
      `account: "${v}" does not exist (give its name or its code)`,
      {
        field: 'account',
      }
    );
  }
  return accounts.get(found[0].name)!;
}

/**
 * An account's tree: its leaf accounts, and every account whose rows its
 * ledger sums (the leaves, plus the group itself and its subgroups, since
 * the trial balance counts rows posted on a group too).
 */
function treeOf(
  root: AccountRow,
  accounts: Map<string, AccountRow>
): { leaves: string[]; posting: string[] } {
  if (!root.isGroup) return { leaves: [root.name], posting: [root.name] };
  const children = new Map<string, string[]>();
  for (const a of accounts.values()) {
    if (a.parentAccount)
      children.set(a.parentAccount, [
        ...(children.get(a.parentAccount) ?? []),
        a.name,
      ]);
  }
  const leaves: string[] = [];
  const posting: string[] = [];
  const stack = [root.name];
  while (stack.length) {
    const name = stack.pop()!;
    posting.push(name);
    const kids = children.get(name);
    if (kids) stack.push(...kids);
    else if (!accounts.get(name)?.isGroup) leaves.push(name);
  }
  return { leaves: leaves.sort((a, b) => a.localeCompare(b)), posting };
}

/**
 * Posted lines of an account (a group: all its leaf accounts) in date order,
 * with the opening balance before `from`, a running balance and the closing
 * balance at `to`. Live rows only (reverted = false), as the trial balance
 * sums them, and dated the same way (the ledger date's calendar day), so the
 * closing balance equals the trial balance's closing for the same period.
 * Balances are net, debit positive.
 */
async function accountLedger(
  fyo: Fyo,
  value: string,
  from: string,
  to: string
) {
  const accounts = await accountRows(fyo);
  const root = await viewAccount(fyo, value, accounts);
  const { leaves, posting } = treeOf(root, accounts);
  const base = companyCurrency(fyo);
  const currencies = new Set(
    leaves.map((l) => accounts.get(l)?.currency || base)
  );
  const foreignCurrency = currencies.size === 1 ? [...currencies][0] : null;
  const foreign = !!foreignCurrency && foreignCurrency !== base;

  const rows = posting.length
    ? ((await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: [
          'name',
          'date',
          'account',
          'party',
          'debit',
          'credit',
          'foreignDebit',
          'foreignCredit',
          'referenceType',
          'referenceName',
        ],
        filters: { account: ['in', posting], reverted: false } as never,
      })) as Record<string, unknown>[])
    : [];

  const pesa = (v: unknown) => fyo.pesa(String(v ?? 0) || '0');
  let opening = fyo.pesa(0);
  let foreignOpening = fyo.pesa(0);
  const inPeriod: (Record<string, unknown> & { day: string })[] = [];
  for (const r of rows) {
    const day = ledgerDateToISO(r.date) ?? '';
    if (day > to) continue;
    if (day < from) {
      opening = opening.add(pesa(r.debit)).sub(pesa(r.credit));
      foreignOpening = foreignOpening
        .add(pesa(r.foreignDebit))
        .sub(pesa(r.foreignCredit));
    } else {
      inPeriod.push({ ...r, day });
    }
  }
  inPeriod.sort((a, b) =>
    a.day === b.day
      ? Number(a.name) - Number(b.name)
      : a.day.localeCompare(b.day)
  );

  const remarks = await remarksOf(fyo, inPeriod);
  let balance = opening;
  let foreignBalance = foreignOpening;
  let debit = fyo.pesa(0);
  let credit = fyo.pesa(0);
  const lines = inPeriod.map((r) => {
    const d = pesa(r.debit);
    const c = pesa(r.credit);
    debit = debit.add(d);
    credit = credit.add(c);
    balance = balance.add(d).sub(c);
    const fd = pesa(r.foreignDebit);
    const fc = pesa(r.foreignCredit);
    foreignBalance = foreignBalance.add(fd).sub(fc);
    return {
      date: r.day,
      referenceType: r.referenceType as string,
      referenceName: r.referenceName as string,
      account: r.account as string,
      party: (r.party as string) || null,
      remark:
        remarks.get(`${String(r.referenceType)}:${String(r.referenceName)}`) ??
        null,
      debit: moneyToString(d),
      credit: moneyToString(c),
      balance: moneyToString(balance),
      ...(foreign
        ? {
            foreignDebit: moneyToString(fd),
            foreignCredit: moneyToString(fc),
            foreignBalance: moneyToString(foreignBalance),
          }
        : {}),
    };
  });

  return {
    account: root.name,
    isGroup: root.isGroup,
    accounts: leaves,
    rootType: root.rootType,
    currency: base,
    foreignCurrency: foreign ? foreignCurrency : null,
    from,
    to,
    openingBalance: moneyToString(opening),
    totals: { debit: moneyToString(debit), credit: moneyToString(credit) },
    closingBalance: moneyToString(balance),
    ...(foreign
      ? {
          foreignOpeningBalance: moneyToString(foreignOpening),
          foreignClosingBalance: moneyToString(foreignBalance),
        }
      : {}),
    count: lines.length,
    lines,
  };
}

/** A line's remark: a journal entry's user remark, a payment's reference. */
async function remarksOf(fyo: Fyo, rows: Record<string, unknown>[]) {
  const out = new Map<string, string>();
  const names = (type: string) => [
    ...new Set(
      rows
        .filter((r) => r.referenceType === type)
        .map((r) => r.referenceName as string)
    ),
  ];
  const je = names(JOURNAL_ENTRY);
  if (je.length) {
    for (const r of (await fyo.db.getAllRaw(JOURNAL_ENTRY, {
      fields: ['name', 'userRemark'],
      filters: { name: ['in', je] } as never,
    })) as Record<string, unknown>[]) {
      if (r.userRemark)
        out.set(`${JOURNAL_ENTRY}:${String(r.name)}`, String(r.userRemark));
    }
  }
  const pay = names(PAYMENT);
  if (pay.length) {
    for (const r of (await fyo.db.getAllRaw(PAYMENT, {
      fields: ['name', 'referenceId'],
      filters: { name: ['in', pay] } as never,
    })) as Record<string, unknown>[]) {
      if (r.referenceId)
        out.set(`${PAYMENT}:${String(r.name)}`, String(r.referenceId));
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Document                                                            */
/* ------------------------------------------------------------------ */

async function documentView(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<Payload> {
  const doc = await loadDoc(fyo, schemaName, name, 'name');
  let document: Payload;
  if (schemaName === JOURNAL_ENTRY) {
    document = await serializeJournalEntry(fyo, doc);
  } else if (schemaName === PAYMENT) {
    const submitted = Boolean(doc.submitted);
    const ledgerEntries = submitted
      ? await ledgerEntriesFor(fyo, PAYMENT, name)
      : [];
    document = {
      ...(await serializePaymentDoc(fyo, doc)),
      cancelled: Boolean(doc.cancelled),
      for: ((doc.for as Payload[]) ?? []).map((r) => ({
        referenceType: r.referenceType as string,
        referenceName: r.referenceName as string,
        amount: moneyToString(r.amount),
      })),
      postedToLedger: ledgerEntries.length > 0,
      ledgerEntries,
    };
  } else {
    document = {
      ...(await serializeInvoice(fyo, doc)),
      // Posted journal entries that settle it (WP10), names sorted.
      settledBy: await settlingJournalEntries(fyo, schemaName, name),
    };
  }

  const approvals = [];
  for (const record of await listApprovalRecords(fyo, {
    schemaName,
    name,
    limit: 100,
  })) {
    const a = await describeApproval(fyo, record);
    approvals.push({
      id: a.id,
      action: a.action,
      status: a.status,
      effectiveStatus: a.effectiveStatus,
      current: a.current,
      requestedBy: a.requestedBy,
      requestedAt: a.requestedAt,
      requestReason: a.requestReason,
      decision: a.decision,
      posted: a.posted,
    });
  }

  const items = (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
    fields: ['name', 'batch', 'position', 'consumedAt'],
    filters: { referenceType: schemaName, referenceName: name },
  })) as Record<string, unknown>[];
  const batches = [];
  for (const item of items) {
    const b = await getBatch(fyo, item.batch as string);
    if (!b) continue;
    batches.push({
      id: b.id,
      item: item.name as string,
      position: Number(item.position),
      status: b.status,
      itemCount: b.itemCount,
      requestedBy: b.requestedBy,
      requestedAt: b.requestedAt,
      decision: b.decidedAt
        ? {
            approverId: b.approverId,
            approverKind: b.approverKind,
            reason: b.decisionReason,
            decidedAt: b.decidedAt,
          }
        : null,
      postedFromBatch: Boolean(item.consumedAt),
    });
  }
  batches.sort((a, b) => a.id.localeCompare(b.id));

  return { document, approvals, batches };
}

/* ------------------------------------------------------------------ */
/* Bank                                                                */
/* ------------------------------------------------------------------ */

async function bankAccounts(fyo: Fyo) {
  const base = companyCurrency(fyo);
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'currency'],
    filters: { accountType: 'Bank', isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; currency: string | null }[];
  const out = [];
  for (const r of rows) {
    const currency = r.currency || base;
    const foreign = currency !== base;
    const entries = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['debit', 'credit', 'foreignDebit', 'foreignCredit'],
      filters: { account: r.name, reverted: false },
    })) as Record<string, unknown>[];
    const pesa = (v: unknown) => fyo.pesa(String(v ?? 0) || '0');
    let baseBalance = fyo.pesa(0);
    let foreignBalance = fyo.pesa(0);
    for (const e of entries) {
      baseBalance = baseBalance.add(pesa(e.debit)).sub(pesa(e.credit));
      foreignBalance = foreignBalance
        .add(pesa(e.foreignDebit))
        .sub(pesa(e.foreignCredit));
    }
    const [latest] = (await fyo.db.getAllRaw('BankStatement', {
      fields: ['name'],
      filters: { account: r.name },
      orderBy: ['toDate', 'name'] as never,
      order: 'desc',
      limit: 1,
    })) as { name: string }[];
    const unreconciled = await fyo.db.getAllRaw('BankStatementLine', {
      fields: ['name'],
      filters: {
        account: r.name,
        status: ['in', ['Unreconciled', 'Drafted']],
      } as never,
    });
    out.push({
      account: r.name,
      currency,
      foreign,
      ledgerBalance: moneyToString(foreign ? foreignBalance : baseBalance),
      baseLedgerBalance: moneyToString(baseBalance),
      latestStatement: latest ? { name: latest.name } : null,
      unreconciledLines: unreconciled.length,
    });
  }
  return out;
}

async function bankLines(
  fyo: Fyo,
  q: InferShape<typeof linesQuery.shape>
): Promise<Payload> {
  const filters: Record<string, unknown> = {};
  if (q.account) filters.account = (await bankAccountOf(fyo, q.account)).name;
  const status = q.status ?? 'all';
  if (status === 'unreconciled')
    filters.status = ['in', ['Unreconciled', 'Drafted']];
  if (status === 'reconciled') filters.status = 'Reconciled';
  if (q.from && q.to) filters.date = ['>=', q.from, '<=', q.to];
  else if (q.from) filters.date = ['>=', q.from];
  else if (q.to) filters.date = ['<=', q.to];
  const rows = (await fyo.db.getAllRaw('BankStatementLine', {
    fields: ['name'],
    filters: filters as never,
    orderBy: ['date', 'name'] as never,
    order: 'asc',
  })) as { name: string }[];
  const limit = q.limit ?? 500;
  const lines = [];
  for (const r of rows.slice(0, limit)) {
    const line = await getBankLine(fyo, r.name);
    const match = line.payment
      ? { schemaName: PAYMENT, name: line.payment }
      : line.journalEntry
      ? { schemaName: JOURNAL_ENTRY, name: line.journalEntry }
      : null;
    lines.push({ ...serializeLine(fyo, line), match });
  }
  return {
    count: lines.length,
    total: rows.length,
    truncated: rows.length > limit,
    lines,
  };
}
