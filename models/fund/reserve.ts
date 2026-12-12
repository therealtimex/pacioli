/**
 * Pacioli #104 P2 (core-dev-2, team/core-dev/plan-104.md §P2; Product/UX's
 * words-104 W4): a homeowners' association's reserve.
 *
 * - **Spending from the reserve names its component** (COMPONENT_REQUIRED):
 *   on the homeowners' association pack, an expense line on an account of a
 *   fund other than Operating (7000 Reserve expenditures and anything under
 *   it) must name a project, the reserve study's component ("Roof
 *   replacement"). The page labels the field "Component" on this pack.
 *   Capital spending (a 15xx debit) needs none in v1 (plan Q3).
 * - **A transfer between funds** (`fundTransferOf`): a journal entry whose
 *   rows are one fund's equity transfer and cash out, and the other fund's
 *   cash in and equity transfer, for the same amount. Each fund balances
 *   itself, so it gets no interfund rows (§P1.4); its approval card says
 *   what it moves.
 * - Built on core-dev's P1a (models/fund/funds.ts): the funds, and each
 *   account's fund up its tree.
 */
import type { Fyo } from 'fyo';
import { reportingPack, US_HOA } from 'models/statements/packWords';
import { ModelNameEnum } from 'models/types';
import { accountFunds, listFunds, OPERATING } from './funds';
import type { FundInfo } from './funds';

export interface FundContext {
  funds: FundInfo[];
  operating: FundInfo;
  /** Every account's fund (name), resolved up its tree. */
  fundOf: Map<string, string>;
  /** The accounts that aren't groups. */
  leaves: Set<string>;
  /** Every account's root type, account type and number. */
  accounts: Map<
    string,
    { rootType: string; accountType: string; accountNumber: string }
  >;
}

/** The funds and each account's, on the HOA pack; null elsewhere. */
export async function fundContext(fyo: Fyo): Promise<FundContext | null> {
  if ((await reportingPack(fyo)) !== US_HOA) return null;
  const funds = await listFunds(fyo);
  const operating = funds.find((f) => f.kind === OPERATING);
  if (!operating) return null;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'rootType', 'accountType', 'accountNumber', 'isGroup'],
  })) as {
    name: string;
    isGroup: unknown;
    rootType: string;
    accountType: string | null;
    accountNumber: string | null;
  }[];
  return {
    funds,
    operating,
    fundOf: await accountFunds(fyo, operating.name),
    leaves: new Set(rows.filter((r) => !Number(r.isGroup)).map((r) => r.name)),
    accounts: new Map(
      rows.map((r) => [
        r.name,
        {
          rootType: r.rootType,
          accountType: r.accountType ?? '',
          accountNumber: r.accountNumber ?? '',
        },
      ])
    ),
  };
}

/** "Reserve fund" → "the reserve fund" (Product/UX W4's sentences). */
export const theFund = (name: string) => `the ${name.toLowerCase()}`;

/**
 * COMPONENT_REQUIRED: the first line (0-based) that spends from a fund
 * other than Operating without a project, with its account and fund; null
 * when every such line names one, or off the HOA pack.
 */
export function spendsWithoutComponent(
  ctx: FundContext,
  rows: { account?: unknown; project?: unknown; debit?: unknown }[]
): { line: number; account: string; fund: string } | null {
  for (const [i, row] of rows.entries()) {
    const account = typeof row.account === 'string' ? row.account : '';
    if (!account || row.project) continue;
    if (ctx.accounts.get(account)?.rootType !== 'Expense') continue;
    const fund = ctx.fundOf.get(account) ?? ctx.operating.name;
    if (fund === ctx.operating.name) continue;
    return { line: i, account, fund };
  }
  return null;
}

/** The words of COMPONENT_REQUIRED (Product/UX words-104 W4). */
export function componentRequiredSentence(
  line: number,
  account: string,
  fund: string
): string {
  return `Line ${line + 1} spends from ${theFund(
    fund
  )} (${account}), so it must name its component, such as "Roof replacement". Choose it in Component, or create one.`;
}

const CASH_TYPES = ['Bank', 'Cash'];

export interface FundTransfer {
  from: string;
  to: string;
  /** As the approval card writes it, en-US: "20,000.00". */
  amount: string;
  /**
   * core2 r182 (ui-dev, #104 P6): the same amount as a decimal string,
   * "20000.00", for a page to format in its own language.
   */
  amountValue: string;
  sentence: string;
}

/**
 * A journal entry's rows as a transfer between two funds: in the fund it
 * leaves, an equity debit and a cash credit; in the fund it reaches, a cash
 * debit and an equity credit; all four the same amount. Null for anything
 * else. `format` writes the amount as the page does.
 */
export function fundTransferOf(
  ctx: FundContext,
  rows: { account: string; debit: number; credit: number }[],
  format: (amount: number) => string
): FundTransfer | null {
  if (rows.length !== 4) return null;
  const amount = Math.max(rows[0].debit, rows[0].credit);
  if (!amount) return null;
  let from: string | null = null;
  let to: string | null = null;
  const seen = new Set<string>();
  for (const r of rows) {
    if (Math.max(r.debit, r.credit) !== amount || (r.debit && r.credit))
      return null;
    const info = ctx.accounts.get(r.account);
    if (!info) return null;
    const fund = ctx.fundOf.get(r.account) ?? ctx.operating.name;
    const cash = CASH_TYPES.includes(info.accountType);
    const equity = info.rootType === 'Equity';
    if (!cash && !equity) return null;
    // Leaving: equity debit, cash credit. Reaching: cash debit, equity credit.
    const leaving = (equity && r.debit > 0) || (cash && r.credit > 0);
    const kind = `${leaving ? 'out' : 'in'}|${cash ? 'cash' : 'equity'}`;
    if (seen.has(kind)) return null;
    seen.add(kind);
    if (leaving) {
      if (from && from !== fund) return null;
      from = fund;
    } else {
      if (to && to !== fund) return null;
      to = fund;
    }
  }
  if (!from || !to || from === to) return null;
  const words = format(amount);
  return {
    from,
    to,
    amount: words,
    amountValue: amount.toFixed(2),
    sentence: `Moves ${words} from ${theFund(from)} to ${theFund(
      to
    )}. Nothing is spent.`,
  };
}

/** 20000 → "20,000.00", as the approval card writes amounts. */
export const cardAmount = (n: number) =>
  n.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

/**
 * The approval card's facts for a journal entry that moves money between
 * funds ("Moves 20,000.00 from the operating fund to the reserve fund.
 * Nothing is spent."); null for anything else or off the HOA pack.
 */
export async function fundTransferFacts(
  fyo: Fyo,
  doc: object
): Promise<FundTransfer | null> {
  const ctx = await fundContext(fyo);
  if (!ctx) return null;
  const rows = (
    ((doc as { accounts?: unknown }).accounts ?? []) as {
      account?: string;
      debit?: { float: number } | null;
      credit?: { float: number } | null;
    }[]
  ).map((r) => ({
    account: String(r.account ?? ''),
    debit: r.debit?.float ?? 0,
    credit: r.credit?.float ?? 0,
  }));
  return fundTransferOf(ctx, rows, cardAmount);
}
