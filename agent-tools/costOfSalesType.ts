/**
 * Issue 243, piece 2 (the lead, 2026-12-19, from vn10's board pack): cost
 * of sales the verified charts left untyped, so everything that reads
 * accounts of type Cost of Goods Sold (stock days in get_finance_kpis, the
 * gross margin) left it out; and one typed so that isn't cost of sales.
 * New companies get them right (fixtures/verified: sg "Cost of Sales", ae
 * "Cost Of Goods Sold I/C Sales", ch 4000 and 4200, hu 814 and 832 typed;
 * ni "Pérdida en Venta de Activo Fijo" no longer typed). A company set up
 * before keeps its chart, and is told here.
 *
 * By the chart's own names (setup doesn't store which chart a company
 * used): an account so named without the type, or with it when it isn't
 * cost of sales. Nothing here changes an account. change_account_type can
 * set the type only while the account has no ledger entries; once it has
 * some, the way out is a journal entry, made by the accountant, moving the
 * year's amount to a correctly typed account, then disabling this one.
 */
import type { Fyo } from 'fyo';
import { formatUnits, parseUnits, Units, ZERO } from './decimal';
import { ledgerDateToISO } from './money';
import { companyDecimals } from './tools/imports';

const COGS = 'Cost of Goods Sold';

/** Cost of sales in a verified chart that typed it only from issue 243. */
export const COST_OF_SALES_UNTYPED_BEFORE = [
  'Cost of Sales',
  'Cost Of Goods Sold I/C Sales',
  '4000-Production Material Expense',
  '4200-Merchandise Expense',
  '814. Eladott áruk beszerzési értéke',
  '832. Exportértékesítés eladott áruk beszerzési értéke',
];
/** Not cost of sales, but typed so in a verified chart until issue 243. */
export const NOT_COST_OF_SALES_TYPED_BEFORE = [
  'Pérdida en Venta de Activo Fijo',
];

export interface CostOfSalesType {
  account: string;
  accountType: string | null;
  /** untyped: cost of sales without the type; notCostOfSales: the reverse. */
  kind: 'untyped' | 'notCostOfSales';
  /** Whether it has ledger entries (then its type can't be changed). */
  hasEntries: boolean;
  /** Debit − credit of the live ledger, in the period if one is given. */
  amount: string;
  sentence: string;
}

export async function costOfSalesTypes(
  fyo: Fyo,
  opts: { fromDate?: string; toDate?: string; withAmount?: boolean } = {}
): Promise<CostOfSalesType[]> {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountType', 'isGroup', 'disabled'],
  })) as Record<string, unknown>[];
  const decimals = companyDecimals(fyo);
  const out: CostOfSalesType[] = [];
  for (const r of rows) {
    const account = String(r.name);
    const accountType = (r.accountType as string) || null;
    const kind = COST_OF_SALES_UNTYPED_BEFORE.includes(account.trim())
      ? accountType === COGS
        ? null
        : 'untyped'
      : NOT_COST_OF_SALES_TYPED_BEFORE.includes(account.trim()) &&
        accountType === COGS
      ? 'notCostOfSales'
      : null;
    if (!kind || r.isGroup) continue;
    const entries = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['date', 'debit', 'credit', 'reverted'],
      filters: { account },
    })) as {
      date: unknown;
      debit: unknown;
      credit: unknown;
      reverted: unknown;
    }[];
    let sum: Units = ZERO;
    for (const e of entries) {
      if (e.reverted) continue;
      const d = ledgerDateToISO(e.date) ?? '';
      if (opts.fromDate && d < opts.fromDate) continue;
      if (opts.toDate && d > opts.toDate) continue;
      sum +=
        (parseUnits(String(e.debit ?? 0)) ?? ZERO) -
        (parseUnits(String(e.credit ?? 0)) ?? ZERO);
    }
    if (opts.withAmount && sum === ZERO) continue;
    if (!opts.withAmount && r.disabled && !entries.length) continue;
    const hasEntries = entries.length > 0;
    const what =
      kind === 'untyped'
        ? `${account} is cost of sales in its chart but has no account type ${COGS}, so stock days and gross margin leave it out.`
        : `${account} is a loss on selling fixed assets but typed ${COGS}, so stock days and gross margin count it as cost of sales.`;
    const fix = !hasEntries
      ? kind === 'untyped'
        ? ` It has no entries yet: change_account_type can give it ${COGS}.`
        : ' It has no entries yet: change_account_type can clear its type.'
      : kind === 'untyped'
      ? ` With entries its type can't change: post cost of sales to a ${COGS} account from now on; a journal entry moves this year's amount there, then this one can be disabled.`
      : " With entries its type can't change: post such losses to another expense account from now on; a journal entry moves this year's amount there, then this one can be disabled.";
    out.push({
      account,
      accountType,
      kind,
      hasEntries,
      amount: formatUnits(sum, decimals),
      sentence: what + fix,
    });
  }
  return out.sort((a, b) => a.account.localeCompare(b.account));
}
