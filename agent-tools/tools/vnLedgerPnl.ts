/**
 * Pacioli (agent r187, #110/#109): the income statement figures the CIT
 * previews need, read from the ledger, for a company whose income statement
 * form Pacioli doesn't have yet (Circular 99/2025's B02-DN: core-dev-2's
 * #110-2). The lines are B02's, by account, as the Circular 133 form reads
 * them (regional/forms/vnTT133.ts, VN-B02-DNN), with Circular 99's 521
 * (revenue deductions) and 641 (selling expenses), which Circular 133's chart
 * doesn't have:
 * - 01 revenue 511, 02 deductions 521 (net debit) and 511's debits;
 * - 10 net revenue = 511 − 521;
 * - 11 cost of sales 632; 21 financial income 515; 22 financial expenses
 *   635; 25 selling 641; 26 administration 642;
 * - 31 other income 711; 32 other expenses 811;
 * - 50 profit before tax = 10 − 11 + 21 − 22 − 25 − 26 + 31 − 32.
 * Closing entries (and every entry with a 911 row) are left out, as the
 * form leaves them out. Any other income or expense account that moved
 * (except 821, the CIT expense, which is below 50) is listed in
 * `notCounted`, never silently added: on Circular 99, 621–627 are
 * production costs carried to 154, not the income statement.
 */
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { ToolContext } from '../types';
import { getTrialBalance } from './trialBalance';

const LINES: { code: string; prefixes: string[]; sign: 1 | -1 }[] = [
  // sign 1: credit − debit (income); −1: debit − credit (expense)
  { code: '10', prefixes: ['511', '521'], sign: 1 },
  { code: '11', prefixes: ['632'], sign: -1 },
  { code: '21', prefixes: ['515'], sign: 1 },
  { code: '22', prefixes: ['635'], sign: -1 },
  { code: '25', prefixes: ['641'], sign: -1 },
  { code: '26', prefixes: ['642'], sign: -1 },
  { code: '31', prefixes: ['711'], sign: 1 },
  { code: '32', prefixes: ['811'], sign: -1 },
];

export const LEDGER_PNL_BASIS =
  'the ledger, by B02’s accounts (511 − 521, 632, 515, 635, 641, 642, 711, 811), closing entries left out: Pacioli has no Circular 99 income statement (B02-DN) yet';

const u = (v: unknown): Units => parseUnits(v) ?? ZERO;
const money = (v: Units) => formatUnits(v, 2);

export interface LedgerPnl {
  /** By line code: '10', '11', '21', '22', '25', '26', '31', '32', '50'. */
  lines: Record<string, Units>;
  notCounted: { account: string; net: string }[];
  basis: string;
}

export async function vnPnlFromLedger(
  ctx: ToolContext,
  fromDate: string,
  toDate: string
): Promise<LedgerPnl> {
  const tb = (await getTrialBalance.run(ctx, {
    fromDate,
    toDate,
    excludeClosingEntries: true,
    closingAccounts: ['911'],
  })) as {
    accounts: {
      account?: unknown;
      accountNumber?: unknown;
      rootType?: unknown;
      debit?: unknown;
      credit?: unknown;
    }[];
  };
  const lines: Record<string, Units> = {};
  for (const l of LINES) lines[l.code] = ZERO;
  const notCounted: { account: string; net: string }[] = [];
  for (const r of tb.accounts) {
    const number = String(r.accountNumber ?? '');
    const credit = u(r.credit) - u(r.debit);
    if (credit === ZERO) continue;
    const line = LINES.find((l) =>
      l.prefixes.some((p) => number.startsWith(p))
    );
    if (line) {
      lines[line.code] += line.sign === 1 ? credit : -credit;
      continue;
    }
    if (
      (r.rootType === 'Income' || r.rootType === 'Expense') &&
      !number.startsWith('821')
    )
      notCounted.push({
        account: number || String(r.account ?? ''),
        net: money(-credit),
      });
  }
  lines['50'] =
    lines['10'] -
    lines['11'] +
    lines['21'] -
    lines['22'] -
    lines['25'] -
    lines['26'] +
    lines['31'] -
    lines['32'];
  return { lines, notCounted, basis: LEDGER_PNL_BASIS };
}
