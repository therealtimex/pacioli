/**
 * Issue 233 round 2 (task tz1 233b; lead's LEAD-OK-233 L-1..L-4, its scope
 * answer of 2026-12-18; Product/UX PRODUCTUX-233 and -233b-approval): a
 * budget becomes official when a person approves it in the approvals inbox.
 *
 * - **Standing.** `status` on the Budget: `draft` (set_budget makes only
 *   drafts), `official`, `superseded`; empty for a budget stored before this
 *   round: "set before budget approvals", read as in force and never
 *   changed (L-3).
 * - **Revisions.** A draft may name the budget it revises (`revises`, an
 *   official or set-before one of the same year). Approving it supersedes
 *   that one only. A budget has no scope of its own (cost centre and
 *   project are on its lines), so a draft that revises nothing is a budget
 *   of its own: it may be official beside others for the same year, and
 *   the request says so (`officialBeside`).
 * - **The request** is `request_approval { schemaName: "Budget", action:
 *   "confirm" }`: it signs `{ action: "confirm", document: budgetContent }`
 *   (the budget's dates, description, revises and lines), so a draft changed
 *   after the request reads stale, as any document does.
 * - **The decision** is a person's: a Delegate's approve is refused, its
 *   reject allowed (L-2). Approving makes the budget official in the same
 *   transaction, and the approval is used then (makeOfficial).
 */
import { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { getCurrencyMinorUnit } from 'utils/currency';
import { parseUnits, Units, ZERO } from '../decimal';
import { AgentToolError } from '../errors';
import { dateToISO } from '../money';
import {
  BUDGET,
  BUDGET_LINE,
  loadAccounts,
  readFromWhatIf,
  show,
} from './budgets';
import type {
  BudgetApprovalFacts,
  BudgetChange,
  BudgetChangeMonth,
  BudgetStatus,
} from '../viewTypes';

export type { BudgetApprovalFacts, BudgetStatus };

export interface BudgetStanding {
  name: string;
  fromDate: string;
  toDate: string;
  status: BudgetStatus;
  /** The budget this one revises (a draft's, or an official one's). */
  revises: string | null;
  /** The approval that made it official. */
  approval: string | null;
  officialSince: string | null;
  approvedBy: string | null;
  supersededBy: string | null;
  supersededAt: string | null;
}

/** In force: official, or set before budget approvals. */
export const inForce = (s: { status: BudgetStatus }) =>
  s.status === 'official' || s.status === 'setBefore';

const STANDING_FIELDS = [
  'name',
  'fromDate',
  'toDate',
  'status',
  'revises',
  'approval',
  'officialSince',
  'approvedBy',
  'supersededBy',
  'supersededAt',
];

function iso(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function standingOfRow(r: Record<string, unknown>): BudgetStanding {
  const stored = String(r.status ?? '');
  return {
    name: r.name as string,
    fromDate: dateToISO(r.fromDate) ?? String(r.fromDate),
    toDate: dateToISO(r.toDate) ?? String(r.toDate),
    status:
      stored === 'draft' || stored === 'official' || stored === 'superseded'
        ? stored
        : 'setBefore',
    revises: (r.revises as string) || null,
    approval: (r.approval as string) || null,
    officialSince: iso(r.officialSince),
    approvedBy: (r.approvedBy as string) || null,
    supersededBy: (r.supersededBy as string) || null,
    supersededAt: iso(r.supersededAt),
  };
}

/** Every budget's standing, by name. */
export async function standings(
  fyo: Fyo
): Promise<Map<string, BudgetStanding>> {
  const rows = (await fyo.db.getAllRaw(BUDGET, {
    fields: STANDING_FIELDS,
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, unknown>[];
  return new Map(rows.map((r) => [r.name as string, standingOfRow(r)]));
}

/** One budget's standing, or null when there is none of that name. */
export async function standingOf(
  fyo: Fyo,
  name: string
): Promise<BudgetStanding | null> {
  const [row] = (await fyo.db.getAllRaw(BUDGET, {
    fields: STANDING_FIELDS,
    filters: { name },
  })) as Record<string, unknown>[];
  return row ? standingOfRow(row) : null;
}

/**
 * The budgets in force for the year starting `fromDate` (official or set
 * before), other than `except`.
 */
export async function inForceFor(
  fyo: Fyo,
  fromDate: string,
  except: string[] = []
): Promise<BudgetStanding[]> {
  return [...(await standings(fyo)).values()].filter(
    (b) => b.fromDate === fromDate && inForce(b) && !except.includes(b.name)
  );
}

/** A budget line's amount as stored (a Money on a Doc, a string raw). */
function unitsOf(v: unknown): Units {
  const raw =
    v && typeof v === 'object' && 'store' in v
      ? String((v as { store: unknown }).store)
      : String(v ?? '0');
  return parseUnits(raw) ?? ZERO;
}

function decimalsOf(fyo: Fyo): number {
  const currency = (fyo.singles.SystemSettings?.currency as string) ?? 'INR';
  return getCurrencyMinorUnit(currency)?.decimals ?? 2;
}

export interface SignedLine {
  account: string;
  costCenter: string | null;
  project: string | null;
  period: string;
  amount: string;
}

const lineKey = (l: {
  account: string;
  costCenter: string | null;
  project: string | null;
}) => [l.account, l.costCenter ?? '', l.project ?? ''].join('\u0000');

function sortLines(lines: SignedLine[]): SignedLine[] {
  return lines.sort(
    (a, b) =>
      a.account.localeCompare(b.account) ||
      a.period.localeCompare(b.period) ||
      (a.costCenter ?? '').localeCompare(b.costCenter ?? '') ||
      (a.project ?? '').localeCompare(b.project ?? '')
  );
}

/**
 * What a budget's approval signs: its name, dates, description, the budget
 * it revises and its lines (account, cost centre, project, month, amount at
 * the company currency's minor unit), in a fixed order; and (issue 234
 * round 3) fromWhatIf, only when set. Never its status.
 */
export function budgetContent(doc: Doc): Record<string, unknown> {
  const decimals = decimalsOf(doc.fyo);
  const lines = ((doc.lines ?? []) as Doc[]).map((l) => ({
    account: String(l.account ?? ''),
    costCenter: (l.costCenter as string) || null,
    project: (l.project as string) || null,
    period: String(l.period ?? ''),
    amount: show(unitsOf(l.amount), decimals),
  }));
  const fromWhatIf = readFromWhatIf(doc.fromWhatIf);
  return {
    schemaName: BUDGET,
    name: String(doc.name),
    fromDate: dateToISO(doc.fromDate) ?? null,
    toDate: dateToISO(doc.toDate) ?? null,
    description: (doc.description as string) || null,
    revises: (doc.revises as string) || null,
    lines: sortLines(lines),
    // Issue 234 round 3: a promoted draft's provenance, signed only when
    // set, so every other budget's content (and hash) is as before.
    ...(fromWhatIf === null ? {} : { fromWhatIf }),
  };
}

/** A budget's status for the approvals' documentStatus. */
export function budgetDocumentStatus(doc: Doc): string {
  const status = String(doc.status ?? '');
  if (status === 'draft' || status === 'official' || status === 'superseded')
    return status.charAt(0).toUpperCase() + status.slice(1);
  return 'Set before budget approvals';
}

/** Why `confirm` doesn't apply to this budget now: null for a draft. */
export function budgetMismatch(doc: Doc): string | null {
  const status = String(doc.status ?? '');
  if (status === 'draft') return null;
  if (status === 'official' || status === 'superseded') return status;
  return 'set before budget approvals';
}

/**
 * The budget a draft revises, when it is no longer in force (another
 * revision of it was made official since): `{ base, by }`. Null when it
 * revises nothing or its base is still in force.
 */
export async function baseSuperseded(
  fyo: Fyo,
  revises: string | null
): Promise<{ base: string; by: string | null } | null> {
  if (!revises) return null;
  const base = await standingOf(fyo, revises);
  if (!base) return { base: revises, by: null };
  return inForce(base) ? null : { base: revises, by: base.supersededBy };
}

function baseSupersededError(
  label: string,
  gone: { base: string; by: string | null },
  field: string,
  nothing: string
): AgentToolError {
  return new AgentToolError(
    'CONFLICT',
    `${field}: ${label} revises ${gone.base}, which is no longer in force${
      gone.by ? `: ${gone.by} was made official in its place` : ''
    }. ${nothing} Discard this draft (discard_budget_draft), or draft a revision of the budget in force.`,
    {
      field,
      reason: 'BUDGET_BASE_SUPERSEDED',
      revises: gone.base,
      supersededBy: gone.by,
    }
  );
}

/**
 * Verifier 233b S3-1: a revision covers its base's fiscal year. A draft
 * whose dates moved to another year (or a row changed outside Pacioli)
 * would otherwise supersede another year's budget. The refusal names the
 * base's year; null when it revises nothing, its base is gone, or the years
 * match.
 */
export async function revisionYearMismatch(
  fyo: Fyo,
  revises: string | null,
  fromDate: string | null,
  toDate: string | null
): Promise<{ base: string; fromDate: string; toDate: string } | null> {
  if (!revises) return null;
  const base = await standingOf(fyo, revises);
  if (!base) return null;
  return base.fromDate === fromDate && base.toDate === toDate
    ? null
    : { base: base.name, fromDate: base.fromDate, toDate: base.toDate };
}

function yearMismatchError(
  label: string,
  m: { base: string; fromDate: string; toDate: string },
  field: string,
  nothing: string
): AgentToolError {
  return new AgentToolError(
    'VALIDATION_ERROR',
    `${field}: ${label} revises ${m.base}, which is ${m.fromDate} – ${m.toDate}; a revision covers the year of the budget it revises. ${nothing} Change its dates back, or discard it and draft a budget of its own.`,
    { field, reason: 'BUDGET_REVISION_YEAR', revises: m.base }
  );
}

/** request_approval's checks for a budget (after budgetMismatch). */
export async function assertBudgetRequestable(
  fyo: Fyo,
  doc: Doc
): Promise<void> {
  const label = `Budget ${String(doc.name)}`;
  if (!((doc.lines ?? []) as Doc[]).length)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `name: ${label} has no lines. No approval was requested.`,
      { field: 'name' }
    );
  const gone = await baseSuperseded(fyo, (doc.revises as string) || null);
  if (gone)
    throw baseSupersededError(
      label,
      gone,
      'name',
      'No approval was requested.'
    );
  const year = await revisionYearMismatch(
    fyo,
    (doc.revises as string) || null,
    dateToISO(doc.fromDate) ?? null,
    dateToISO(doc.toDate) ?? null
  );
  if (year)
    throw yearMismatchError(label, year, 'name', 'No approval was requested.');
}

/** decideApproval's checks for a budget's approve. */
export async function assertBudgetApprovable(
  fyo: Fyo,
  id: string,
  doc: Doc,
  approverKind: string
): Promise<void> {
  // L-2: a budget is approved by a person, never a Delegate.
  if (approverKind === 'delegate')
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `Approval ${id}: a budget is approved by a person, not a Delegate. Nothing was approved; a Delegate may reject it.`,
      { field: 'approverKind', reason: 'BUDGET_NEEDS_PERSON' }
    );
  const gone = await baseSuperseded(fyo, (doc.revises as string) || null);
  if (gone)
    throw baseSupersededError(
      `Approval ${id}: Budget ${String(doc.name)}`,
      gone,
      'id',
      'Nothing was approved; it can be rejected.'
    );
  const year = await revisionYearMismatch(
    fyo,
    (doc.revises as string) || null,
    dateToISO(doc.fromDate) ?? null,
    dateToISO(doc.toDate) ?? null
  );
  if (year)
    throw yearMismatchError(
      `Approval ${id}: Budget ${String(doc.name)}`,
      year,
      'id',
      'Nothing was approved; it can be rejected.'
    );
}

/**
 * In the decision's transaction: the budget becomes official; the one it
 * revises is superseded by it. Written directly (the fields are read-only
 * on every form, and set_budget refuses to change a budget not a draft).
 */
export async function makeOfficial(
  fyo: Fyo,
  args: { name: string; approval: string; approvedBy: string; at: string }
): Promise<{ superseded: string | null }> {
  const doc = await fyo.doc.getDoc(BUDGET, args.name, {
    skipDocumentCache: true,
  });
  const revises = (doc.revises as string) || null;
  await fyo.db.update(BUDGET, {
    name: args.name,
    status: 'official',
    approval: args.approval,
    officialSince: new Date(args.at),
    approvedBy: args.approvedBy,
  });
  if (revises)
    await fyo.db.update(BUDGET, {
      name: revises,
      status: 'superseded',
      supersededBy: args.name,
      supersededAt: new Date(args.at),
    });
  return { superseded: revises };
}

/* ------------------------------------------------------------------ */
/* What an approval of a budget shows                                  */
/* ------------------------------------------------------------------ */

function signedLines(snapshot: Record<string, unknown>): SignedLine[] {
  const doc = (snapshot?.document ?? {}) as Record<string, unknown>;
  return Array.isArray(doc.lines) ? (doc.lines as SignedLine[]) : [];
}

async function linesOf(fyo: Fyo, name: string): Promise<SignedLine[]> {
  const decimals = decimalsOf(fyo);
  return (
    (await fyo.db.getAllRaw(BUDGET_LINE, {
      fields: ['account', 'costCenter', 'project', 'period', 'amount'],
      filters: { parent: name, parentSchemaName: BUDGET },
    })) as Record<string, unknown>[]
  ).map((l) => ({
    account: l.account as string,
    costCenter: (l.costCenter as string) || null,
    project: (l.project as string) || null,
    period: l.period as string,
    amount: show(unitsOf(l.amount), decimals),
  }));
}

/**
 * The facts of a budget's approval, from what it signed: per account the
 * year in the budget it revises and in this draft, the months that change,
 * the income and expense totals; and how its base and the year stand now.
 */
export async function budgetApprovalFacts(
  fyo: Fyo,
  a: { name: string; snapshot: Record<string, unknown> }
): Promise<BudgetApprovalFacts> {
  const decimals = decimalsOf(fyo);
  const signed = (a.snapshot?.document ?? {}) as Record<string, unknown>;
  const revisesName = (signed.revises as string) || null;
  const all = await standings(fyo);
  const base = revisesName ? all.get(revisesName) ?? null : null;
  const after = signedLines(a.snapshot);
  const before = revisesName ? await linesOf(fyo, revisesName) : null;
  const accounts = await loadAccounts(fyo);

  type Side = { year: Units; months: Map<string, Units> };
  const group = (lines: SignedLine[]) => {
    const m = new Map<string, Side & { line: SignedLine }>();
    for (const l of lines) {
      const k = lineKey(l);
      const g: Side & { line: SignedLine } = m.get(k) ?? {
        year: ZERO,
        months: new Map<string, Units>(),
        line: l,
      };
      const u = unitsOf(l.amount);
      g.year += u;
      g.months.set(l.period, (g.months.get(l.period) ?? ZERO) + u);
      m.set(k, g);
    }
    return m;
  };
  const A = group(after);
  const B = before ? group(before) : null;
  const keys = [...new Set([...A.keys(), ...(B ? B.keys() : [])])].sort();
  const changes: BudgetChange[] = [];
  // Verifier 233b S4-3: counted in accounts, as the Budgets card counts
  // them (one account over several centres or projects is one).
  const seenAccounts = new Set<string>();
  const totals = {
    income: { before: ZERO, after: ZERO },
    expense: { before: ZERO, after: ZERO },
  };
  for (const k of keys) {
    const x = A.get(k);
    const y = B?.get(k);
    const line = (x ?? y)!.line;
    seenAccounts.add(line.account);
    const rootType = accounts.get(line.account)?.rootType ?? null;
    const side =
      rootType === 'Income'
        ? 'income'
        : rootType === 'Expense'
        ? 'expense'
        : null;
    if (side) {
      totals[side].after += x?.year ?? ZERO;
      totals[side].before += y?.year ?? ZERO;
    }
    const periods = [
      ...new Set([...(x?.months.keys() ?? []), ...(y?.months.keys() ?? [])]),
    ].sort();
    const months: BudgetChangeMonth[] = [];
    for (const p of periods) {
      const n = x?.months.get(p) ?? null;
      const o = B ? y?.months.get(p) ?? null : null;
      if (B && (n ?? ZERO) === (o ?? ZERO)) continue;
      months.push({
        period: p,
        before: o === null ? null : show(o, decimals),
        after: n === null ? null : show(n, decimals),
        difference: show((n ?? ZERO) - (o ?? ZERO), decimals),
      });
    }
    if (B && !months.length) continue;
    const yearAfter = x?.year ?? null;
    const yearBefore = B ? y?.year ?? null : null;
    changes.push({
      account: line.account,
      costCenter: line.costCenter,
      project: line.project,
      rootType,
      before: yearBefore === null ? null : show(yearBefore, decimals),
      after: yearAfter === null ? null : show(yearAfter, decimals),
      difference: show((yearAfter ?? ZERO) - (yearBefore ?? ZERO), decimals),
      moved:
        Boolean(B) && x !== undefined && y !== undefined && x.year === y.year,
      months,
    });
  }
  const changing = new Set(changes.map((c) => c.account));
  const amount = (u: Units) => show(u, decimals);
  const pair = (b: Units, n: Units) => ({
    before: B ? amount(b) : null,
    after: amount(n),
    difference: B ? amount(n - b) : null,
  });
  const now = all.get(a.name) ?? null;
  const fromDate = (signed.fromDate as string) || null;
  return {
    name: a.name,
    fromDate,
    toDate: (signed.toDate as string) || null,
    description: (signed.description as string) || null,
    revises: revisesName
      ? {
          name: revisesName,
          status: base?.status ?? null,
          officialSince: base?.officialSince ?? null,
          approvedBy: base?.approvedBy ?? null,
          supersededBy: base?.supersededBy ?? null,
          supersededAt: base?.supersededAt ?? null,
        }
      : null,
    status: now?.status ?? null,
    changes,
    unchanged: [...seenAccounts].filter((x) => !changing.has(x)).length,
    accountsChanging: changing.size,
    totals: {
      income: pair(totals.income.before, totals.income.after),
      expense: pair(totals.expense.before, totals.expense.after),
      net: pair(
        totals.income.before - totals.expense.before,
        totals.income.after - totals.expense.after
      ),
    },
    officialBeside:
      !revisesName && fromDate
        ? [...all.values()]
            .filter(
              (b) => b.fromDate === fromDate && inForce(b) && b.name !== a.name
            )
            .map((b) => b.name)
        : [],
    // Not when this budget is what superseded it (approved and used).
    baseSuperseded:
      revisesName && (!base || (!inForce(base) && base.supersededBy !== a.name))
        ? { base: revisesName, by: base?.supersededBy ?? null }
        : null,
  };
}
