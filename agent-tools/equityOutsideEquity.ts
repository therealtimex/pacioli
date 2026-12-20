/**
 * Issue 243, piece 2 (team/task/vn11/243/PLAN.md, the lead's OK): accounts
 * that are equity by name but sit under another root, as companies set up
 * before piece 1 keep them (Singapore: Liabilities > Capital Account >
 * Shareholder Funds; India: all of Capital Account under Liabilities;
 * Guatemala: Patrimonio typed Asset), or as a company added one itself.
 * Their balance counts as debt (or as an asset), not equity.
 *
 * Nothing here changes an account: an existing company keeps its chart, and
 * no posted entry is rewritten. The way out is a journal entry, which the
 * accountant makes, from the account to an equity account; then the old one
 * can be disabled. A chart with no Equity group (India and Guatemala set up
 * before) has nowhere to move it to yet: the words say so, and name the
 * owner's step that adds one (piece 3, agent-tools/equityGroup.ts) with
 * what it would add (`addEquityGroup`).
 *
 * One rule for list_account_type_mismatches, get_period_close_check and the
 * lender pack's asset side: the account's own name, or a group's above it,
 * starts like an equity account in the verified charts (the same names
 * agent-tools/tests/testEquityCharts243.spec.ts checks every chart for). A
 * name that also says loan, lease, provision or payable is a real liability
 * and stops the walk up the chain.
 */
import type { Fyo } from 'fyo';
import { equityGroupPlan } from './equityGroup';
import { formatUnits, parseUnits, Units, ZERO } from './decimal';
import { ledgerDateToISO } from './money';
import { companyDecimals } from './tools/imports';

/** Equity in every verified chart that has it, by the start of the name. */
export const EQUITY_NAME =
  /^(\d+-)?(share capital|shareholders? funds|reserves and surplus|retained earnings|capital account|patrimonio|capital$|equity( \(|$)|utilidades retenidas)/i;
const NOT_EQUITY =
  /loan|lease|borrow|provision|warrant|payable|\bvay\b|thuê|dự phòng|bảo hành/i;

/** The chart's own name: setup adds the number ("Patrimonio - 3"). */
function bare(name: string, number?: string | null) {
  const n = name.trim();
  if (!number) return n;
  if (n.endsWith(` - ${number}`)) return n.slice(0, -(number.length + 3));
  if (n.startsWith(`${number} - `)) return n.slice(number.length + 3);
  return n;
}

export interface ChainAccount {
  name: string;
  accountNumber?: string | null;
  parentAccount?: string | null;
}

/** Equity by its name or a group's above it; a liability's name stops it. */
export function equityByName(
  name: string,
  byName: Map<string, ChainAccount>
): boolean {
  let at: ChainAccount | undefined = byName.get(name) ?? { name };
  for (let n = 0; at && n < 30; n++) {
    const own = bare(at.name, at.accountNumber);
    if (NOT_EQUITY.test(own)) return false;
    if (EQUITY_NAME.test(own)) return true;
    at = at.parentAccount ? byName.get(at.parentAccount) : undefined;
  }
  return false;
}

export interface EquityOutside {
  account: string;
  accountNumber: string | null;
  rootType: string;
  parentAccount: string | null;
  disabled: boolean;
  /** Credit − debit of the live ledger to asOf (equity's way round). */
  balance: string;
  /** The way out, in words. */
  sentence: string;
}

export interface EquityOutsideAnswer {
  /** Whether the chart has an Equity group to move the balance to. */
  equityGroup: boolean;
  /**
   * Issue 243 piece 3: with no Equity group, what the owner's step
   * (settings `addEquityGroup`) would add, for a chart it knows.
   */
  addEquityGroup?: { root: string; accounts: string[] };
  accounts: EquityOutside[];
}

const where = (rootType: string) =>
  rootType === 'Liability'
    ? 'under Liabilities, so its balance counts as debt'
    : rootType === 'Asset'
    ? 'under Assets, so its balance counts as a (negative) asset'
    : `under ${rootType}`;

/**
 * Every leaf account that is equity by name and not under Equity, with its
 * balance to `asOf` (all dates without it). `withBalance` keeps only those
 * with a balance; otherwise a disabled one at 0 is left out too.
 */
export async function equityOutsideEquity(
  fyo: Fyo,
  opts: { asOf?: string; withBalance?: boolean } = {}
): Promise<EquityOutsideAnswer> {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: [
      'name',
      'accountNumber',
      'rootType',
      'parentAccount',
      'isGroup',
      'disabled',
    ],
  })) as Record<string, unknown>[];
  const byName = new Map<string, ChainAccount>(
    rows.map((r) => [
      String(r.name),
      {
        name: String(r.name),
        accountNumber: (r.accountNumber as string) || null,
        parentAccount: (r.parentAccount as string) || null,
      },
    ])
  );
  const equityGroup = rows.some((r) => r.rootType === 'Equity' && !!r.isGroup);
  const plan = equityGroup ? null : await equityGroupPlan(fyo);
  const found = rows.filter(
    (r) =>
      !r.isGroup &&
      r.rootType !== 'Equity' &&
      equityByName(String(r.name), byName)
  );
  const decimals = companyDecimals(fyo);
  const accounts: EquityOutside[] = [];
  for (const r of found.sort((a, b) =>
    String(a.name).localeCompare(String(b.name))
  )) {
    const account = String(r.name);
    let sum: Units = ZERO;
    for (const e of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['date', 'debit', 'credit'],
      filters: { account, reverted: false },
    })) as { date: unknown; debit: unknown; credit: unknown }[]) {
      if (opts.asOf && (ledgerDateToISO(e.date) ?? '') > opts.asOf) continue;
      sum +=
        (parseUnits(String(e.credit ?? 0)) ?? ZERO) -
        (parseUnits(String(e.debit ?? 0)) ?? ZERO);
    }
    const disabled = !!r.disabled;
    if (sum === ZERO && (opts.withBalance || disabled)) continue;
    const rootType = String(r.rootType);
    const move = equityGroup
      ? 'A journal entry from it to an equity account moves it; then it can be disabled.'
      : plan
      ? `The chart has no Equity group to move it to yet: the owner can add one on the Balance Sheet (${
          plan.root
        }, with ${plan.accounts.join(', ')}), which moves nothing.`
      : 'The chart has no Equity group to move it to yet.';
    accounts.push({
      account,
      accountNumber: (r.accountNumber as string) || null,
      rootType,
      parentAccount: (r.parentAccount as string) || null,
      disabled,
      balance: formatUnits(sum, decimals),
      sentence:
        sum === ZERO
          ? `${account} is equity by its name but kept ${where(
              rootType
            ).replace(
              'its balance counts',
              'what is posted to it would count'
            )}, not equity. Post capital and reserves to an equity account; this one can be disabled.${
              equityGroup ? '' : ` ${move}`
            }`
          : `${account} is equity by its name but kept ${where(
              rootType
            )}, not equity. ${move}`,
    });
  }
  return {
    equityGroup,
    ...(plan
      ? { addEquityGroup: { root: plan.root, accounts: plan.accounts } }
      : {}),
    accounts,
  };
}
