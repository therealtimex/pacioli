/**
 * #108: a form that is a table of accounts (regional/forms/types.ts
 * AccountTableDefinition; Vietnam's F01-DNN), evaluated in the shape of a
 * lines form (engine.ts EvaluatedForm), so get_statutory_form, its CSV, its
 * PDF and a page read both alike:
 * - `lines`: one per account down to the table's level, in code order
 *   (code = the account number, label = its name, level as the chart's),
 *   then the total ("TC"), which is the level-1 rows' sum;
 * - `columns`: the six (opening, movements, closing; Dr | Cr), each with
 *   the period;
 * - `checks`: two columns of the total that must be equal (`columns`);
 *   `lines` names the total twice, `byColumn` holds one entry, keyed by the
 *   debit column.
 * The figures are get_trial_balance_tt133's, as money strings ("825000000.00").
 */
import { fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { moneyToString } from '../money';
import { inCodeOrder } from '../tools/vnReports';
import type { ToolContext } from '../types';
import type {
  AccountTableColumn,
  AccountTableDefinition,
} from 'regional/forms/types';
import {
  getTrialBalanceTT133,
  TrialBalanceAmounts,
} from 'reports/vn/trialBalanceTT133';
import { ValidationError } from 'fyo/utils/errors';

export const TOTAL_CODE = 'TC';

export async function evaluateAccountTable(
  ctx: ToolContext,
  def: AccountTableDefinition,
  args: { fromDate: string; toDate: string }
) {
  if (args.toDate < args.fromDate) {
    throw fieldError(
      'toDate',
      `must be on or after fromDate (${args.fromDate})`
    );
  }
  let report;
  try {
    report = await getTrialBalanceTT133(ctx.fyo, {
      fromDate: args.fromDate,
      toDate: args.toDate,
      includeZero: false,
    });
  } catch (e) {
    if (e instanceof ValidationError) throw fieldError('fromDate', e.message);
    throw e;
  }
  // As the other forms give amounts (money strings, two places).
  const pick = (r: TrialBalanceAmounts) =>
    Object.fromEntries(
      def.columns.map((c) => [c, moneyToString(ctx.fyo.pesa(r[c]))])
    ) as Record<AccountTableColumn, string>;
  const rows = inCodeOrder(report.rows).filter((r) => r.level <= def.maxLevel);
  const trace = (code: string, amounts: Record<string, string>) =>
    def.columns.map((c) => ({
      column: c,
      statement: 'trialBalanceTT133',
      path: `${code}.${c}`,
      value: amounts[c],
    }));
  const lines = rows.map((r) => {
    const code = r.accountNumber ?? r.account;
    const amounts = pick(r);
    return {
      code,
      label: { local: r.name, en: r.name },
      level: r.level,
      note: null as string | null,
      source: {
        kind: 'trialBalance' as const,
        account: r.account,
        accountNumber: r.accountNumber,
      },
      amounts,
      trace: trace(code, amounts),
    };
  });
  const totals = pick(report.totals);
  lines.push({
    code: TOTAL_CODE,
    label: def.totalLabel,
    level: 0,
    note: null,
    source: { kind: 'trialBalance', account: '', accountNumber: null },
    amounts: totals,
    trace: trace('totals', totals),
  });
  const money = (v: string) => ctx.fyo.pesa(v);
  const checks = def.checks.map((c) => {
    const [a, b] = c.columns;
    const difference = money(totals[a]).sub(money(totals[b]));
    const diff = moneyToString(difference);
    const ties = difference.isZero();
    return {
      id: c.id,
      label: c.label,
      lines: [TOTAL_CODE, TOTAL_CODE],
      columns: [a, b],
      ties,
      difference: diff,
      byColumn: [{ column: a, against: b, ties, difference: diff }],
    };
  });
  return {
    form: {
      id: def.id,
      country: def.country,
      name: def.name,
      basis: def.basis,
      status: def.status,
      statusNote: def.statusNote ?? null,
      kind: def.kind,
      layout: 'accountTable' as const,
    },
    currency: companyCurrency(ctx.fyo),
    columns: def.columns.map((c) => ({
      key: c,
      label: def.columnLabels[c],
      fromDate: args.fromDate,
      toDate: args.toDate,
    })),
    lines,
    checks,
    coverage: null,
    leftOut: [] as never[],
    warnings: [] as never[],
  };
}

export type EvaluatedAccountTable = Awaited<
  ReturnType<typeof evaluateAccountTable>
>;
