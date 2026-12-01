/**
 * #43: `set_budget`, `get_budgets` and `get_budget_variance` (the rules are
 * in agent-tools/budgets/budgets.ts; lead tools-task r15 and r17).
 */
import { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import {
  configAuditName,
  configAuditsFor,
  recordConfigAudit,
} from '../auditLog';
import {
  actualsOf,
  BUDGET,
  BUDGET_LINE,
  budgetName,
  isFiscalYear,
  loadAccounts,
  monthsOf,
  PERIOD,
  show,
  spread,
  varianceRows,
} from '../budgets/budgets';
import { parseUnits, SCALE, Units, ZERO } from '../decimal';
import {
  AgentToolError,
  fieldError,
  FieldIssue,
  validationError,
} from '../errors';
import { companyCurrency } from '../helpers';
import { dateFromISO, dateToISO } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { principalKey } from '../selfApproval';
import { ReadTool, WriteTool } from '../types';
import { findChartAccount } from './chart';
import { companyDecimals } from './imports';
import { csvLine } from './vnReports';

type Who = { agentId: string; reason: string };

export interface BudgetOut {
  name: string;
  fromDate: string;
  toDate: string;
  description: string | null;
  lines: { account: string; period: string; amount: string }[];
}

export async function getBudget(
  fyo: Fyo,
  name: string
): Promise<BudgetOut | null> {
  const [row] = (await fyo.db.getAllRaw(BUDGET, {
    fields: ['name', 'fromDate', 'toDate', 'description'],
    filters: { name },
  })) as Record<string, unknown>[];
  if (!row) return null;
  const decimals = companyDecimals(fyo);
  const lines = (
    (await fyo.db.getAllRaw(BUDGET_LINE, {
      fields: ['account', 'period', 'amount'],
      filters: { parent: name, parentSchemaName: BUDGET },
    })) as Record<string, unknown>[]
  )
    .map((l) => ({
      account: l.account as string,
      period: l.period as string,
      amount: show(parseUnits(String(l.amount ?? '0')) ?? ZERO, decimals),
    }))
    .sort((a, b) =>
      a.account === b.account
        ? a.period.localeCompare(b.period)
        : a.account.localeCompare(b.account)
    );
  return {
    name: row.name as string,
    fromDate: dateToISO(row.fromDate) ?? String(row.fromDate),
    toDate: dateToISO(row.toDate) ?? String(row.toDate),
    description: (row.description as string) || null,
    lines,
  };
}

/**
 * The stored name of the budget `typed` names: the same name, or one that
 * differs only in letter case, spaces or compatibility forms (lead r20,
 * the fold party names use: principalKey). Null if none.
 */
export async function findBudgetName(
  fyo: Fyo,
  typed: string
): Promise<string | null> {
  const name = budgetName(typed);
  if (await fyo.db.exists(BUDGET, name)) return name;
  const key = principalKey(name);
  const names = (
    (await fyo.db.getAllRaw(BUDGET, {
      fields: ['name'],
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  ).map((r) => r.name);
  return names.find((n) => principalKey(n) === key) ?? null;
}

/**
 * A budget's changes, oldest first: what changed (the lines before and
 * after), who (the agent and its reason, from the tool call) and when.
 */
export async function budgetHistory(fyo: Fyo, name: string) {
  const audits = await configAuditsFor(fyo, BUDGET, name);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['name', 'referenceName', 'created'],
    filters: { targetType: BUDGET, targetName: name },
  })) as { name: string; referenceName: string; created: unknown }[];
  const byRecord = new Map(rows.map((r) => [r.name, r]));
  const calls = rows.length
    ? ((await fyo.db.getAllRaw('AgentToolCall', {
        fields: ['name', 'agentId', 'reason'],
        filters: { name: ['in', rows.map((r) => r.referenceName)] },
      })) as { name: string; agentId: string; reason: string }[])
    : [];
  const byKey = new Map(calls.map((c) => [c.name, c]));
  return audits.map((a) => {
    const r = byRecord.get(a.auditRecord);
    const c = r ? byKey.get(r.referenceName) : undefined;
    const at = r?.created;
    return {
      ...a,
      at:
        at instanceof Date
          ? at.toISOString()
          : typeof at === 'string'
          ? at
          : null,
      agentId: c?.agentId ?? null,
      reason: c?.reason ?? null,
    };
  });
}

/* ------------------------------------------------------------------ */
/* set_budget                                                          */
/* ------------------------------------------------------------------ */

const periodField = (description: string) =>
  s.string({
    min: 7,
    max: 7,
    pattern: PERIOD,
    patternHint: 'must be a month, YYYY-MM',
    description,
  });

const setInput = s.object({
  ...writeFields,
  name: s.optional(
    s.string({
      min: 1,
      max: 60,
      description:
        'A new budget\'s name, e.g. "Original 2027" (trimmed, composed to NFC). A name that exists is refused (CONFLICT): change it with `budget`.',
    })
  ),
  budget: s.optional(
    s.string({
      min: 1,
      max: 60,
      description:
        "An existing budget's name, to change it: its dates, description and lines are replaced by these. Refused if it doesn't exist (NOT_FOUND).",
    })
  ),
  fromDate: s.date("The fiscal year's first day."),
  toDate: s.date(
    "The fiscal year's last day: a budget covers one fiscal year."
  ),
  description: s.optional(s.string({ max: 2000 })),
  lines: s.optional(
    s.array(
      s.object({
        account: s.string({
          max: 200,
          description: 'A leaf account, by name or code.',
        }),
        period: periodField('The month, YYYY-MM, within the budget.'),
        amount: s.money({
          signed: true,
          description:
            "In the company currency at its minor unit, in the account's own direction: an expense's spending, an income's earnings, a balance sheet account's net movement in the month.",
        }),
      }),
      { max: 5000 }
    )
  ),
  annual: s.optional(
    s.array(
      s.object({
        account: s.string({
          max: 200,
          description: 'A leaf account, by name or code.',
        }),
        amount: s.money({
          signed: true,
          description:
            "The year's amount, spread evenly over the months at the minor unit, the remainder on the last month.",
        }),
      }),
      { max: 2000 }
    )
  ),
});
type SetArgs = InferShape<typeof setInput.shape> & Who;

export const setBudgetTool: WriteTool = {
  name: 'set_budget',
  kind: 'write',
  description:
    "Create or change a budget (#43): one fiscal year (fromDate..toDate) in months, by name; several per year are allowed (\"Original 2027\", \"Revised 2027\"). Give `name` to create one (a name that exists is refused, CONFLICT) or `budget` to change an existing one (NOT_FOUND if there is none): its dates, description and lines are replaced. Names are trimmed and composed (NFC), stored as typed, and compared ignoring letter case and extra spaces: a name differing from an existing one only so is refused (CONFLICT, naming it), and `budget` finds a budget whatever the case. `lines`: an amount per leaf account and month (YYYY-MM); `annual`: a year's amount per account, spread evenly over the months (the remainder on the last); at least one line in all. Amounts are in the company currency at its minor unit, in the account's own direction (an expense's spending, an income's earnings, a balance sheet account's net movement). A recorded configuration change (AuditRecord BudgetAdded / BudgetChanged, with the lines before and after), no approval: it posts nothing. The same budget again is changed false. Refused, each naming its line: a group account (budget its leaves; the report sums them), a disabled account or one in another currency, a month outside the year, an account and month twice, an amount finer than the minor unit; and dates that are not one fiscal year.",
  input: setInput,
  async run(ctx, input: SetArgs, call) {
    const { fyo } = ctx;
    if ((input.name === undefined) === (input.budget === undefined))
      throw fieldError(
        'name',
        'give `name` to create a budget or `budget` to change an existing one (one of the two)'
      );
    const creating = input.name !== undefined;
    const field = creating ? 'name' : 'budget';
    const typed = budgetName((creating ? input.name : input.budget) ?? '');
    if (!typed) throw fieldError(field, 'is empty');
    // The stored budget this names, whatever the letter case (lead r20).
    const existing = await findBudgetName(fyo, typed);
    const name = creating ? typed : existing ?? typed;
    // A call resumed after its change was committed: that change's answer.
    if (
      call.reference?.schemaName === BUDGET &&
      call.reference.name === name &&
      (await fyo.db.exists(
        ModelNameEnum.AuditRecord,
        configAuditName(call.key, name)
      ))
    )
      return {
        result: {
          budget: await getBudget(fyo, name),
          changed: true,
          auditRecord: configAuditName(call.key, name),
        },
        reference: call.reference,
      };
    if (creating && existing)
      throw new AgentToolError(
        'CONFLICT',
        `name: budget "${existing}" already exists${
          existing === typed
            ? ''
            : ' (budget names are compared ignoring letter case and extra spaces)'
        }; change it with \`budget: "${existing}"\``,
        {
          field: 'name',
          issues: [{ field: 'name', message: 'already exists' }],
          existing,
        }
      );
    const before = creating ? null : await getBudget(fyo, name);
    if (!creating && !before)
      throw fieldError(
        'budget',
        `budget "${name}" does not exist; create it with \`name\``,
        'NOT_FOUND'
      );

    // The stored calendar date, not the cached Date: a Date made in one
    // time zone reads as the day before in another (core-dev-2's review).
    const [stored] = await fyo.db.getSingleValues({
      fieldname: 'fiscalYearStart',
      parent: 'AccountingSettings',
    });
    const fyStart = dateToISO(stored?.value);
    if (!fyStart || !isFiscalYear(input.fromDate, input.toDate, fyStart))
      throw fieldError(
        'toDate',
        `${input.fromDate}..${
          input.toDate
        } is not one fiscal year (the company's starts on ${
          fyStart?.slice(5) ?? '?'
        } and runs a year); a budget covers one`
      );
    const months = monthsOf(input.fromDate, input.toDate);
    const decimals = companyDecimals(fyo);
    const unit = 10n ** BigInt(SCALE - decimals);
    const currency = companyCurrency(fyo);
    const issues: FieldIssue[] = [];
    const accountOf = async (value: string, at: string) => {
      try {
        const a = await findChartAccount(fyo, value, at);
        const problem = a.isGroup
          ? `"${a.name}" is a group: budget its leaf accounts (the report sums them up the tree)`
          : a.disabled
          ? `"${a.name}" is disabled`
          : a.currency && a.currency !== currency
          ? `"${a.name}" is in ${a.currency}; budgets are in the company currency (${currency})`
          : null;
        if (problem) {
          issues.push({ field: at, message: problem });
          return null;
        }
        return a.name;
      } catch (err) {
        // lead r72: only findChartAccount's own refusals become issues; a
        // database error is rethrown for toAgentToolError.
        if (!(err instanceof AgentToolError)) throw err;
        issues.push({
          field: at,
          message: err.message.replace(/^[\w.[\]]+: /, ''),
        });
        return null;
      }
    };
    const minor = (amount: Units, at: string) => {
      if (amount % unit !== ZERO)
        issues.push({
          field: at,
          message: `has more than the currency's ${decimals} decimal place(s) (${currency})`,
        });
    };
    const out: {
      account: string;
      period: string;
      amount: Units;
      at: string;
    }[] = [];
    for (const [i, l] of (input.lines ?? []).entries()) {
      const at = `lines[${i}]`;
      const account = await accountOf(l.account, `${at}.account`);
      if (!months.includes(l.period))
        issues.push({
          field: `${at}.period`,
          message: `${l.period} is outside the budget (${months[0]} to ${
            months[months.length - 1]
          })`,
        });
      const amount = parseUnits(l.amount) as Units;
      minor(amount, `${at}.amount`);
      if (account) out.push({ account, period: l.period, amount, at });
    }
    for (const [i, a] of (input.annual ?? []).entries()) {
      const at = `annual[${i}]`;
      const account = await accountOf(a.account, `${at}.account`);
      const amount = parseUnits(a.amount) as Units;
      minor(amount, `${at}.amount`);
      if (account)
        spread(amount, months.length, decimals).forEach((part, k) =>
          out.push({ account, period: months[k], amount: part, at })
        );
    }
    if (!input.lines?.length && !input.annual?.length)
      issues.push({
        field: 'lines',
        message:
          'a budget needs at least one line: give `lines`, `annual`, or both',
      });
    const seen = new Map<string, string>();
    for (const l of out) {
      const key = `${l.account}\u0000${l.period}`;
      const first = seen.get(key);
      if (first)
        issues.push({
          field: l.at,
          message: `${l.account} ${l.period} is also in ${first}: one amount per account and month`,
        });
      else seen.set(key, l.at);
    }
    if (issues.length) throw validationError(issues);

    const lines = out
      .map((l) => ({
        account: l.account,
        period: l.period,
        amount: show(l.amount, decimals),
      }))
      .sort((a, b) =>
        a.account === b.account
          ? a.period.localeCompare(b.period)
          : a.account.localeCompare(b.account)
      );
    const after: BudgetOut = {
      name,
      fromDate: input.fromDate,
      toDate: input.toDate,
      description: input.description ?? null,
      lines,
    };
    if (before && JSON.stringify(before) === JSON.stringify(after))
      return {
        result: { budget: before, changed: false, auditRecord: null },
        reference: { schemaName: BUDGET, name },
      };

    const values = {
      fromDate: dateFromISO(input.fromDate),
      toDate: dateFromISO(input.toDate),
      description: input.description ?? null,
    };
    const rows = lines.map((l) => ({ ...l, amount: fyo.pesa(l.amount) }));
    const auditRecord = await withDbTransaction(fyo, async () => {
      if (before) {
        const doc = await fyo.doc.getDoc(BUDGET, name, {
          skipDocumentCache: true,
        });
        // Doc.set appends to a table: empty it first so the lines are
        // replaced.
        doc.lines = [];
        await doc.set({ ...values, lines: rows });
        await doc.sync();
      } else {
        await fyo.doc
          .getNewDoc(BUDGET, { name, ...values, lines: rows })
          .sync();
      }
      const record = await recordConfigAudit(fyo, {
        tool: 'set_budget',
        kind: before ? 'BudgetChanged' : 'BudgetAdded',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: BUDGET,
        targetName: name,
        before,
        after,
      });
      await call.attach(BUDGET, name);
      return record;
    });
    return {
      result: {
        budget: await getBudget(fyo, name),
        changed: true,
        auditRecord,
      },
      reference: { schemaName: BUDGET, name },
    };
  },
};

/* ------------------------------------------------------------------ */
/* get_budgets                                                         */
/* ------------------------------------------------------------------ */

const budgetsInput = s.object({
  name: s.optional(
    s.string({ max: 60, description: 'One budget, with its lines.' })
  ),
});

export async function listBudgets(fyo: Fyo, name?: string) {
  if (name !== undefined) {
    const found = await findBudgetName(fyo, name);
    const one = found ? await getBudget(fyo, found) : null;
    if (!one)
      throw fieldError(
        'name',
        `budget "${name}" does not exist (set_budget)`,
        'NOT_FOUND'
      );
    return {
      budgets: [{ ...one, history: await budgetHistory(fyo, one.name) }],
    };
  }
  const names = (
    (await fyo.db.getAllRaw(BUDGET, {
      fields: ['name'],
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  ).map((r) => r.name);
  const budgets = [];
  for (const n of names) {
    const b = (await getBudget(fyo, n))!;
    budgets.push({
      name: b.name,
      fromDate: b.fromDate,
      toDate: b.toDate,
      description: b.description,
      lineCount: b.lines.length,
      accountCount: new Set(b.lines.map((l) => l.account)).size,
    });
  }
  return { budgets };
}

export const getBudgetsTool: ReadTool = {
  name: 'get_budgets',
  kind: 'read',
  description:
    'The budgets (#43): name, fromDate, toDate, description, and how many lines and accounts each has. With `name`, that budget with its lines and its history (who changed it, when and why, with the lines before and after).',
  input: budgetsInput,
  async run(ctx, input: InferShape<typeof budgetsInput.shape>) {
    return listBudgets(ctx.fyo, input.name);
  },
};

/* ------------------------------------------------------------------ */
/* get_budget_variance                                                 */
/* ------------------------------------------------------------------ */

export const ACTUAL_NOTE =
  "actual: the live ledger's net movement in the month, in the account's own direction (expense and asset: debit − credit; income, liability and equity: credit − debit). For a balance sheet account that is the movement in the period, not its balance. Year-end closing entries are left out for income and expense, as the P&L leaves them out. variance = actual − budget. A group is the sum of its children and of the rows posted on the group itself (an account that became a group after it was posted to), which show as their own row under it, postedOnGroup true and isGroup false, as the P&L and the trial balance count them. disabled: the account is disabled now; its budget and actuals still show.";

export const varianceInput = s.object({
  budget: s.string({ max: 60, description: 'The budget, by name.' }),
  fromPeriod: s.optional(periodField("Default the budget's first month.")),
  toPeriod: s.optional(periodField("Default the budget's last month.")),
  account: s.optional(
    s.string({
      max: 200,
      description:
        'Only this account and what is under it (name or code; a group takes its subtree).',
    })
  ),
  cumulative: s.optional(
    s.boolean('Add the running budget, actual and variance from fromPeriod.')
  ),
  format: s.optional(
    s.enum(['json', 'csv'] as const, 'csv: one row per account and month.')
  ),
});
export type VarianceArgs = InferShape<typeof varianceInput.shape>;

export async function budgetVariance(fyo: Fyo, input: VarianceArgs) {
  const found = await findBudgetName(fyo, input.budget);
  const budget = found ? await getBudget(fyo, found) : null;
  if (!budget)
    throw fieldError(
      'budget',
      `budget "${input.budget}" does not exist (set_budget)`,
      'NOT_FOUND'
    );
  const all = monthsOf(budget.fromDate, budget.toDate);
  const from = input.fromPeriod ?? all[0];
  const to = input.toPeriod ?? all[all.length - 1];
  for (const [field, p] of [
    ['fromPeriod', from],
    ['toPeriod', to],
  ] as const)
    if (!all.includes(p))
      throw fieldError(
        field,
        `${p} is outside budget "${budget.name}" (${all[0]} to ${
          all[all.length - 1]
        })`
      );
  if (to < from)
    throw fieldError('toPeriod', `must be on or after fromPeriod (${from})`);
  const months = all.filter((m) => m >= from && m <= to);
  const decimals = companyDecimals(fyo);
  const accounts = await loadAccounts(fyo);
  const within = input.account
    ? (await findChartAccount(fyo, input.account, 'account')).name
    : null;
  const budgetMap = new Map<string, Map<string, Units>>();
  for (const l of budget.lines) {
    const byMonth = budgetMap.get(l.account) ?? new Map<string, Units>();
    byMonth.set(
      l.period,
      (byMonth.get(l.period) ?? ZERO) + (parseUnits(l.amount) as Units)
    );
    budgetMap.set(l.account, byMonth);
  }
  const actual = await actualsOf(fyo, accounts, months);
  const rows = varianceRows(accounts, months, budgetMap, actual, within);
  const v = (u: Units) => show(u, decimals);
  const out = rows.map((r) => {
    let cb = ZERO;
    let ca = ZERO;
    const periods = r.cells.map((c) => {
      cb += c.budget;
      ca += c.actual;
      return {
        period: c.period,
        budget: v(c.budget),
        actual: v(c.actual),
        variance: v(c.actual - c.budget),
        ...(input.cumulative
          ? {
              cumulativeBudget: v(cb),
              cumulativeActual: v(ca),
              cumulativeVariance: v(ca - cb),
            }
          : {}),
      };
    });
    return {
      account: r.account,
      accountNumber: r.accountNumber,
      rootType: r.rootType,
      isGroup: r.isGroup,
      disabled: r.disabled,
      parentAccount: r.parentAccount,
      level: r.level,
      postedOnGroup: r.postedOnGroup,
      periods,
      total: { budget: v(cb), actual: v(ca), variance: v(ca - cb) },
    };
  });
  const result = {
    budget: budget.name,
    fromPeriod: from,
    toPeriod: to,
    currency: companyCurrency(fyo),
    note: ACTUAL_NOTE,
    rows: out,
  };
  if (input.format !== 'csv') return result;
  const header = [
    'account',
    'accountNumber',
    'rootType',
    'level',
    'isGroup',
    'disabled',
    'period',
    'budget',
    'actual',
    'variance',
    ...(input.cumulative
      ? ['cumulativeBudget', 'cumulativeActual', 'cumulativeVariance']
      : []),
    'postedOnGroup',
  ];
  const csv = [
    csvLine(header),
    ...out.flatMap((r) =>
      r.periods.map((p) =>
        csvLine([
          r.account,
          r.accountNumber,
          r.rootType,
          r.level,
          r.isGroup ? 1 : 0,
          r.disabled ? 1 : 0,
          p.period,
          p.budget,
          p.actual,
          p.variance,
          ...(input.cumulative
            ? [
                (p as Record<string, string>).cumulativeBudget,
                (p as Record<string, string>).cumulativeActual,
                (p as Record<string, string>).cumulativeVariance,
              ]
            : []),
          r.postedOnGroup ? 1 : 0,
        ])
      )
    ),
  ].join('\n');
  return { ...result, csv: `${csv}\n` };
}

export const getBudgetVarianceTool: ReadTool = {
  name: 'get_budget_variance',
  kind: 'read',
  description:
    "Budget against actuals (#43) for a budget, by name: per account and month, the budget, the actual and the variance = actual − budget, with each account's groups up the tree (the sums of their children; rows posted on a group itself are their own row under it, postedOnGroup true) and each row's total for the range; `cumulative` adds the running totals. The actual is the live ledger's net movement in the month in the account's own direction (for a balance sheet account, the movement, not the balance); year-end closing entries are left out for income and expense, so the actuals match the monthly P&L. `note` says so. A disabled account's rows still show, with disabled true. fromPeriod/toPeriod (YYYY-MM) narrow the months; `account` narrows to a subtree. format csv: one row per account and month. Amounts are exact decimal strings in the company currency.",
  input: varianceInput,
  async run(ctx, input: VarianceArgs) {
    return budgetVariance(ctx.fyo, input);
  },
};

export const BUDGET_TOOLS = [
  setBudgetTool,
  getBudgetsTool,
  getBudgetVarianceTool,
];
