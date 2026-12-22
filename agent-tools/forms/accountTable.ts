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
import { Money } from 'pesa';
import { oldWriteOffFormWords, oldWriteOffRows } from '../books/oldWriteOffs';
import { ledgerRows } from '../tools/statements';
import { getTrialBalance } from '../tools/trialBalance';
import { moveBookStartOpening } from 'reports/statements/ledger';
import { accountLineages, formAccountNumbers } from './validate';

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
      // core2 r125: F01-DNN's opening follows B01.
      bookStartOpening: true,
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
  if (def.bothSides) {
    const split = await bothSides(ctx, def.bothSides, args);
    for (const r of rows) {
      const s = split.get(r.account);
      if (s) Object.assign(r, s);
    }
    // The total is the level-1 rows', as the trial balance's.
    for (const c of def.columns) {
      if (!c.startsWith('opening') && !c.startsWith('closing')) continue;
      report.totals[c] = rows
        .filter((r) => r.level === 1)
        .reduce((a, r) => a.add(r[c]), ctx.fyo.pesa(0))
        .round(2);
    }
  }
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
  // Issue 263: under the form, never in its figures.
  const inPeriod = await ledgerRows(ctx.fyo, {}, args.fromDate, args.toDate);
  const backOut = await oldWriteOffRows(ctx.fyo, inPeriod);
  const tooMuch = new Map<string, Money>();
  if (backOut.size) {
    const lineages = accountLineages(
      (await ctx.fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountNumber', 'parentAccount'],
      })) as Parameters<typeof accountLineages>[0]
    );
    for (const e of inPeriod) {
      const off = backOut.get(e.name);
      if (!off) continue;
      const line = rows.find(
        (r) =>
          r.level === 1 &&
          (lineages.get(e.account) ?? [e.account]).includes(r.account)
      );
      const code = line?.accountNumber ?? line?.account ?? e.account;
      tooMuch.set(code, (tooMuch.get(code) ?? ctx.fyo.pesa(0)).add(off));
    }
  }
  const oldWriteOffs = [...tooMuch].sort().map(([account, v]) => ({
    account,
    amount: moneyToString(v),
    words: oldWriteOffFormWords(account, moneyToString(v)),
  }));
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
    ...(oldWriteOffs.length ? { oldWriteOffs } : {}),
    coverage: null,
    leftOut: [] as never[],
    warnings: [] as never[],
  };
}

export type EvaluatedAccountTable = Awaited<
  ReturnType<typeof evaluateAccountTable>
>;

/**
 * #108 (r121): the opening and closing balances of every account with a
 * two-sided account under it, Nợ and Có apart: each object of a two-sided
 * account (a party of 131 or 331; an account under 1388, 333, 334, 338) on
 * its own side, the rest netted as the trial balance nets them. Keyed by
 * account name; rows with no two-sided account under them are not in it.
 */
async function bothSides(
  ctx: ToolContext,
  sides: NonNullable<AccountTableDefinition['bothSides']>,
  args: { fromDate: string; toDate: string }
): Promise<
  Map<
    string,
    Pick<
      TrialBalanceAmounts,
      'openingDebit' | 'openingCredit' | 'closingDebit' | 'closingCredit'
    >
  >
> {
  const tb = (await getTrialBalance.run(ctx, {
    bookStartOpening: false,
    fromDate: args.fromDate,
    toDate: args.toDate,
    byParty: true,
  })) as {
    accounts: {
      account: string;
      party?: string | null;
      accountNumber: string | null;
      openingDebit: string;
      openingCredit: string;
      closingDebit: string;
      closingCredit: string;
    }[];
  };
  // core2 r125: the opening as F01-DNN's (B01's).
  await moveBookStartOpening(ctx.fyo, args.fromDate, tb.accounts, true);
  const chart = (await ctx.fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'parentAccount'],
  })) as {
    name: string;
    accountNumber: string | null;
    parentAccount: string | null;
  }[];
  const plain = chart.map((a) => ({
    name: String(a.name),
    accountNumber: (a.accountNumber as string) || null,
    parentAccount: (a.parentAccount as string) || null,
  }));
  const numbers = formAccountNumbers(plain);
  const lineages = accountLineages(plain);
  const p = (v: string) => ctx.fyo.pesa(v);
  const starts = (code: string | null, list: string[]) =>
    !!code && list.some((x) => code.startsWith(x));

  // Per ancestor: the pooled net, and the two-sided objects' nets.
  type Acc = { pooled: Money; objects: Map<string, Money> };
  const at = (key: 'opening' | 'closing') => {
    const out = new Map<string, Acc>();
    for (const r of tb.accounts) {
      const code = r.accountNumber || numbers.get(r.account) || null;
      const net = p(r[`${key}Debit`]).sub(r[`${key}Credit`]);
      const object = starts(code, sides.byParty)
        ? `${r.account}|${r.party ?? ''}`
        : starts(code, sides.byAccount)
        ? r.account
        : null;
      for (const a of lineages.get(r.account) ?? [r.account]) {
        const acc: Acc = out.get(a) ?? {
          pooled: p('0'),
          objects: new Map<string, Money>(),
        };
        if (object === null) acc.pooled = acc.pooled.add(net);
        else
          acc.objects.set(object, (acc.objects.get(object) ?? p('0')).add(net));
        out.set(a, acc);
      }
    }
    return out;
  };
  const opening = at('opening');
  const closing = at('closing');
  const split = (acc: Acc) => {
    let debit = p('0');
    let credit = p('0');
    for (const v of [acc.pooled, ...acc.objects.values()]) {
      if (v.isPositive()) debit = debit.add(v);
      else credit = credit.sub(v);
    }
    return [debit.round(2), credit.round(2)];
  };
  const out = new Map<
    string,
    Pick<
      TrialBalanceAmounts,
      'openingDebit' | 'openingCredit' | 'closingDebit' | 'closingCredit'
    >
  >();
  for (const [name, o] of opening) {
    const c = closing.get(name)!;
    if (!o.objects.size && !c.objects.size) continue;
    const [openingDebit, openingCredit] = split(o);
    const [closingDebit, closingCredit] = split(c);
    out.set(name, { openingDebit, openingCredit, closingDebit, closingCredit });
  }
  return out;
}
