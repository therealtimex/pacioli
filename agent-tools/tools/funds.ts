/**
 * #104 P2 (core-dev-2, team/core-dev/plan-104.md §P2; Product/UX's
 * words-104 W4): a homeowners' association's reserve, by tool.
 *
 * - `draft_fund_transfer` (write, draft only): money moved between funds
 *   (§P1.4): in the fund it leaves, Dr its transfer account (3910 or 3920),
 *   Cr its cash; in the fund it reaches, Dr its cash, Cr its transfer
 *   account. Each fund balances itself, so no interfund rows. The entry's
 *   remark: "Transfer from operating fund to reserve fund: {reason}". Its
 *   approval card says "Moves … Nothing is spent." (approvals.ts).
 * - `list_reserve_components` (read): per project (the reserve study's
 *   component), what the reserve spent on it in the period and to date.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { fundContext, theFund } from 'models/fund/reserve';
import type { FundContext } from 'models/fund/reserve';
import type { FundInfo } from 'models/fund/funds';
import { listFunds } from 'models/fund/funds';
import { reportingPack, US_HOA } from 'models/statements/packWords';
import { AgentToolError, fieldError } from '../errors';
import { resolveAccountRef } from '../imports/accounts';
import { ledgerDateToISO, moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { createDraftJournalEntryTool } from './journal';
import { remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';

const CASH_TYPES = ['Bank', 'Cash'];

/** Off the HOA pack: no funds. */
async function requireFunds(fyo: Fyo): Promise<FundContext> {
  const ctx = await fundContext(fyo);
  if (!ctx)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      "Funds are on the homeowners' association chart; this company keeps no funds.",
      { reason: 'NO_FUNDS' }
    );
  return ctx;
}

/** A fund by its name, or by its kind ("operating", "reserve"). */
function findFund(ctx: FundContext, value: string, field: string): FundInfo {
  const v = value.trim().toLowerCase();
  const found =
    ctx.funds.find((f) => f.name.toLowerCase() === v) ??
    ctx.funds.filter((f) => f.kind.toLowerCase() === v).at(0) ??
    ctx.funds.find((f) => f.name.toLowerCase() === `${v} fund`);
  if (!found)
    throw fieldError(
      field,
      // Product/UX r178: the values it takes, as it takes them.
      `no fund "${value}"; this company's funds are ${ctx.funds
        .map((f) => `"${f.kind.toLowerCase()}" (${f.name})`)
        .join(' and ')}`
    );
  return found;
}

/** The fund's accounts that are leaves of these kinds. */
function fundLeaves(
  ctx: FundContext,
  fund: string,
  test: (a: { rootType: string; accountType: string }) => boolean
) {
  return [...ctx.accounts.entries()]
    .filter(
      ([name, a]) =>
        ctx.leaves.has(name) &&
        (ctx.fundOf.get(name) ?? ctx.operating.name) === fund &&
        test(a)
    )
    .map(([name]) => name)
    .sort();
}

/**
 * The fund's cash account: the one named (it must be the fund's bank or
 * cash), else its only bank account, else its only cash account.
 */
async function cashOf(
  fyo: Fyo,
  ctx: FundContext,
  fund: FundInfo,
  named: string | undefined,
  field: string
): Promise<string> {
  const isCash = (a: { accountType: string }) =>
    CASH_TYPES.includes(a.accountType);
  if (named?.trim()) {
    const ref = await resolveAccountRef(fyo, named);
    if (!ref.ok) throw fieldError(field, ref.message);
    const a = ctx.accounts.get(ref.name);
    const its = ctx.fundOf.get(ref.name) ?? ctx.operating.name;
    if (!a || !isCash(a) || its !== fund.name)
      throw fieldError(
        field,
        `${ref.name} isn't a bank or cash account of ${theFund(fund.name)}`
      );
    return ref.name;
  }
  const banks = fundLeaves(ctx, fund.name, (a) => a.accountType === 'Bank');
  if (banks.length === 1) return banks[0];
  const cash = fundLeaves(ctx, fund.name, isCash);
  if (!banks.length && cash.length === 1) return cash[0];
  const choices = banks.length ? banks : cash;
  throw fieldError(
    field,
    choices.length
      ? `${theFund(fund.name)} has ${
          choices.length
        } bank accounts (${choices.join(
          ', '
        )}); name the one the money moves through`
      : `${theFund(
          fund.name
        )} has no bank or cash account; add one under its bank accounts first`
  );
}

/** The fund's transfer account: its one equity leaf besides its balance. */
function transferAccountOf(ctx: FundContext, fund: FundInfo): string {
  const equity = fundLeaves(
    ctx,
    fund.name,
    (a) => a.rootType === 'Equity'
  ).filter((n) => n !== fund.balanceAccount);
  if (equity.length !== 1)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${theFund(
        fund.name
      )} needs one transfer account in equity (3910 or 3920 on the chart); it has ${
        equity.length ? equity.join(', ') : 'none'
      }.`,
      { reason: 'NO_TRANSFER_ACCOUNT', fund: fund.name, accounts: equity }
    );
  return equity[0];
}

const transferInput = s.object({
  ...writeFields,
  from: s.string({
    max: 140,
    description:
      'The fund the money leaves: its name ("Operating fund") or kind ("operating", "reserve").',
  }),
  to: s.string({ max: 140, description: 'The fund the money reaches.' }),
  amount: s.money({ positive: true }),
  date: s.date('The transfer date, YYYY-MM-DD.'),
  fromAccount: s.optional(
    s.string({
      max: 200,
      description:
        'The bank or cash account the money leaves, if the fund has more than one bank account (by number or name).',
    })
  ),
  toAccount: s.optional(
    s.string({
      max: 200,
      description: 'The bank or cash account the money reaches, likewise.',
    })
  ),
  referenceNumber: s.optional(s.string({ max: 140 })),
  // core2 r182 (#104 P6): what the transfer is for, as the owner types it on
  // the page (the UI route sets `reason` to who drafted it).
  memo: s.optional(
    s.string({
      max: 140,
      description:
        "What the transfer is for, in the entry's remark instead of reason.",
    })
  ),
});

export const draftFundTransferTool: WriteTool = {
  name: 'draft_fund_transfer',
  kind: 'write',
  description:
    "#104 P2 (homeowners' association chart): DRAFT a transfer of money between funds, e.g. the month's contribution from the operating fund to the reserve fund. Four lines, each fund balanced itself, so no interfund rows: in the fund it leaves Dr its transfer account (3910 Transfers to reserve fund, or 3920 for the reserve) and Cr its cash; in the fund it reaches Dr its cash and Cr its transfer account. The cash accounts are each fund's only bank account, else fromAccount / toAccount (refused on the field naming the choices). The entry's remark is \"Transfer from operating fund to reserve fund: {memo, else reason}\"; its approval's `fundTransfer` reads \"Moves 20,000.00 from the operating fund to the reserve fund. Nothing is spent.\" Posts nothing: request_approval, then submit_document. Refused off the association chart (BUSINESS_RULE_VIOLATION, details.reason NO_FUNDS), an unknown fund (VALIDATION_ERROR on from/to) and the same fund twice (on to). Spending from the reserve is not a transfer: a journal entry or purchase invoice on 7000 Reserve expenditures, naming its component in `project` (COMPONENT_REQUIRED otherwise).",
  input: transferInput,
  async run(ctx, args: InferShape<typeof transferInput.shape>, call) {
    const { fyo } = ctx;
    const funds = await requireFunds(fyo);
    const from = findFund(funds, args.from, 'from');
    const to = findFund(funds, args.to, 'to');
    if (from.name === to.name)
      throw fieldError('to', `is ${to.name}, the fund the money leaves`);
    const fromCash = await cashOf(
      fyo,
      funds,
      from,
      args.fromAccount,
      'fromAccount'
    );
    const toCash = await cashOf(fyo, funds, to, args.toAccount, 'toAccount');
    const fromTransfer = transferAccountOf(funds, from);
    const toTransfer = transferAccountOf(funds, to);
    // Task en1: with its English copy when the company's language isn't en.
    const remark = remarkPair(fyo, (language) =>
      language === 'en'
        ? `Transfer from ${from.name.toLowerCase()} to ${to.name.toLowerCase()}: ${
            args.memo ?? args.reason
          }`
        : REMARK_WORDS.fundTransfer[language](
            from.name,
            to.name,
            args.memo ?? args.reason
          )
    );
    const out = await createDraftJournalEntryTool.run(
      ctx,
      {
        idempotencyKey: args.idempotencyKey,
        agentId: args.agentId,
        reason: args.reason,
        date: args.date,
        referenceNumber: args.referenceNumber,
        ...remark,
        lines: [
          { account: fromTransfer, debit: args.amount },
          { account: fromCash, credit: args.amount },
          { account: toCash, debit: args.amount },
          { account: toTransfer, credit: args.amount },
        ],
      },
      call
    );
    return {
      ...out,
      result: {
        ...(out.result as Record<string, unknown>),
        transfer: { from: from.name, to: to.name, amount: args.amount },
      },
    };
  },
};

/** list_reserve_components' answer (GET /api/view/reserve-components too). */
export interface ReserveComponentLine {
  spentInPeriod: string;
  spentToDate: string;
}
export interface ReserveComponentsAnswer {
  fromDate: string;
  toDate: string;
  accounts: string[];
  components: ({ component: string } & ReserveComponentLine)[];
  noComponent?: ReserveComponentLine;
  total: ReserveComponentLine;
}

const componentsInput = s.object({
  fromDate: s.date("The period's first day (inclusive)."),
  toDate: s.date("The period's last day (inclusive)."),
});

export const listReserveComponentsTool: ReadTool = {
  name: 'list_reserve_components',
  kind: 'read',
  description:
    "#104 P2 (homeowners' association chart): what the reserve fund spent, per component (the project on each line of its expense accounts, 7000 Reserve expenditures): in the period and to date (from the books' start to toDate), net of credits. `components` is sorted by name; `noComponent` is spending with none (only from before the rule, or a credit), so the totals tie to the reserve's expense accounts (`total`). Posted rows only. Refused off the association chart (BUSINESS_RULE_VIOLATION, details.reason NO_FUNDS).",
  input: componentsInput,
  async run(
    ctx,
    args: InferShape<typeof componentsInput.shape>
  ): Promise<ReserveComponentsAnswer> {
    const { fyo } = ctx;
    const funds = await requireFunds(fyo);
    if (args.toDate < args.fromDate)
      throw fieldError(
        'toDate',
        `must be on or after fromDate (${args.fromDate})`
      );
    const reserveExpense = [...funds.accounts.entries()]
      .filter(
        ([name, a]) =>
          a.rootType === 'Expense' &&
          (funds.fundOf.get(name) ?? funds.operating.name) !==
            funds.operating.name
      )
      .map(([name]) => name);
    const rows = reserveExpense.length
      ? ((await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
          fields: [
            'date',
            'debit',
            'credit',
            'project',
            'referenceType',
            'referenceName',
          ],
          filters: { account: ['in', reserveExpense], reverted: false },
        })) as {
          date: string;
          debit: string;
          credit: string;
          project: string | null;
          referenceType: string;
          referenceName: string;
        }[])
      : [];
    // The year-end close moves the balance, not a spending.
    const closes = new Set(
      (
        (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
          fields: ['name'],
          filters: { entryType: 'Closing Entry' },
        })) as { name: string }[]
      ).map((r) => r.name)
    );
    const zero = () => fyo.pesa(0);
    const by = new Map<
      string,
      { period: ReturnType<typeof zero>; toDate: ReturnType<typeof zero> }
    >();
    for (const r of rows) {
      if (
        r.referenceType === ModelNameEnum.JournalEntry &&
        closes.has(r.referenceName)
      )
        continue;
      // The ledger's own day (ledgerDateToISO), not a UTC cut.
      const day = ledgerDateToISO(r.date) ?? '';
      if (day > args.toDate) continue;
      const key = r.project ?? '';
      const net = fyo.pesa(r.debit).sub(r.credit);
      const cur = by.get(key) ?? { period: zero(), toDate: zero() };
      cur.toDate = cur.toDate.add(net);
      if (day >= args.fromDate) cur.period = cur.period.add(net);
      by.set(key, cur);
    }
    const line = (v: {
      period: ReturnType<typeof zero>;
      toDate: ReturnType<typeof zero>;
    }) => ({
      spentInPeriod: moneyToString(v.period),
      spentToDate: moneyToString(v.toDate),
    });
    const components = [...by.entries()]
      .filter(([k]) => k !== '')
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([component, v]) => ({ component, ...line(v) }));
    const none = by.get('');
    let total = { period: zero(), toDate: zero() };
    for (const v of by.values())
      total = {
        period: total.period.add(v.period),
        toDate: total.toDate.add(v.toDate),
      };
    return {
      fromDate: args.fromDate,
      toDate: args.toDate,
      accounts: reserveExpense.sort(),
      components,
      ...(none ? { noComponent: line(none) } : {}),
      total: line(total),
    };
  },
};

/** core r138 (#104 P6): a fund as list_funds and GET /api/view/funds give it. */
export interface FundView {
  name: string;
  kind: string;
  /** The equity account its year closes into (3100, 3200). */
  balanceAccount: string | null;
  /** Its side of the interfund pair; null for the operating fund. */
  interfundAccount: string | null;
  /** The operating fund's side, opposite this fund; null for the operating fund. */
  operatingInterfundAccount: string | null;
}
export interface FundsAnswer {
  funds: FundView[];
}

export const listFundsTool: ReadTool = {
  name: 'list_funds',
  kind: 'read',
  description:
    "#104 (core r138): a homeowners' or condo association's funds, the operating fund first: each with its kind (Operating or Reserve), the equity account its year closes into, and its interfund accounts. Refused off the association chart (NOT_AN_ASSOCIATION).",
  input: s.object({}),
  async run(ctx): Promise<FundsAnswer> {
    const { fyo } = ctx;
    if ((await reportingPack(fyo)) !== US_HOA)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        "Funds are for a homeowners' or condo association's books; this company isn't one (Settings, Type of organization).",
        { reason: 'NOT_AN_ASSOCIATION' }
      );
    return {
      funds: (await listFunds(fyo)).map((f: FundInfo) => ({
        name: f.name,
        kind: f.kind,
        balanceAccount: f.balanceAccount,
        interfundAccount: f.interfundAccount,
        operatingInterfundAccount: f.operatingInterfundAccount,
      })),
    };
  },
};
