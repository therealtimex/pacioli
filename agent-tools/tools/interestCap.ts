/**
 * Pacioli (#111 P3, core2 r184): the interest cap for a company with
 * related-party transactions, a block on get_cit_return's preview.
 *
 * Law (the lead's reading, team/core-dev-2/lead-interest-cap-r184.md,
 * secondary summaries on the allowed hosts): from the 2026 CIT period,
 * Decree 255/2026 Art. 16.3 (before, Decree 132/2020 Art. 16.3). Total
 * interest expense, after deducting interest on deposits and loans, is
 * deductible up to 30% of (net profit from business activities + net
 * interest expense + depreciation); the excess carries forward,
 * continuously, for no more than 5 years. Not for credit institutions,
 * insurers, or ODA and preferential government loans.
 *
 * The owner names the accounts (the lead's L3; Product/UX words-core2-r184):
 * `interestAccounts` under 635, `interestIncomeAccounts` under 515 (no
 * income is netted until some are named: the safe side, it never hides an
 * excess). A base of 0 or below: cap 0 (the lead's call, H-111-2).
 * A preview: **no figure on the form moves**; where the excess goes on
 * 03/TNDN is the accountant's (H-111-2).
 */
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import { parseUnits, roundHalfAwayFromZero, Units, ZERO } from '../decimal';
import { fieldError } from '../errors';
import { taxMoney as money } from './taxLedger';

const u = (v: unknown): Units => parseUnits(v) ?? ZERO;

export interface TbRow {
  accountNumber?: unknown;
  debit?: unknown;
  credit?: unknown;
}

export const INTEREST_CAP_TITLE = 'Interest cap (Decree 255/2026, Art. 16(3))';
export const INTEREST_CAP_WHY =
  'Shown because the company has related parties: the cap applies to a company with related-party transactions.';
export const INTEREST_CAP_HELP =
  'Not for credit institutions, insurers, or ODA and preferential government loans.';
export const INTEREST_CAP_TICK =
  'Tick the accounts that hold loan interest above to see the cap.';

/** Whether the company has recorded a related party (#111 P2). */
export async function hasRelatedParty(fyo: Fyo): Promise<boolean> {
  if (!fyo.schemaMap.Party?.fields.some((f) => f.fieldname === 'relatedParty'))
    return false;
  const rows = await fyo.db.getAllRaw(ModelNameEnum.Party, {
    fields: ['name'],
    filters: { relatedParty: ['not in', ['']] },
    limit: 1,
  });
  return rows.length > 0;
}

/**
 * The named codes' accounts under `parent` (a code takes its sub-accounts;
 * each account once), refused when a code isn't under it.
 */
async function under(
  fyo: Fyo,
  rows: TbRow[],
  codes: string[],
  parent: string,
  field: string,
  what: string
) {
  const parentAcc = await getAccountByCode(fyo, parent);
  const parentName = parentAcc?.name ?? parent;
  const counted = new Set<string>();
  for (const [i, code] of codes.entries()) {
    const acc = await getAccountByCode(fyo, code);
    if (!acc)
      throw fieldError(
        `${field}[${i}]`,
        `no account ${code} in this company's chart`,
        'NOT_FOUND'
      );
    if (!code.startsWith(parent))
      throw fieldError(
        `${field}[${i}]`,
        `${acc.name} isn't under ${parentName}. Name the ${parent} sub-accounts that hold ${what}.`
      );
    for (const r of rows) {
      const n = String(r.accountNumber ?? '');
      if (n && n.startsWith(code)) counted.add(n);
    }
  }
  return rows.filter((r) => counted.has(String(r.accountNumber ?? '')));
}

export interface InterestCapBlock {
  title: string;
  why: string;
  help: string;
  /** Until any interest account is named: the prompt, and no rows. */
  prompt?: string;
  rows?: { id: string; label: string; value: string; accounts?: string[] }[];
  over?: string;
  note?: string;
  /** Always: the form's figures don't apply the cap. */
  formUnchanged: true;
}

export async function interestCapBlock(
  fyo: Fyo,
  args: {
    tb: TbRow[];
    profit: Units;
    interestAccounts?: string[];
    interestIncomeAccounts?: string[];
  }
): Promise<InterestCapBlock | null> {
  if (!(await hasRelatedParty(fyo))) return null;
  const head = {
    title: INTEREST_CAP_TITLE,
    why: INTEREST_CAP_WHY,
    help: INTEREST_CAP_HELP,
    formUnchanged: true as const,
  };
  const expenseCodes = [...new Set(args.interestAccounts ?? [])];
  const incomeCodes = [...new Set(args.interestIncomeAccounts ?? [])];
  const expenseRows = await under(
    fyo,
    args.tb,
    expenseCodes,
    '635',
    'interestAccounts',
    'loan interest'
  );
  const incomeRows = await under(
    fyo,
    args.tb,
    incomeCodes,
    '515',
    'interestIncomeAccounts',
    'interest on deposits and loans'
  );
  if (!expenseCodes.length) return { ...head, prompt: INTEREST_CAP_TICK };

  const expense = expenseRows.reduce(
    (a, r) => a + u(r.debit) - u(r.credit),
    ZERO
  );
  const income = incomeRows.reduce(
    (a, r) => a + u(r.credit) - u(r.debit),
    ZERO
  );
  const net = expense - income;
  // Depreciation: the year's credits to 214 (accumulated depreciation).
  const depreciationRows = args.tb.filter((r) =>
    String(r.accountNumber ?? '').startsWith('214')
  );
  const depreciation = depreciationRows.reduce((a, r) => a + u(r.credit), ZERO);
  const base = args.profit + net + depreciation;
  const cap = base > ZERO ? roundHalfAwayFromZero((base * 3n) / 10n, 0) : ZERO;
  const over = net > cap ? net - cap : ZERO;
  const list = (rows: TbRow[]) => rows.map((r) => String(r.accountNumber));

  let note: string;
  if (over > ZERO)
    note = `${
      base > ZERO
        ? ''
        : 'The base is 0 or below, so the cap is 0. Ask your accountant how Art. 16(3) applies. '
    }By law, the ${money(
      over
    )} over the cap isn't deductible this year; it can be carried forward for up to 5 years. The form above still deducts it: where it goes on 03/TNDN is for your accountant.`;
  else note = "This year's net interest expense is within the cap.";

  return {
    ...head,
    rows: [
      {
        id: 'profit',
        label: 'Net profit from business activities',
        value: money(args.profit),
      },
      {
        id: 'interestExpense',
        label: 'Interest expense',
        value: money(expense),
        accounts: list(expenseRows),
      },
      {
        id: 'interestIncome',
        label: 'less interest income from deposits and loans',
        value: money(income),
        accounts: list(incomeRows),
      },
      { id: 'netInterest', label: 'Net interest expense', value: money(net) },
      {
        id: 'depreciation',
        label: 'Depreciation',
        value: money(depreciation),
        accounts: list(depreciationRows),
      },
      {
        id: 'base',
        label: 'Base: profit + net interest expense + depreciation',
        value: money(base),
      },
      { id: 'cap', label: 'Cap: 30% of the base', value: money(cap) },
      { id: 'over', label: 'Over the cap', value: money(over) },
    ],
    over: money(over),
    note,
  };
}
