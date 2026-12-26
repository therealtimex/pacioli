/**
 * #43: `set_budget`, `get_budgets` and `get_budget_variance` (the rules are
 * in agent-tools/budgets/budgets.ts; lead tools-task r15 and r17).
 */
import { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { fiscalYearOf } from 'models/fiscalYear';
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
  FromWhatIf,
  fromWhatIfJson,
  loadAccounts,
  monthsOf,
  PERIOD,
  readFromWhatIf,
  show,
  spread,
  varianceRows,
} from '../budgets/budgets';
import {
  budgetYear,
  COMPARISON_NOTE,
  compareProjects,
  comparisonCsv,
  ProjectComparison,
  projectActuals,
  projectBudgetLines,
} from '../budgets/projects';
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
import type { CallHandle } from '../store';
import { ReadTool, ToolContext, WriteOutcome, WriteTool } from '../types';
import { dimensionTest } from 'models/baseModels/CostCenter/dimensions';
import { findChartAccount } from './chart';
import {
  dimensionFilterInputs,
  dimensionFilterOf,
  filterEcho,
} from './statements';
import { companyDecimals } from './imports';
import { csvLine } from './vnReports';
import { listApprovalRecords } from '../approvals';
import { lapseOf, recordApprovalEvent } from '../approvalEvents';
import { lapseNow } from '../signInEnd';
import {
  BudgetStanding,
  inForce,
  standingOf,
  standings,
} from '../budgets/budgetApproval';

type Who = { agentId: string; reason: string };

export interface BudgetOut {
  name: string;
  fromDate: string;
  toDate: string;
  description: string | null;
  lines: BudgetLineOut[];
  /** Issue 234 round 3: only when set (promote_whatif). */
  fromWhatIf?: FromWhatIf | string;
}

/** #93: a line's cost centre and project, null when none. */
export interface BudgetLineOut {
  account: string;
  costCenter: string | null;
  project: string | null;
  period: string;
  amount: string;
}

/** A line's order: account, month, cost centre, project (none first). */
export function lineOrder(a: BudgetLineOut, b: BudgetLineOut): number {
  return (
    a.account.localeCompare(b.account) ||
    a.period.localeCompare(b.period) ||
    (a.costCenter ?? '').localeCompare(b.costCenter ?? '') ||
    (a.project ?? '').localeCompare(b.project ?? '')
  );
}

export async function getBudget(
  fyo: Fyo,
  name: string
): Promise<BudgetOut | null> {
  const [row] = (await fyo.db.getAllRaw(BUDGET, {
    fields: ['name', 'fromDate', 'toDate', 'description', 'fromWhatIf'],
    filters: { name },
  })) as Record<string, unknown>[];
  if (!row) return null;
  const decimals = companyDecimals(fyo);
  const lines = (
    (await fyo.db.getAllRaw(BUDGET_LINE, {
      fields: ['account', 'costCenter', 'project', 'period', 'amount'],
      filters: { parent: name, parentSchemaName: BUDGET },
    })) as Record<string, unknown>[]
  )
    .map((l) => ({
      account: l.account as string,
      costCenter: (l.costCenter as string) || null,
      project: (l.project as string) || null,
      period: l.period as string,
      amount: show(parseUnits(String(l.amount ?? '0')) ?? ZERO, decimals),
    }))
    .sort(lineOrder);
  const fromWhatIf = readFromWhatIf(row.fromWhatIf);
  return {
    name: row.name as string,
    fromDate: dateToISO(row.fromDate) ?? String(row.fromDate),
    toDate: dateToISO(row.toDate) ?? String(row.toDate),
    description: (row.description as string) || null,
    lines,
    // Issue 234 round 3: only when set, so every other budget reads as before.
    ...(fromWhatIf === null ? {} : { fromWhatIf }),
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

/**
 * #93: a cost centre or project by name: the name as typed, else one that
 * differs only in letter case (as create_project compares names). Null if
 * none.
 */
export async function dimensionNamed(
  fyo: Fyo,
  schemaName: string,
  typed: string
): Promise<{ name: string; isGroup: boolean } | null> {
  const t = typed.trim();
  const rows = (await fyo.db.getAllRaw(schemaName, {
    fields:
      schemaName === ModelNameEnum.CostCenter ? ['name', 'isGroup'] : ['name'],
  })) as { name: string; isGroup?: unknown }[];
  const r =
    rows.find((x) => x.name === t) ??
    rows.find((x) => x.name.toLowerCase() === t.toLowerCase());
  return r ? { name: r.name, isGroup: Boolean(Number(r.isGroup ?? 0)) } : null;
}

/** #93: a line's optional cost centre and project. */
const lineDimensionInputs = {
  costCenter: s.optional(
    s.string({
      max: 140,
      description:
        "#93: the line's cost centre (list_dimensions): a leaf centre, as on ledger rows; disabled ones are accepted (a budget posts nothing). Only on an income or expense account.",
    })
  ),
  project: s.optional(
    s.string({
      max: 140,
      description:
        "#93: the line's project (list_dimensions), e.g. an event; closed or disabled ones are accepted (a past event's budget stays correctable). Only on an income or expense account. get_project_comparison counts a project's lines whatever the budget or month.",
    })
  ),
};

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
  revises: s.optional(
    s.string({
      min: 1,
      max: 60,
      description:
        'Issue 233: the budget in force (official, or set before budget approvals) this draft revises, for the same fiscal year. Approving the draft makes it official and that one superseded. Leave it out for a budget of its own.',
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
        ...lineDimensionInputs,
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
        ...lineDimensionInputs,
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
    "Draft a budget, or change a draft (#43; issue 233: set_budget only drafts). One fiscal year (fromDate..toDate) in months, by name. Give `name` to create a draft (a name that exists is refused, CONFLICT) or `budget` to change a draft (NOT_FOUND if there is none): its dates, description and lines are replaced. A draft becomes official only when a person approves it: request_approval { schemaName: \"Budget\", name, action: \"confirm\" }; a change after the request makes the request stale. An official, superseded or set-before budget (`status` official, superseded, setBefore: stored before budget approvals) is never changed: CONFLICT (BUDGET_NOT_DRAFT); draft a revision instead, `name` with `revises` (the budget in force it replaces, same fiscal year; approving the revision supersedes it). A draft without `revises` is a budget of its own: it may be official beside others for the year (a company plan and an events budget). discard_budget_draft deletes a draft. Names are trimmed and composed (NFC), stored as typed, and compared ignoring letter case and extra spaces: a name differing from an existing one only so is refused (CONFLICT, naming it), and `budget` finds a budget whatever the case. `lines`: an amount per leaf account and month (YYYY-MM); `annual`: a year's amount per account, spread evenly over the months (the remainder on the last); at least one line in all. #93: a line may name a `costCenter` (a leaf) and a `project` (e.g. an event), on an income or expense account only; get_project_comparison counts a project's lines whatever the budget or month. Amounts are in the company currency at its minor unit, in the account's own direction (an expense's spending, an income's earnings, a balance sheet account's net movement). A recorded configuration change (AuditRecord BudgetAdded / BudgetChanged, with the lines before and after). The result gives `status` (draft) and `revises`. The same budget again is changed false. Refused, each naming its line: a group account (budget its leaves; the report sums them), a disabled account or one in another currency, a month outside the year, an account, month, cost centre and project twice, an unknown or group cost centre, an unknown project, a centre or project on a balance sheet account, an amount finer than the minor unit; and dates that are not one fiscal year.",
  input: setInput,
  run(ctx, input: SetArgs, call) {
    return writeBudget(ctx, input, call);
  },
};

/** Issue 234 round 3: what promote_whatif adds to set_budget's write. */
export interface WriteBudgetOptions {
  /** The tool named on the AuditRecord (default set_budget). */
  tool?: string;
  /** Where a new draft came from; only when creating. */
  fromWhatIf?: FromWhatIf;
}

/**
 * set_budget's write, its rules exactly (issue 234 round 3: promote_whatif
 * writes through it too). A change to a draft that carries fromWhatIf
 * clears it, unless nothing changes (lead's L-2): the AuditRecord's before
 * keeps it.
 */
export async function writeBudget(
  ctx: ToolContext,
  input: SetArgs,
  call: CallHandle,
  opts: WriteBudgetOptions = {}
): Promise<WriteOutcome> {
  {
    const { fyo } = ctx;
    if ((input.name === undefined) === (input.budget === undefined))
      throw fieldError(
        'name',
        'give `name` to create a budget or `budget` to change an existing one (one of the two)'
      );
    const creating = input.name !== undefined;
    if (opts.fromWhatIf && !creating)
      throw new Error('fromWhatIf is set only on a new draft');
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
    // Issue 233 round 2 (L-3, L-4): set_budget changes drafts only.
    const standing = creating ? null : await standingOf(fyo, name);
    if (standing && standing.status !== 'draft')
      throw notDraftError(standing, 'budget');
    // The budget it revises: in force, the same fiscal year.
    let revises = standing?.revises ?? null;
    if (input.revises !== undefined) {
      const found = await findBudgetName(fyo, input.revises);
      const base = found ? await standingOf(fyo, found) : null;
      if (!base)
        throw fieldError(
          'revises',
          `budget "${input.revises}" does not exist (get_budgets)`,
          'NOT_FOUND'
        );
      if (base.name === name)
        throw fieldError('revises', 'a budget cannot revise itself');
      if (!inForce(base))
        throw new AgentToolError(
          'CONFLICT',
          `revises: budget "${base.name}" is ${
            base.status === 'draft'
              ? 'a draft'
              : `superseded${
                  base.supersededBy ? ` by "${base.supersededBy}"` : ''
                }`
          }; a revision revises the budget in force (official, or set before budget approvals).`,
          {
            field: 'revises',
            reason: 'BUDGET_BASE_NOT_IN_FORCE',
            status: base.status,
          }
        );
      if (base.fromDate !== input.fromDate || base.toDate !== input.toDate)
        throw fieldError(
          'fromDate',
          `a revision covers the year of the budget it revises: "${base.name}" is ${base.fromDate} – ${base.toDate}`
        );
      revises = base.name;
    } else if (revises) {
      // Verifier 233b S3-1: a draft keeps what it revises; moved to another
      // year it would supersede that year's budget. Refused as a passed
      // `revises` of another year is.
      const kept = await standingOf(fyo, revises);
      if (
        kept &&
        (kept.fromDate !== input.fromDate || kept.toDate !== input.toDate)
      )
        throw fieldError(
          'fromDate',
          `a revision covers the year of the budget it revises: this draft revises "${kept.name}", ${kept.fromDate} – ${kept.toDate}. Keep its dates, or discard it (discard_budget_draft) and draft a budget of its own.`
        );
    }

    // core2 r165 (P3; Product/UX words-core2-r165 W4): one fiscal year by
    // the year model, so a first year of another length is one; refused
    // naming the year that holds fromDate by both dates.
    const fy = await fiscalYearOf(fyo, input.fromDate);
    if (fy.start !== input.fromDate || fy.end !== input.toDate)
      throw fieldError(
        'toDate',
        `${input.fromDate} – ${input.toDate} isn't one fiscal year: ${
          input.fromDate
        } is in ${
          fy.otherLength ? 'the first fiscal year,' : 'the fiscal year'
        } ${fy.start} – ${fy.end}. A budget covers one whole fiscal year.`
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
        return a;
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
    // #93: a line's cost centre (a leaf, as ledger rows take) and project,
    // only on an income or expense account (only those rows carry them).
    const dimensionsOf = async (
      l: { costCenter?: string; project?: string },
      account: { name: string; rootType: string } | null,
      at: string
    ) => {
      // v2 (verifier R2): found as the comparison finds them, the name
      // as typed, else ignoring letter case; the stored name is kept.
      let costCenter = l.costCenter?.trim() || null;
      let project = l.project?.trim() || null;
      if (costCenter) {
        const c = await dimensionNamed(
          fyo,
          ModelNameEnum.CostCenter,
          costCenter
        );
        if (c) costCenter = c.name;
        if (!c)
          issues.push({
            field: `${at}.costCenter`,
            message: `cost centre "${costCenter}" does not exist (see list_dimensions)`,
          });
        else if (c.isGroup)
          issues.push({
            field: `${at}.costCenter`,
            message: `"${costCenter}" is a group: budget its leaf centres (get_budget_variance by the group sums them)`,
          });
      }
      const p = project
        ? await dimensionNamed(fyo, ModelNameEnum.Project, project)
        : null;
      if (p) project = p.name;
      else if (project)
        issues.push({
          field: `${at}.project`,
          message: `project "${project}" does not exist (see list_dimensions)`,
        });
      if (
        (costCenter || project) &&
        account &&
        account.rootType !== 'Income' &&
        account.rootType !== 'Expense'
      )
        issues.push({
          field: `${at}.${project ? 'project' : 'costCenter'}`,
          message: `"${
            account.name
          }" is a ${account.rootType.toLowerCase()} account: only income and expense lines take a cost centre or project, as on ledger rows`,
        });
      return { costCenter, project };
    };
    const out: {
      account: string;
      costCenter: string | null;
      project: string | null;
      period: string;
      amount: Units;
      at: string;
    }[] = [];
    for (const [i, l] of (input.lines ?? []).entries()) {
      const at = `lines[${i}]`;
      const acc = await accountOf(l.account, `${at}.account`);
      const account = acc?.name ?? null;
      const dims = await dimensionsOf(l, acc, at);
      if (!months.includes(l.period))
        issues.push({
          field: `${at}.period`,
          message: `${l.period} is outside the budget (${months[0]} to ${
            months[months.length - 1]
          })`,
        });
      const amount = parseUnits(l.amount) as Units;
      minor(amount, `${at}.amount`);
      if (account) out.push({ account, ...dims, period: l.period, amount, at });
    }
    for (const [i, a] of (input.annual ?? []).entries()) {
      const at = `annual[${i}]`;
      const acc = await accountOf(a.account, `${at}.account`);
      const account = acc?.name ?? null;
      const dims = await dimensionsOf(a, acc, at);
      const amount = parseUnits(a.amount) as Units;
      minor(amount, `${at}.amount`);
      if (account)
        spread(amount, months.length, decimals).forEach((part, k) =>
          out.push({ account, ...dims, period: months[k], amount: part, at })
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
      const key = [l.account, l.period, l.costCenter, l.project].join('\u0000');
      const first = seen.get(key);
      const dims = [l.costCenter, l.project].filter(Boolean).join(', ');
      if (first)
        issues.push({
          field: l.at,
          message: `${l.account} ${l.period}${
            dims ? ` (${dims})` : ''
          } is also in ${first}: one amount per account, month, cost centre and project`,
        });
      else seen.set(key, l.at);
    }
    if (issues.length) throw validationError(issues);

    const lines = out
      .map((l) => ({
        account: l.account,
        costCenter: l.costCenter,
        project: l.project,
        period: l.period,
        amount: show(l.amount, decimals),
      }))
      .sort(lineOrder);
    const after: BudgetOut = {
      name,
      fromDate: input.fromDate,
      toDate: input.toDate,
      description: input.description ?? null,
      lines,
      ...(opts.fromWhatIf ? { fromWhatIf: opts.fromWhatIf } : {}),
    };
    // Issue 234 round 3 (L-2): the same content again changes nothing and
    // keeps a promoted draft's fromWhatIf; any change clears it.
    const content = (b: BudgetOut) =>
      JSON.stringify({ ...b, fromWhatIf: undefined });
    if (
      before &&
      content(before) === content(after) &&
      revises === (standing?.revises ?? null)
    )
      return {
        result: {
          budget: before,
          changed: false,
          auditRecord: null,
          status: 'draft',
          revises,
        },
        reference: { schemaName: BUDGET, name },
      };

    const values = {
      fromDate: dateFromISO(input.fromDate),
      toDate: dateFromISO(input.toDate),
      description: input.description ?? null,
      status: 'draft',
      revises,
      fromWhatIf: opts.fromWhatIf ? fromWhatIfJson(opts.fromWhatIf) : null,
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
        tool: opts.tool ?? 'set_budget',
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
        status: 'draft',
        revises,
      },
      reference: { schemaName: BUDGET, name },
    };
  }
}

/** Issue 233 round 2: a budget that isn't a draft is never changed. */
function notDraftError(b: BudgetStanding, field: string): AgentToolError {
  const words =
    b.status === 'official'
      ? `is official${b.officialSince ? ` (since ${b.officialSince})` : ''}`
      : b.status === 'superseded'
      ? `was superseded${b.supersededBy ? ` by "${b.supersededBy}"` : ''}`
      : 'was set before budget approvals';
  return new AgentToolError(
    'CONFLICT',
    `${field}: budget "${
      b.name
    }" ${words}; only a draft is changed or discarded.${
      b.status === 'superseded'
        ? ''
        : ` Draft a revision: set_budget { name, revises: "${b.name}", ... }, then request_approval.`
    }`,
    { field, reason: 'BUDGET_NOT_DRAFT', status: b.status }
  );
}

/* ------------------------------------------------------------------ */
/* discard_budget_draft (issue 233 round 2, Product/UX S3-4)           */
/* ------------------------------------------------------------------ */

const discardInput = s.object({
  ...writeFields,
  budget: s.string({
    min: 1,
    max: 60,
    description: 'The draft budget to discard, by name.',
  }),
});

export const discardBudgetDraftTool: WriteTool = {
  name: 'discard_budget_draft',
  kind: 'write',
  description:
    'Issue 233: delete a draft budget (a rejected or stale revision, or one no longer wanted). Only a draft: an official, superseded or set-before budget is CONFLICT (BUDGET_NOT_DRAFT). Its open approvals (pending, or approved and not used) lapse (approval event lapsed, code BUDGET_DISCARDED); rejected ones stay as decided. Recorded as AuditRecord BudgetDiscarded with its lines before. NOT_FOUND when there is none.',
  input: discardInput,
  async run(ctx, input: InferShape<typeof discardInput.shape> & Who, call) {
    const { fyo } = ctx;
    const typed = budgetName(input.budget);
    // A call resumed after the discard was committed: that answer.
    if (
      call.reference?.schemaName === BUDGET &&
      (await fyo.db.exists(
        ModelNameEnum.AuditRecord,
        configAuditName(call.key, call.reference.name)
      ))
    )
      return {
        result: {
          discarded: call.reference.name,
          auditRecord: configAuditName(call.key, call.reference.name),
          lapsed: [],
        },
        reference: call.reference,
      };
    const name = await findBudgetName(fyo, typed);
    const standing = name ? await standingOf(fyo, name) : null;
    if (!name || !standing)
      throw fieldError(
        'budget',
        `budget "${typed}" does not exist (get_budgets)`,
        'NOT_FOUND'
      );
    if (standing.status !== 'draft') throw notDraftError(standing, 'budget');
    const before = await getBudget(fyo, name);
    const lapsed: string[] = [];
    const auditRecord = await withDbTransaction(fyo, async () => {
      for (const a of await listApprovalRecords(fyo, {
        schemaName: BUDGET,
        name,
      })) {
        if (
          a.consumedAt ||
          !(a.status === 'pending' || a.status === 'approved')
        )
          continue;
        if (await lapseOf(fyo, a.id)) continue;
        await recordApprovalEvent(fyo, {
          approval: a.id,
          kind: 'lapsed',
          schemaName: BUDGET,
          name,
          code: 'BUDGET_DISCARDED',
          message: `Budget ${name} was discarded; its approval lapsed.`,
          agentId: input.agentId,
          callKey: call.key,
        });
        lapsed.push(a.id);
      }
      const doc = await fyo.doc.getDoc(BUDGET, name, {
        skipDocumentCache: true,
      });
      await doc.delete();
      const record = await recordConfigAudit(fyo, {
        tool: 'discard_budget_draft',
        kind: 'BudgetDiscarded',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: BUDGET,
        targetName: name,
        before,
        after: null,
      });
      await call.attach(BUDGET, name);
      return record;
    });
    return {
      result: { discarded: name, auditRecord, lapsed },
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
      budgets: [
        {
          ...one,
          ...(await standingFields(fyo, one.name)),
          history: await budgetHistory(fyo, one.name),
        },
      ],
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
      ...(await standingFields(fyo, n)),
    });
  }
  return { budgets };
}

/**
 * Issue 233 round 2: how a budget stands, and its newest approval request
 * (id, status, the decision's reason): a rejected revision shows on its
 * budget's card until it is changed, asked again or discarded.
 */
export async function standingFields(fyo: Fyo, name: string) {
  const st = (await standingOf(fyo, name))!;
  const requests = await listApprovalRecords(fyo, { schemaName: BUDGET, name });
  const newest =
    [...requests].sort(
      (a, b) =>
        (b.requestedAt ?? '').localeCompare(a.requestedAt ?? '') ||
        b.id.localeCompare(a.id)
    )[0] ?? null;
  return {
    status: st.status,
    revises: st.revises,
    approval: st.approval,
    officialSince: st.officialSince,
    approvedBy: st.approvedBy,
    supersededBy: st.supersededBy,
    supersededAt: st.supersededAt,
    request: newest
      ? {
          id: newest.id,
          status: newest.status,
          requestedAt: newest.requestedAt,
          decidedAt: newest.decidedAt,
          approverId: newest.approverId,
          decisionReason: newest.decisionReason,
          lapsed: Boolean(await lapseNow(fyo, newest)),
        }
      : null,
  };
}

export const getBudgetsTool: ReadTool = {
  name: 'get_budgets',
  kind: 'read',
  description:
    'The budgets (#43): name, fromDate, toDate, description, and how many lines and accounts each has. With `name`, that budget with its lines and its history (who changed it, when and why, with the lines before and after). Issue 233: each with `status` (draft, official, superseded, or setBefore: stored before budget approvals, in force and never changed), `revises`, `approval`, `officialSince`, `approvedBy` (the person who approved it), `supersededBy`, `supersededAt`, and `request`, its newest approval request (id, status, decidedAt, approverId, decisionReason, lapsed) or null.',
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

export const FAVOURABLE_NOTE =
  "favourable (issue 233): for an income account, actual above budget is favourable (true) and below it unfavourable (false); for an expense account, actual below budget is favourable and above it unfavourable. null when the variance is 0 (on budget), and always for asset, liability and equity accounts: a movement on a balance sheet account is neither good nor bad by itself. percent = variance ÷ the budget's size × 100, to one decimal (half away from zero), signed as the variance; null when the budget is 0.";

/**
 * Issue 233: variance ÷ |budget| × 100 to one decimal, half away from
 * zero, signed as the variance; null for a budget of 0.
 */
export function variancePercent(variance: Units, budget: Units): string | null {
  if (budget === ZERO) return null;
  const size = budget < ZERO ? -budget : budget;
  const n = variance * 1000n;
  let tenths = n / size;
  const rest = n % size;
  if ((rest < ZERO ? -rest : rest) * 2n >= size) tenths += n < ZERO ? -1n : 1n;
  const a = tenths < ZERO ? -tenths : tenths;
  return `${tenths < ZERO ? '-' : ''}${a / 10n}.${a % 10n}`;
}

/**
 * Issue 233: favourable by the account's side (income above budget,
 * expense below it); null on budget and for balance sheet accounts.
 */
export function varianceFavourable(
  rootType: string,
  variance: Units
): boolean | null {
  if (variance === ZERO) return null;
  if (rootType === 'Income') return variance > ZERO;
  if (rootType === 'Expense') return variance < ZERO;
  return null;
}

export const varianceInput = s.object({
  budget: s.optional(
    s.string({
      max: 60,
      description:
        'The budget, by name. Issue 233: leave it out for the budget in force covering fromPeriod (which is then needed).',
    })
  ),
  fromPeriod: s.optional(periodField("Default the budget's first month.")),
  toPeriod: s.optional(periodField("Default the budget's last month.")),
  account: s.optional(
    s.string({
      max: 200,
      description:
        'Only this account and what is under it (name or code; a group takes its subtree).',
    })
  ),
  ...dimensionFilterInputs,
  cumulative: s.optional(
    s.boolean('Add the running budget, actual and variance from fromPeriod.')
  ),
  ytd: s.optional(
    s.boolean(
      "Issue 233: add the year to date: from the budget's first month (its fiscal year's start) to each month, also when fromPeriod starts later."
    )
  ),
  format: s.optional(
    s.enum(['json', 'csv'] as const, 'csv: one row per account and month.')
  ),
});
export type VarianceArgs = InferShape<typeof varianceInput.shape>;

/**
 * Issue 233 round 2: the budget in force covering `period` (official, or
 * set before budget approvals). None: NOT_FOUND; several (a budget has no
 * scope of its own, so a year may have more than one): CONFLICT naming each.
 */
export async function budgetInForceFor(
  fyo: Fyo,
  period: string
): Promise<string> {
  const covering = [...(await standings(fyo)).values()].filter(
    (b) =>
      inForce(b) &&
      b.fromDate.slice(0, 7) <= period &&
      b.toDate.slice(0, 7) >= period
  );
  if (!covering.length)
    throw fieldError(
      'budget',
      `no budget in force (official, or set before budget approvals) covers ${period}; name one (get_budgets)`,
      'NOT_FOUND'
    );
  if (covering.length > 1)
    throw new AgentToolError(
      'CONFLICT',
      `budget: ${covering.length} budgets in force cover ${period} (${covering
        .map((b) => `"${b.name}"`)
        .join(', ')}); name the one to read`,
      {
        field: 'budget',
        reason: 'SEVERAL_BUDGETS_IN_FORCE',
        budgets: covering.map((b) => ({ name: b.name, status: b.status })),
      }
    );
  return covering[0].name;
}

export async function budgetVariance(fyo: Fyo, input: VarianceArgs) {
  if (input.budget === undefined && input.fromPeriod === undefined)
    throw fieldError(
      'budget',
      'name the budget, or give fromPeriod to read the budget in force covering it'
    );
  const found =
    input.budget === undefined
      ? await budgetInForceFor(fyo, input.fromPeriod!)
      : await findBudgetName(fyo, input.budget);
  const budget = found ? await getBudget(fyo, found) : null;
  if (!budget)
    throw fieldError(
      'budget',
      `budget "${input.budget ?? ''}" does not exist (set_budget)`,
      'NOT_FOUND'
    );
  const st = await standingFields(fyo, budget.name);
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
  // #93: the same cost centre / project filter on the lines and the rows
  // (as the P&L's: a centre takes its descendants; null: none set).
  const dimensions = await dimensionFilterOf(fyo, {
    costCenter: input.costCenter,
    project: input.project,
  });
  const keep = await dimensionTest(fyo, dimensions);
  const budgetMap = new Map<string, Map<string, Units>>();
  for (const l of budget.lines) {
    if (!keep(l)) continue;
    const byMonth = budgetMap.get(l.account) ?? new Map<string, Units>();
    byMonth.set(
      l.period,
      (byMonth.get(l.period) ?? ZERO) + (parseUnits(l.amount) as Units)
    );
    budgetMap.set(l.account, byMonth);
  }
  // Issue 233: with ytd the months from the budget's first, so the year
  // to date counts those before fromPeriod; only from..to are shown.
  const span = input.ytd ? all.filter((m) => m <= to) : months;
  const actual = await actualsOf(fyo, accounts, span, keep);
  const rows = varianceRows(accounts, span, budgetMap, actual, within);
  const v = (u: Units) => show(u, decimals);
  const out = rows.map((r) => {
    const side = (b: Units, a: Units) => ({
      percent: variancePercent(a - b, b),
      favourable: varianceFavourable(r.rootType, a - b),
    });
    let cb = ZERO;
    let ca = ZERO;
    let yb = ZERO;
    let ya = ZERO;
    const periods = [];
    for (const c of r.cells) {
      yb += c.budget;
      ya += c.actual;
      if (c.period < from) continue;
      cb += c.budget;
      ca += c.actual;
      const month = side(c.budget, c.actual);
      const running = side(cb, ca);
      const year = side(yb, ya);
      periods.push({
        period: c.period,
        budget: v(c.budget),
        actual: v(c.actual),
        variance: v(c.actual - c.budget),
        percent: month.percent,
        favourable: month.favourable,
        ...(input.cumulative
          ? {
              cumulativeBudget: v(cb),
              cumulativeActual: v(ca),
              cumulativeVariance: v(ca - cb),
              cumulativePercent: running.percent,
              cumulativeFavourable: running.favourable,
            }
          : {}),
        ...(input.ytd
          ? {
              ytdBudget: v(yb),
              ytdActual: v(ya),
              ytdVariance: v(ya - yb),
              ytdPercent: year.percent,
              ytdFavourable: year.favourable,
            }
          : {}),
      });
    }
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
      total: {
        budget: v(cb),
        actual: v(ca),
        variance: v(ca - cb),
        ...side(cb, ca),
      },
    };
  });
  const result = {
    budget: budget.name,
    // Issue 233 round 2: which version this is.
    version: {
      name: budget.name,
      status: st.status,
      revises: st.revises,
      officialSince: st.officialSince,
      approvedBy: st.approvedBy,
      supersededBy: st.supersededBy,
      request: st.request,
    },
    fromPeriod: from,
    toPeriod: to,
    currency: companyCurrency(fyo),
    filters: filterEcho(dimensions),
    note: ACTUAL_NOTE,
    favourableNote: FAVOURABLE_NOTE,
    ...(input.ytd ? { ytdFrom: all[0] } : {}),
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
    // Issue 233: at the end, so the earlier columns keep their places.
    'percent',
    'favourable',
    ...(input.cumulative ? ['cumulativePercent', 'cumulativeFavourable'] : []),
    ...(input.ytd
      ? ['ytdBudget', 'ytdActual', 'ytdVariance', 'ytdPercent', 'ytdFavourable']
      : []),
  ];
  const flag = (x: boolean | null | undefined) =>
    x === true ? 1 : x === false ? 0 : null;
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
            ? [p.cumulativeBudget, p.cumulativeActual, p.cumulativeVariance]
            : []),
          r.postedOnGroup ? 1 : 0,
          // Issue 233: at the end; favourable 1 / 0, empty for null.
          p.percent,
          flag(p.favourable),
          ...(input.cumulative
            ? [p.cumulativePercent, flag(p.cumulativeFavourable)]
            : []),
          ...(input.ytd
            ? [
                p.ytdBudget,
                p.ytdActual,
                p.ytdVariance,
                p.ytdPercent,
                flag(p.ytdFavourable),
              ]
            : []),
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
    "Budget against actuals (#43) for a budget, by name (issue 233: or, without one, the budget in force covering fromPeriod: official or set before budget approvals; several cover it: CONFLICT, SEVERAL_BUDGETS_IN_FORCE, details.budgets; `version` names the one read: status draft, official, superseded or setBefore, revises, officialSince, approvedBy, supersededBy, its newest approval request): per account and month, the budget, the actual and the variance = actual − budget, with each account's groups up the tree (the sums of their children; rows posted on a group itself are their own row under it, postedOnGroup true) and each row's total for the range; `cumulative` adds the running totals. The actual is the live ledger's net movement in the month in the account's own direction (for a balance sheet account, the movement, not the balance); year-end closing entries are left out for income and expense, so the actuals match the monthly P&L. `note` says so. A disabled account's rows still show, with disabled true. fromPeriod/toPeriod (YYYY-MM) narrow the months; `account` narrows to a subtree; #93: `costCenter` (with the centres under it) and `project` narrow the budget lines and the ledger rows alike (null: those without one), echoed in `filters`. Issue 233: every month, running figure and total also has `percent` (variance ÷ the budget's size × 100, one decimal, signed as the variance; null when the budget is 0) and `favourable` (income above budget or expense below it true, the reverse false; null on budget and always for asset, liability and equity accounts, whose movement is neither good nor bad by itself); `favourableNote` says so. `ytd` adds the year to date per month (ytdBudget, ytdActual, ytdVariance, ytdPercent, ytdFavourable) from the budget's first month, its fiscal year's start (`ytdFrom`), even when fromPeriod starts later; an account with figures only before fromPeriod then has a row. Also at POST /api/agent-tools/finance/budget-variance. format csv: one row per account and month; issue 233's columns come after postedOnGroup (favourable 1, 0 or empty). Amounts are exact decimal strings in the company currency.",
  input: varianceInput,
  async run(ctx, input: VarianceArgs) {
    return budgetVariance(ctx.fyo, input);
  },
};

/* ------------------------------------------------------------------ */
/* get_project_comparison (#93)                                        */
/* ------------------------------------------------------------------ */

export const comparisonInput = s.object({
  projects: s.array(
    s.string({ min: 1, max: 140, description: 'A project, by name.' }),
    {
      min: 1,
      max: 12,
      description:
        'The projects to compare, in order (e.g. ["Festival 2023", "Festival 2024", "Festival 2025"]): each one\'s change is from the one before it. No project twice.',
    }
  ),
  budgets: s.optional(
    s.array(s.string({ min: 1, max: 60, description: 'A budget, by name.' }), {
      min: 1,
      max: 50,
      description:
        'The choice between budgets that overlap: when a project\'s lines sit in two budgets of overlapping fiscal years (e.g. "Original 2025" and "Revised 2025"), which would count twice, name the one to count. Only overlaps are chosen: a budget that overlaps no other always counts. Choosing two of one overlap is refused (CONFLICT), as is choosing none.',
    })
  ),
  format: s.optional(
    s.enum(
      ['json', 'csv'] as const,
      'csv: one row per account (or total) and project.'
    )
  ),
});
export type ComparisonArgs = InferShape<typeof comparisonInput.shape>;

export async function projectComparison(
  fyo: Fyo,
  input: ComparisonArgs
): Promise<ProjectComparison> {
  // Each project by name, letter case ignored (as create_project compares).
  const known = (
    (await fyo.db.getAllRaw(ModelNameEnum.Project, {
      fields: ['name'],
    })) as { name: string }[]
  ).map((r) => r.name);
  const issues: FieldIssue[] = [];
  const projects: string[] = [];
  for (const [i, typed] of input.projects.entries()) {
    const t = typed.trim();
    const name =
      known.find((n) => n === t) ??
      known.find((n) => n.toLowerCase() === t.toLowerCase());
    if (!name) {
      issues.push({
        field: `projects[${i}]`,
        message: `project "${t}" does not exist (see list_dimensions)`,
      });
      continue;
    }
    if (projects.includes(name))
      issues.push({
        field: `projects[${i}]`,
        message: `"${name}" is in the list twice`,
      });
    projects.push(name);
  }
  if (issues.some((x) => /does not exist/.test(x.message)))
    throw new AgentToolError('NOT_FOUND', `projects: ${issues[0].message}`, {
      field: issues[0].field,
      issues,
    });
  if (issues.length) throw validationError(issues);

  // The budgets the caller chose between (v2, S2-1: only an overlap's
  // choice; every other budget counts).
  const chosen = new Set<string>();
  for (const [i, typed] of (input.budgets ?? []).entries()) {
    const found = await findBudgetName(fyo, typed);
    if (!found)
      throw fieldError(
        `budgets[${i}]`,
        `budget "${typed}" does not exist (set_budget)`,
        'NOT_FOUND'
      );
    chosen.add(found);
  }
  const allLines = await projectBudgetLines(fyo, projects);
  const named = [...new Set(allLines.map((l) => l.budget))].sort((a, b) =>
    a.localeCompare(b)
  );
  const dates = new Map<string, { from: string; to: string }>();
  for (const b of named) {
    const one = await getBudget(fyo, b);
    if (one) dates.set(b, { from: one.fromDate, to: one.toDate });
  }
  const dated = (name: string) => ({
    name,
    fromDate: dates.get(name)?.from ?? '',
    toDate: dates.get(name)?.to ?? '',
  });
  // v3 (verifier R1): overlaps are per project. For each listed project,
  // the budgets naming it whose dates overlap (joined) would count it
  // twice (an original and its revision): exactly one of them counts for
  // that project. A budget's lines for any other project are untouched.
  // Two projects overlapping in the same budgets share one entry.
  const overlapping = (x: string, y: string) => {
    const dx = dates.get(x);
    const dy = dates.get(y);
    return Boolean(dx && dy && dx.from <= dy.to && dy.from <= dx.to);
  };
  const byKey = new Map<
    string,
    { projects: string[]; members: string[]; picked: string[] }
  >();
  /** Per project, its overlaps' keys, each budget to its overlap. */
  const overlapOf = new Map<string, Map<string, string>>();
  for (const p of projects) {
    const own = named.filter((b) =>
      allLines.some((l) => l.budget === b && l.project === p)
    );
    const parent = new Map(own.map((b) => [b, b]));
    const root = (b: string): string =>
      parent.get(b) === b ? b : root(parent.get(b)!);
    for (const [i, x] of own.entries())
      for (const y of own.slice(i + 1))
        if (overlapping(x, y)) parent.set(root(y), root(x));
    const groups = new Map<string, string[]>();
    for (const b of own)
      groups.set(root(b), [...(groups.get(root(b)) ?? []), b]);
    const mine = new Map<string, string>();
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      const key = g.join('\u0000');
      const o = byKey.get(key) ?? {
        projects: [],
        members: g,
        picked: g.filter((b) => chosen.has(b)),
      };
      o.projects.push(p);
      byKey.set(key, o);
      for (const b of g) mine.set(b, key);
    }
    overlapOf.set(p, mine);
  }
  const overlaps = [...byKey.values()];
  const unresolved = overlaps.filter((o) => o.picked.length !== 1);
  if (unresolved.length) {
    const o = unresolved[0];
    const names = o.members;
    const list =
      names.length === 2
        ? `${names[0]} and ${names[1]}`
        : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    const years = [...new Set(names.map((n) => budgetYear(dated(n))))];
    const both = names.length === 2 ? 'both' : 'all';
    const who = o.projects.map((p) => `"${p}"`).join(' and ');
    const why =
      o.picked.length > 1
        ? `${o.picked.join(' and ')} were both chosen; choose one of them`
        : `give \`budgets\` with one of them (e.g. ["${
            names[names.length - 1]
          }"]); budgets that overlap no other for a project always count for it`;
    throw new AgentToolError(
      'CONFLICT',
      `budgets: project${o.projects.length > 1 ? 's' : ''} ${who} ${
        o.projects.length > 1 ? 'have' : 'has'
      } lines in ${list}, ${both} for ${years.join(
        ', '
      )}; they would count twice: ${why}.`,
      {
        field: 'budgets',
        issues: [
          { field: 'budgets', message: 'choose one budget of each overlap' },
        ],
        project: o.projects[0],
        budgets: names,
        overlaps: overlaps.map((x) => ({
          projects: x.projects,
          budgets: x.members.map(dated),
        })),
      }
    );
  }
  // A line (budget b, project p) counts unless b is in one of p's overlaps
  // and isn't the one chosen in it.
  const lines = allLines.filter((l) => {
    const key = overlapOf.get(l.project)?.get(l.budget);
    return key === undefined || byKey.get(key)!.picked[0] === l.budget;
  });
  const used = named.filter((b) => lines.some((l) => l.budget === b));
  // v2 (lead's addition): per project, the budgets its lines were summed
  // from, with their dates, so a reader sees what "budget" means.
  const budgetsByProject = projects.map((project) => ({
    project,
    budgets: used
      .filter((b) => lines.some((l) => l.budget === b && l.project === project))
      .map(dated),
  }));
  const accounts = await loadAccounts(fyo);
  const budget = new Map<string, Map<string, Units>>();
  for (const l of lines) {
    const by = budget.get(l.account) ?? new Map<string, Units>();
    by.set(l.project, (by.get(l.project) ?? ZERO) + l.amount);
    budget.set(l.account, by);
  }
  const actual = await projectActuals(fyo, accounts, projects);
  const figures = compareProjects({
    projects,
    accounts,
    budget,
    actual,
    decimals: companyDecimals(fyo),
  });
  const result: ProjectComparison = {
    projects,
    currency: companyCurrency(fyo),
    budgets: used,
    budgetsByProject,
    overlaps: overlaps.map((o) => ({
      projects: o.projects,
      budgets: o.members.map(dated),
      counted: o.picked[0],
    })),
    note: COMPARISON_NOTE,
    ...figures,
  };
  return input.format === 'csv'
    ? { ...result, csv: comparisonCsv(figures, budgetsByProject) }
    : result;
}

export const getProjectComparisonTool: ReadTool = {
  name: 'get_project_comparison',
  kind: 'read',
  description:
    'Projects compared side by side (#93), e.g. an event across years ("Festival 2023", "Festival 2024", "Festival 2025"): per income and expense account, then each section\'s total and the net (income − expense), for each project in the order given: `budget` (the sum of every budget line naming the project, whatever its budget, fiscal year or month; null: no budget), `actual` (every posted ledger row tagged with the project, any date, in the account\'s own direction; closing entries left out), `percentOfBudget` (actual ÷ budget × 100, one decimal) and `change` from the previous project in the list (`amount` and `percent` of the previous actual; null for the first). A project\'s figures are for the whole project, so costs that start in the year before the event count. A project with no rows shows 0. `budgetsByProject` names, per project, the budgets whose lines were summed (name, fromDate, toDate); `budgets` is their union. Refused: an unknown project (NOT_FOUND), one twice; a project with lines in two budgets of overlapping years, unless `budgets` chooses exactly one of them (CONFLICT on `budgets`; `details.overlaps` lists every overlap with the dates of its budgets). Overlaps are per project: a budget that overlaps no other naming the same project always counts for it, and choosing between two budgets drops only the lines of the unchosen one for the projects in that overlap (its lines for other projects still count). `overlaps` in the answer says which one of each overlap was counted. format csv adds `csv`. Amounts are exact decimal strings in the company currency.',
  input: comparisonInput,
  async run(ctx, input: ComparisonArgs) {
    return projectComparison(ctx.fyo, input);
  },
};

export const BUDGET_TOOLS = [
  discardBudgetDraftTool,
  setBudgetTool,
  getBudgetsTool,
  getBudgetVarianceTool,
  getProjectComparisonTool,
];
