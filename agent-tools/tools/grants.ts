/**
 * #105 105-2c (plan-105 §2, "History, readable by a viewer (#95)";
 * Product/UX words-105-2c with its S4s): a private foundation's grants,
 * read. `get_grants` lists them (with Part XIV for a fiscal year) and
 * `get_grant` gives one with its entries; the view `/api/view/grants`
 * serves both to the owner, an approver and a viewer. Nothing is written.
 *
 * Everything counted comes from core r143's Grant record
 * (models/foundation/grants.ts): `grantStates` (posted entries only) and
 * `grantsPartXIV`. What waits for approval is read here, from the grant's
 * entries that aren't posted or cancelled, so the list shows it.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { fiscalYearOf } from 'models/fiscalYear';
import {
  amountWords,
  bookedAmount,
  EntryLine,
  GrantEntryKind,
  grantHistoryWords,
  grantsPartXIV,
  GrantState,
  grantStates,
  partXIV3bWords,
} from 'models/foundation/grants';
import { accountRows } from 'models/foundation/valuations';
import {
  organizationTypeHistory,
  PRIVATE_FOUNDATION,
  storedOrganizationType,
} from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import { formatOwnerAmount, fromCents, toCents } from 'regional/forms/us990';
import { storedCalendarDate } from 'utils/dates';
import { AgentToolError } from '../errors';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { commitmentApproval } from './grantDrafts';
import { fiscalYearRange } from './us990';

const cents = (m: Money) => fromCents(toCents(m.round(2).toString()));
const day = (v: unknown) =>
  v instanceof Date
    ? storedCalendarDate(v) ?? ''
    : String(v ?? '').slice(0, 10);

/* ------------------------------------------------------------------ */
/* The words (Product/UX words-105-2c and its S4s)                     */
/* ------------------------------------------------------------------ */

const KIND_WORDS: Record<GrantEntryKind, string> = {
  commitment: 'Commitment',
  payment: 'Payment',
  reduction: 'Reduction',
};

/** S4-4: the form's order, as r194's CSV. */
export function grantCodesWords(relationship: string, status: string) {
  const r = relationship === 'None' ? 'none' : relationship.toLowerCase();
  return `relationship: ${r}; status: ${status}`;
}

/** S4-1, S4-2, Q1: the list's headline. */
export function grantsHeadline(t: {
  counted: number;
  awaiting: number;
  approved: Money;
  paid: Money;
  reduced: Money;
  left: Money;
}) {
  const parts = [
    `${amountWords(t.approved)} approved`,
    `${amountWords(t.paid)} paid`,
    ...(t.reduced.isZero() ? [] : [`${amountWords(t.reduced)} reduced`]),
    `${amountWords(t.left)} left to pay`,
  ];
  const head = t.counted
    ? `${t.counted} grant${t.counted === 1 ? '' : 's'}: ${parts.join(', ')}`
    : '';
  const waiting =
    t.awaiting === 1
      ? "1 more is waiting for its commitment entry to be approved, so it isn't counted yet"
      : `${t.awaiting} more are waiting for their commitment entries to be approved, so they aren't counted yet`;
  if (!t.awaiting) return `${head}.`;
  if (!t.counted)
    return t.awaiting === 1
      ? "1 grant is waiting for its commitment entry to be approved, so it isn't counted yet."
      : `${t.awaiting} grants are waiting for their commitment entries to be approved, so they aren't counted yet.`;
  return `${head}; ${waiting}.`;
}

/** words-105-2c §1 and S4-6: none yet; a viewer can't approve. */
export function noGrantsWords(viewer = false) {
  return viewer
    ? 'No grants recorded yet.'
    : 'No grants recorded yet. When the board approves a grant, ask your agent to record it; the commitment entry comes to you to approve.';
}

/** S4-5: an entry's line. */
export function entryLineWords(e: {
  kind: GrantEntryKind;
  entry: string | null;
  date: string;
  amount: Money | null;
  state: EntryState;
}) {
  // 105-2b: a reduction on a grant paid on approval, recorded with no entry.
  if (e.state === 'recorded')
    return [
      KIND_WORDS[e.kind],
      e.date,
      ...(e.amount ? [amountWords(e.amount)] : []),
      'recorded with no entry (nothing was booked as payable)',
    ].join(', ');
  const state =
    e.state === 'posted'
      ? 'posted'
      : e.state === 'waiting'
      ? 'waiting for approval'
      : 'cancelled, not counted';
  return [
    `${KIND_WORDS[e.kind]} ${e.entry ?? ''}`,
    e.date,
    ...(e.amount ? [amountWords(e.amount)] : []),
    state,
  ].join(', ');
}

/** S4-7: the list, for a company that was never a private foundation. */
export const neverFoundationWords = (company: string) =>
  `Grants are for a private foundation's books: ${company} has never been one (Settings, Type of organization).`;

export const grantNotFoundWords = (name: string) =>
  `There's no grant ${name}. Ask for the list of grants to see their names.`;

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

async function everFoundation(fyo: Fyo) {
  if ((await storedOrganizationType(fyo)) === PRIVATE_FOUNDATION) return true;
  return (await organizationTypeHistory(fyo)).some(
    (h) => h.toType === PRIVATE_FOUNDATION || h.fromType === PRIVATE_FOUNDATION
  );
}

async function refuseNeverFoundation(fyo: Fyo) {
  if (await everFoundation(fyo)) return;
  const company = String(
    (await fyo.getValue('AccountingSettings', 'companyName')) ?? 'This company'
  );
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    neverFoundationWords(company),
    { reason: 'NOT_A_FOUNDATION' }
  );
}

type EntryState = 'posted' | 'waiting' | 'cancelled' | 'recorded';

interface EntryRead {
  kind: GrantEntryKind;
  entry: string | null;
  date: string;
  amount: Money | null;
  state: EntryState;
}

/** A grant's entries as they stand, each with what it books for the grant. */
async function entriesOf(
  fyo: Fyo,
  rows: Awaited<ReturnType<typeof accountRows>>,
  grant: string,
  grantee: string
): Promise<EntryRead[]> {
  const links = (await fyo.db.getAllRaw(ModelNameEnum.GrantEntry, {
    fields: ['kind', 'journalEntry', 'amount', 'date', 'idx'],
    filters: { parent: grant },
    orderBy: 'idx',
    order: 'asc',
  })) as {
    kind: GrantEntryKind;
    journalEntry: string | null;
    amount?: unknown;
    date?: unknown;
  }[];
  const heads = new Map<string, Record<string, unknown>>();
  for (const l of links) {
    if (!l.journalEntry) continue;
    const [h] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['name', 'date', 'submitted', 'cancelled'],
      filters: { name: l.journalEntry },
    })) as Record<string, unknown>[];
    if (h) heads.set(l.journalEntry, h);
  }
  const committed = links.some((l) => {
    const h = l.journalEntry ? heads.get(l.journalEntry) : undefined;
    return l.kind === 'commitment' && h && !h.cancelled;
  });
  const out: EntryRead[] = [];
  for (const l of links) {
    // 105-2b: a reduction recorded with no entry carries its own amount and
    // date; it counts as soon as it's recorded.
    if (!l.journalEntry) {
      out.push({
        kind: l.kind,
        entry: null,
        date: day(l.date),
        amount: l.amount == null ? null : fyo.pesa(String(l.amount)),
        state: 'recorded',
      });
      continue;
    }
    const h = heads.get(l.journalEntry);
    if (!h) continue;
    const lines: EntryLine[] = (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
        fields: ['account', 'debit', 'credit', 'party'],
        filters: { parent: l.journalEntry },
      })) as Record<string, unknown>[]
    ).map((r) => ({
      account: String(r.account ?? ''),
      debit: fyo.pesa(String(r.debit ?? 0)),
      credit: fyo.pesa(String(r.credit ?? 0)),
      party: String(r.party ?? ''),
    }));
    out.push({
      kind: l.kind,
      entry: l.journalEntry,
      date: day(h.date),
      amount: bookedAmount(fyo, rows, lines, l.kind, grantee, committed),
      state: h.cancelled ? 'cancelled' : h.submitted ? 'posted' : 'waiting',
    });
  }
  return out;
}

/** Product/UX words-105-2b gap 1: a rejected commitment says so here too. */
const historyOf = async (fyo: Fyo, g: GrantState) => {
  const rejected = (await commitmentApproval(fyo, g)).rejected;
  return { history: grantHistoryWords(g, { rejected }), rejected };
};

/**
 * #105-7 (g105 S4; Product/UX words-105-7): a viewer can't ask an agent to
 * discard a rejected commitment, so its line stops at "isn't counted".
 */
export function viewerRejectedWords(row: {
  approvedOn: string;
  amount: string;
}): string {
  return `Approved by the board ${row.approvedOn} · ${formatOwnerAmount(
    toCents(row.amount)
  )} · its commitment entry was rejected, so it isn't counted.`;
}

/** A grants answer (list or one) as a viewer reads it. */
export function forViewer<
  T extends {
    rejected?: boolean;
    approvedOn: string;
    amount: string;
    history: string;
  }
>(row: T): T {
  return row.rejected ? { ...row, history: viewerRejectedWords(row) } : row;
}

const rowOf = (
  g: GrantState,
  { history, rejected }: { history: string; rejected: boolean }
) => ({
  grant: g.name,
  grantee: g.grantee,
  relationship: g.relationship,
  recipientStatus: g.recipientStatus,
  codes: grantCodesWords(g.relationship, g.recipientStatus),
  purpose: g.purpose,
  approvedOn: g.approvedOn,
  amount: cents(g.amount),
  paid: cents(g.paid),
  reduced: cents(g.reduced),
  left: cents(g.left),
  awaiting: g.awaiting,
  /** Its commitment entry was rejected (it counts nowhere). */
  rejected,
  history,
});

const xivRow = (
  r: Awaited<ReturnType<typeof grantsPartXIV>>['paid'][number]
) => ({
  grant: r.grant,
  recipient: r.recipient,
  codes: grantCodesWords(r.relationship, r.recipientStatus),
  purpose: r.purpose,
  amount: cents(r.amount),
});

export async function grantsOf(
  ctx: ToolContext,
  input: { fiscalYear?: string }
) {
  const { fyo } = ctx;
  await refuseNeverFoundation(fyo);
  const states = await grantStates(fyo);
  const grants = [];
  for (const g of states)
    grants.push({
      ...rowOf(g, await historyOf(fyo, g)),
      waiting: cents(g.waiting),
    });
  const waitingTotal = states.reduce((t, g) => t.add(g.waiting), fyo.pesa(0));
  const counted = states.filter((g) => !g.awaiting);
  const sum = (f: (g: GrantState) => Money) =>
    counted.reduce((t, g) => t.add(f(g)), fyo.pesa(0));
  const totals = {
    counted: counted.length,
    awaiting: states.length - counted.length,
    approved: sum((g) => g.amount),
    paid: sum((g) => g.paid),
    reduced: sum((g) => g.reduced),
    left: sum((g) => g.left),
  };
  const headline = states.length ? grantsHeadline(totals) : noGrantsWords();
  let partXIV = null;
  if (input.fiscalYear) {
    const range = await fiscalYearRange(fyo, Number(input.fiscalYear));
    const xiv = await grantsPartXIV(fyo, range.fromDate, range.toDate);
    partXIV = {
      fiscalYear: input.fiscalYear,
      fromDate: range.fromDate,
      toDate: range.toDate,
      line3aHeading: `Part XIV for ${input.fiscalYear}, line 3a (paid in the year)`,
      line3a: xiv.paid.map(xivRow),
      line3bHeading: `Part XIV for ${input.fiscalYear}, line 3b (approved in the year, not paid by its end)`,
      line3b: xiv.approvedNotPaid.map(xivRow),
      line3bWords: partXIV3bWords(input.fiscalYear),
    };
  }
  return {
    headline,
    totals: {
      counted: totals.counted,
      awaiting: totals.awaiting,
      approved: cents(totals.approved),
      paid: cents(totals.paid),
      reduced: cents(totals.reduced),
      left: cents(totals.left),
      waiting: cents(waitingTotal),
    },
    grants,
    partXIV,
  };
}

export async function grantOf(ctx: ToolContext, name: string) {
  const { fyo } = ctx;
  const state = (await grantStates(fyo)).find((g) => g.name === name);
  if (!state)
    throw new AgentToolError('NOT_FOUND', grantNotFoundWords(name), {
      field: 'name',
    });
  const rows = await accountRows(fyo);
  const entries = await entriesOf(fyo, rows, state.name, state.grantee);
  // Part XIV in each fiscal year the grant is in: its approval's, and each
  // posted payment's.
  const years = new Map<string, { fromDate: string; toDate: string }>();
  for (const d of [state.approvedOn, ...state.payments.map((p) => p.date)]) {
    const fy = await fiscalYearOf(fyo, d);
    const fromDate = fy.start;
    years.set(fromDate.slice(0, 4), { fromDate, toDate: fy.end });
  }
  const partXIV = [];
  for (const [year, range] of [...years.entries()].sort()) {
    const xiv = await grantsPartXIV(fyo, range.fromDate, range.toDate);
    const a = xiv.paid.find((r) => r.grant === name);
    const b = xiv.approvedNotPaid.find((r) => r.grant === name);
    if (!a && !b) continue;
    partXIV.push({
      fiscalYear: year,
      line3a: a ? cents(a.amount) : null,
      line3b: b ? cents(b.amount) : null,
      words: `${year}: ${[
        ...(a ? [`line 3a ${amountWords(a.amount)}`] : []),
        ...(b ? [`line 3b ${amountWords(b.amount)}`] : []),
      ].join('; ')}`,
    });
  }
  const notes = (
    (await fyo.db.getAllRaw(ModelNameEnum.Grant, {
      fields: ['notes'],
      filters: { name },
    })) as { notes?: string }[]
  )[0]?.notes;
  return {
    ...rowOf(state, await historyOf(fyo, state)),
    waiting: cents(state.waiting),
    notes: notes ?? null,
    entries: entries.map((e) => ({
      kind: e.kind,
      entry: e.entry,
      date: e.date,
      amount: e.amount ? cents(e.amount) : null,
      state: e.state,
      words: entryLineWords(e),
    })),
    partXIV,
  };
}

/* ------------------------------------------------------------------ */
/* The tools                                                           */
/* ------------------------------------------------------------------ */

const grantsInput = s.object({
  fiscalYear: s.optional(
    s.string({
      pattern: /^\d{4}$/,
      patternHint: 'the calendar year the fiscal year begins in, e.g. 2026',
      description:
        "With it, the list adds that fiscal year's Form 990-PF Part XIV lines 3a and 3b.",
    })
  ),
});

export const getGrants: ReadTool = {
  name: 'get_grants',
  kind: 'read',
  description:
    "#105 (US private foundations, preview): the foundation's grants, as recorded (Grant, 105-2a). `headline` in words; `totals` (approved, paid, reduced, left, and `waiting` for approval) count grants whose commitment entry is posted, and posted payments and reductions only. Each grant: grantee, relationship and recipient status (`codes`, the form's order), purpose, approvedOn, amount, paid, reduced, left, `awaiting` (its commitment isn't posted, so it counts nowhere), `waiting` (payments and reductions waiting for approval) and `history`, the grant's line. With `fiscalYear`, `partXIV`: lines 3a (paid in the year) and 3b (approved in the year, not paid by its end). get_grant {name} for one grant's entries. Read only. Refused (BUSINESS_RULE_VIOLATION, NOT_A_FOUNDATION) for a company that has never been a private foundation.",
  input: grantsInput,
  async run(ctx, input: InferShape<typeof grantsInput.shape>) {
    return grantsOf(ctx, { fiscalYear: input.fiscalYear });
  },
};

const grantInput = s.object({
  name: s.string({
    min: 1,
    description: "The grant's name, as get_grants lists it.",
  }),
});

export const getGrant: ReadTool = {
  name: 'get_grant',
  kind: 'read',
  description:
    "#105 (US private foundations, preview): one grant (Grant, 105-2a) by `name`: what get_grants gives for it, its `notes`, each entry (the commitment, payments, reductions) with its date, the amount it books for the grant, its state (posted, waiting for approval, or cancelled and not counted) and `words`, and `partXIV` for each fiscal year the grant is in (line 3a paid, line 3b left). Read only. Refused (NOT_FOUND, field name) for a name that isn't a grant.",
  input: grantInput,
  async run(ctx, input: InferShape<typeof grantInput.shape>) {
    return grantOf(ctx, input.name);
  },
};
