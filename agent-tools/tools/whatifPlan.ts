/**
 * Issue 234 round 3 (RFC research/advisory/10 I6, §5, §7 R3; plan
 * team/task/fp3/plan.md; lead's OK team/task/fp3/LEAD-OK.md):
 * `compare_whatif` and `promote_whatif`.
 *
 * Both are books tools that read a copy: they run in the company's queue on
 * the books' Fyo and open the copy themselves (session.ts withWhatIfFyo, or
 * always a snapshot for promotion, snapshot.ts). Nothing runs as a tool call
 * in the copy, so no copy-side AgentToolCall; compare is a read (no call
 * row); promote writes only what set_budget writes (Budget, BudgetLine, one
 * BudgetAdded AuditRecord) and its own call row.
 *
 * **Not offered to agents.** Like round 2's tools, these stay out of
 * AGENT_TOOLS and the agent route until the lead clears VN-Q15 (a test pins
 * their absence); invokeWhatIfForTest is the test seam.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { dimensionTest } from 'models/baseModels/CostCenter/dimensions';
import { configAuditName } from '../auditLog';
import {
  AccountInfo,
  BUDGET,
  FromWhatIf,
  loadAccounts,
  monthsOf,
  movementsOf,
  PERIOD,
  show,
  actualsOf,
} from '../budgets/budgets';
import { currentCompanyId } from '../companyContext';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { InferShape, s, writeFields } from '../spec';
import type { ReadTool, WriteTool } from '../types';
import {
  budgetFigures,
  compareMonths,
  compareRows,
  Figures,
  LEFT_WORDS,
  MAX_COMPARE_MONTHS,
  mergeAccounts,
  profitOf,
  promoteKeyOf,
  promoteLines,
  whatIfEnvelope,
} from '../whatif/compare';
import { now } from '../whatif/registry';
import { touchCopy, whatIfOpener, withWhatIfFyo } from '../whatif/session';
import { sha256Of, withCopySnapshot } from '../whatif/snapshot';
import {
  budgetInForceFor,
  findBudgetName,
  getBudget,
  standingFields,
  writeBudget,
} from './budgets';
import { findChartAccount } from './chart';
import { companyDecimals } from './imports';
import {
  dimensionFilterInputs,
  dimensionFilterOf,
  filterEcho,
} from './statements';

type Who = { agentId: string; reason: string };

const copyIdInput = (description: string) =>
  s.string({ min: 1, max: 40, description });

const periodInput = (description: string) =>
  s.string({
    min: 7,
    max: 7,
    pattern: PERIOD,
    patternHint: 'must be a month, YYYY-MM',
    description,
  });

export const COMPARE_NOTE =
  "Each figure is the month's net movement in the account's own direction (expense and asset: debit − credit; income, liability and equity: credit − debit), closing entries left out for income and expense, as budgets count. whatIf is the copy's simulated figure; it is never an actual. difference = whatIf − the other side. For a balance sheet account that is the month's movement, not its balance: read_whatif get_balance_sheet gives a copy's balances.";

/** A copy side's figures, read without a tool call in the copy. */
async function copySide(
  books: Fyo,
  copyId: string,
  months: string[],
  keep: Awaited<ReturnType<typeof dimensionTest>>
) {
  return withWhatIfFyo(books, currentCompanyId(), copyId, async (c) => {
    const accounts = await loadAccounts(c.fyo);
    const figures = await actualsOf(c.fyo, accounts, months, keep);
    // Round 2: a read keeps a copy from expiring. Never a held copy (lead
    // A control 6): its file is its evidence.
    if (!c.heldBy.length) touchCopy(c.file);
    return {
      accounts,
      figures,
      whatIf: whatIfEnvelope(c.marker),
      file: c.file,
      heldBy: c.heldBy,
    };
  });
}

/* ------------------------------------------------------------------ */
/* compare_whatif                                                      */
/* ------------------------------------------------------------------ */

const compareInput = s.object({
  copyId: copyIdInput('The what-if copy to compare (list_whatif).'),
  against: s.enum(
    ['actuals', 'budget', 'whatif'] as const,
    "What to compare it with: the books' actuals now, a budget, or another copy."
  ),
  budget: s.optional(
    s.string({
      max: 60,
      description:
        'With against "budget": the budget, by name, whatever its status (a draft, the official one, a superseded one). Left out: the budget in force covering fromPeriod.',
    })
  ),
  otherCopyId: s.optional(
    copyIdInput('With against "whatif": the other copy (list_whatif).')
  ),
  fromPeriod: s.optional(
    periodInput(
      'The first month, YYYY-MM. Needed against actuals or another copy; against a budget, default its first month.'
    )
  ),
  toPeriod: s.optional(
    periodInput(
      'The last month, YYYY-MM (at most 24 months). Needed against actuals or another copy; against a budget, default its last month.'
    )
  ),
  account: s.optional(
    s.string({
      max: 200,
      description:
        'Only this account and what is under it (name or code; a group takes its subtree).',
    })
  ),
  ...dimensionFilterInputs,
});
type CompareArgs = InferShape<typeof compareInput.shape>;

type OtherKey = 'actual' | 'budget' | 'otherWhatIf';

export async function compareWhatIf(books: Fyo, input: CompareArgs) {
  if (input.against === 'whatif' && !input.otherCopyId)
    throw fieldError(
      'otherCopyId',
      'give the other copy to compare with (list_whatif)'
    );
  if (input.against === 'whatif' && input.otherCopyId === input.copyId)
    throw fieldError(
      'otherCopyId',
      'compare a copy with another copy, not with itself'
    );
  if (input.against !== 'whatif' && input.otherCopyId !== undefined)
    throw fieldError('otherCopyId', 'only with against "whatif"');
  if (input.against !== 'budget' && input.budget !== undefined)
    throw fieldError('budget', 'only with against "budget"');

  let months: string[];
  let budget: Awaited<ReturnType<typeof getBudget>> = null;
  if (input.against === 'budget') {
    if (input.budget === undefined && input.fromPeriod === undefined)
      throw fieldError(
        'budget',
        'name the budget, or give fromPeriod to compare with the budget in force covering it'
      );
    const found =
      input.budget === undefined
        ? await budgetInForceFor(books, input.fromPeriod!)
        : await findBudgetName(books, input.budget);
    budget = found ? await getBudget(books, found) : null;
    if (!budget)
      throw fieldError(
        'budget',
        `budget "${input.budget ?? ''}" does not exist (get_budgets)`,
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
    months = all.filter((m) => m >= from && m <= to);
  } else {
    if (input.fromPeriod === undefined || input.toPeriod === undefined)
      throw fieldError(
        input.fromPeriod === undefined ? 'fromPeriod' : 'toPeriod',
        'give the months to compare (fromPeriod and toPeriod, YYYY-MM) when comparing with actuals or another copy'
      );
    if (input.toPeriod < input.fromPeriod)
      throw fieldError(
        'toPeriod',
        `must be on or after fromPeriod (${input.fromPeriod})`
      );
    const span = compareMonths(input.fromPeriod, input.toPeriod);
    if (!span)
      throw fieldError(
        'toPeriod',
        `at most ${MAX_COMPARE_MONTHS} months at a time`
      );
    months = span;
  }

  const booksAccounts = await loadAccounts(books);
  const within = input.account
    ? (await findChartAccount(books, input.account, 'account')).name
    : null;
  const dimensions = await dimensionFilterOf(books, {
    costCenter: input.costCenter,
    project: input.project,
  });
  const keep = await dimensionTest(books, dimensions);
  const decimals = companyDecimals(books);
  const v = (u: Units) => show(u, decimals);

  const copy = await copySide(books, input.copyId, months, keep);
  let other: Figures;
  let otherKey: OtherKey;
  let against: Record<string, unknown>;
  let otherAccounts: Map<string, AccountInfo>[] = [];
  if (input.against === 'actuals') {
    other = await actualsOf(books, booksAccounts, months, keep);
    otherKey = 'actual';
    against = {
      kind: 'actuals',
      simulated: false,
      readAt: now().toISOString(),
    };
  } else if (input.against === 'budget') {
    const b = budget!;
    other = budgetFigures(
      b.lines
        .filter((l) => keep(l))
        .map((l) => ({
          account: l.account,
          period: l.period,
          amount: parseUnits(l.amount) as Units,
        }))
    );
    otherKey = 'budget';
    const st = await standingFields(books, b.name);
    const from = b.fromWhatIf ?? null;
    against = {
      kind: 'budget',
      simulated: false,
      name: b.name,
      status: st.status,
      revises: st.revises,
      officialSince: st.officialSince,
      approvedBy: st.approvedBy,
      ...(from ? { fromWhatIf: from } : {}),
      // Q6: a budget promoted from this copy: is the copy still the file
      // it was promoted from? Hashed, never opened.
      ...(from && typeof from !== 'string' && from.copyId === input.copyId
        ? {
            evidence:
              (await sha256Of(copy.file)) === from.copySha256
                ? 'unchanged'
                : 'changed',
          }
        : {}),
    };
  } else {
    const second = await copySide(books, input.otherCopyId!, months, keep);
    other = second.figures;
    otherAccounts = [second.accounts];
    otherKey = 'otherWhatIf';
    against = { kind: 'whatif', simulated: true, whatIf: second.whatIf };
  }

  const accounts = mergeAccounts(
    booksAccounts,
    copy.accounts,
    ...otherAccounts
  );
  const rows = compareRows(accounts, months, copy.figures, other, within);
  const side = (whatIf: Units, o: Units) => ({
    whatIf: v(whatIf),
    [otherKey]: v(o),
    difference: v(whatIf - o),
  });
  const pa = profitOf(accounts, months, copy.figures, within);
  const pb = profitOf(accounts, months, other, within);
  let ta = ZERO;
  let tb = ZERO;
  const profitPeriods = months.map((m) => {
    ta += pa.get(m)!;
    tb += pb.get(m)!;
    return { period: m, ...side(pa.get(m)!, pb.get(m)!) };
  });
  return {
    whatIf: copy.whatIf,
    against,
    fromPeriod: months[0],
    toPeriod: months[months.length - 1],
    currency: companyCurrency(books),
    filters: filterEcho(dimensions),
    note: COMPARE_NOTE,
    rows: rows.map((r) => {
      let a = ZERO;
      let b = ZERO;
      const periods = r.cells.map((c) => {
        a += c.whatIf;
        b += c.other;
        return { period: c.period, ...side(c.whatIf, c.other) };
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
        total: side(a, b),
      };
    }),
    profit: { periods: profitPeriods, total: side(ta, tb) },
  };
}

export const compareWhatIfTool: ReadTool = {
  name: 'compare_whatif',
  kind: 'read',
  description:
    'Issue 234: compare a what-if copy with the books\' actuals now (against "actuals"), a budget ("budget": by name, or the one in force covering fromPeriod) or another copy ("whatif"), per account and month: each leaf with a figure on either side and its groups up the tree, as get_budget_variance shows them, then income − expense (profit). Every figure is the month\'s net movement in the account\'s own direction, closing entries left out for income and expense. The copy\'s figure is whatIf (simulated, never an actual); the other side\'s is actual, budget or otherWhatIf, named for what it is; difference = whatIf − it. Each copy side carries the copy\'s whatIf envelope (simulated: true). fromPeriod and toPeriod are needed against actuals or another copy, at most 24 months. A copy a draft budget was promoted from is read from a snapshot and stays unchanged.',
  input: compareInput,
  async run(ctx, input: CompareArgs) {
    return compareWhatIf(ctx.fyo, input);
  },
};

/* ------------------------------------------------------------------ */
/* promote_whatif                                                      */
/* ------------------------------------------------------------------ */

export const MAX_PROMOTE_LINES = 5000;

const promoteInput = s.object({
  ...writeFields,
  copyId: copyIdInput('The what-if copy to promote (list_whatif).'),
  name: s.string({
    min: 1,
    max: 60,
    description:
      'The new draft budget\'s name, e.g. "Plan 2027 (hire two)": promotion always makes a new draft (a name that exists is refused, CONFLICT).',
  }),
  revises: s.optional(
    s.string({
      min: 1,
      max: 60,
      description:
        'The budget in force this draft would replace (same fiscal year), as set_budget takes it.',
    })
  ),
  fromDate: s.date("The fiscal year's first day."),
  toDate: s.date("The fiscal year's last day: one fiscal year."),
  description: s.optional(s.string({ max: 2000 })),
  accounts: s.optional(
    s.enum(
      ['profitAndLoss', 'all'] as const,
      'profitAndLoss (default): income and expense accounts; all: every root type, a balance sheet account by its monthly net movement.'
    )
  ),
  byDimension: s.optional(
    s.boolean(
      'One line per cost centre and project as well (income and expense only). Default false: one line per account and month.'
    )
  ),
});
type PromoteArgs = InferShape<typeof promoteInput.shape> & Who;

export const PROMOTE_NEXT =
  'A person makes it official: request_approval { schemaName: "Budget", name, action: "confirm" }. A Delegate can\'t approve a budget.';

async function promoteBooks(books: Fyo) {
  const costCenters = new Map(
    (
      (await books.db.getAllRaw(ModelNameEnum.CostCenter, {
        fields: ['name', 'isGroup'],
      })) as { name: string; isGroup: unknown }[]
    ).map((r) => [r.name, { isGroup: Boolean(Number(r.isGroup ?? 0)) }])
  );
  const projects = new Set(
    (
      (await books.db.getAllRaw(ModelNameEnum.Project, {
        fields: ['name'],
      })) as { name: string }[]
    ).map((r) => r.name)
  );
  return {
    accounts: await loadAccounts(books),
    currency: companyCurrency(books),
    costCenters,
    projects,
    decimals: companyDecimals(books),
  };
}

export const promoteWhatIfTool: WriteTool = {
  name: 'promote_whatif',
  kind: 'write',
  description:
    "Issue 234: make a new draft budget in the books from a what-if copy, for one fiscal year (fromDate..toDate): one line per account and month (byDimension: per cost centre and project too) from the copy's net movements, in the account's own direction, closing entries left out for income and expense, as get_budget_variance counts. accounts: profitAndLoss (default) or all. Written through set_budget's own rules and record (AuditRecord BudgetAdded, tool promote_whatif). The draft carries fromWhatIf { copyId, sourceSha256, copySha256, runAt }: copySha256 is the copy file's sha256, read from a snapshot so the file never changes. Figures a budget line can't take in the books (a group, disabled or other-currency account, an account, cost centre or project the books don't have) are set aside in left, with the reason and figures; months that net to exactly 0 are listed in zeroMonths; totals add up copy + rounding = promoted + left (rounding: what rounding each month to the minor unit added). Nothing posts. The copy is kept unchanged as the draft's evidence until the draft is approved or discarded (WHATIF_HELD). Only a person makes it official: request_approval { schemaName: \"Budget\", action: \"confirm\" }; a Delegate's approve is refused.",
  input: promoteInput,
  async run(ctx, input: PromoteArgs, call) {
    const books = ctx.fyo;
    // A call resumed after its budget was committed (a crash before the
    // call row completed): set_budget's answer for that draft, read from
    // the books. The copy is not read again (it may have changed or gone),
    // so left, totals and the rest aren't recomputed: resumed says so.
    if (
      call.reference?.schemaName === BUDGET &&
      (await books.db.exists(
        ModelNameEnum.AuditRecord,
        configAuditName(call.key, call.reference.name)
      ))
    ) {
      const done = await writeBudget(
        ctx,
        { ...input, name: call.reference.name, lines: [] },
        call,
        { tool: 'promote_whatif' }
      );
      return {
        ...done,
        result: {
          ...(done.result as Record<string, unknown>),
          resumed: true,
          next: PROMOTE_NEXT,
        },
      };
    }
    const months = monthsOf(input.fromDate, input.toDate);
    const target = await promoteBooks(books);
    const byDimension = input.byDimension ?? false;
    const scope = input.accounts ?? 'profitAndLoss';
    // Lead's A controls: always a snapshot; the copy hashed before and
    // after the backup and after the snapshot is gone, before any write.
    const read = await withCopySnapshot(
      books,
      currentCompanyId(),
      input.copyId,
      whatIfOpener(),
      async (c) => {
        const accounts = await loadAccounts(c.fyo);
        const movements = await movementsOf(
          c.fyo,
          accounts,
          months,
          undefined,
          promoteKeyOf(accounts, byDimension)
        );
        return { accounts, movements, marker: c.marker };
      }
    );
    const { accounts, movements, marker } = read.value;
    const p = promoteLines(movements, accounts, target, months, scope);
    if (p.lines.length > MAX_PROMOTE_LINES)
      throw fieldError(
        byDimension ? 'byDimension' : 'accounts',
        `the copy gives ${p.lines.length} budget lines, more than ${MAX_PROMOTE_LINES}: promote without byDimension, or with accounts "profitAndLoss"`
      );
    const v = (u: Units) => show(u, target.decimals);
    const fromWhatIf: FromWhatIf = {
      copyId: marker.copyId,
      sourceSha256: marker.sourceSha256,
      copySha256: read.copySha256,
      runAt: now().toISOString(),
    };
    const written = await writeBudget(
      ctx,
      {
        idempotencyKey: input.idempotencyKey,
        agentId: input.agentId,
        reason: input.reason,
        name: input.name,
        revises: input.revises,
        fromDate: input.fromDate,
        toDate: input.toDate,
        description: input.description,
        lines: p.lines.map((l) => ({
          account: l.account,
          ...(l.costCenter ? { costCenter: l.costCenter } : {}),
          ...(l.project ? { project: l.project } : {}),
          period: l.period,
          amount: v(l.amount),
        })),
      },
      call,
      { tool: 'promote_whatif', fromWhatIf }
    );
    return {
      result: {
        ...(written.result as Record<string, unknown>),
        whatIf: whatIfEnvelope(marker),
        accounts: scope,
        byDimension,
        left: p.left.map((l) => ({
          account: l.account,
          costCenter: l.costCenter,
          project: l.project,
          rootType: l.rootType,
          reason: l.reason,
          why: LEFT_WORDS[l.reason],
          year: v(l.year),
          months: l.months.map((m) => ({
            period: m.period,
            amount: v(m.amount),
          })),
        })),
        zeroMonths: p.zeroMonths,
        rounded: p.rounded.map((r) => ({
          ...r,
          from: formatUnits(r.from),
          to: v(r.to),
        })),
        totals: p.totals.map((t) => ({
          rootType: t.rootType,
          copy: v(t.copy),
          promoted: v(t.promoted),
          left: v(t.left),
          rounding: v(t.rounding),
        })),
        next: PROMOTE_NEXT,
      },
      reference: written.reference,
    };
  },
};

/** Prepared for activation; intentionally absent from the agent registry. */
export const WHATIF_PLAN_TOOLS = [
  compareWhatIfTool,
  promoteWhatIfTool,
] as const;
