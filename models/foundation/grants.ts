/**
 * Pacioli (#105 piece 105-2a; plan-105 §2, with core-dev's 12-12
 * corrections; Product/UX words-105-2a): a private foundation's grants.
 *
 * A Grant record holds the board's decision (grantee, recipient status,
 * relationship to a disqualified person, purpose, date, amount); it never
 * posts. Its entries are journal entries, each the commitment (Dr 5500 /
 * Cr 2500, naming the grantee), a payment (Dr 2500 naming the grantee, or
 * Dr 5500 when paid on approval with no commitment; Cr a bank or cash
 * account) or a reduction (Dr 2500 naming the grantee / Cr 5500, or 4920
 * for an earlier year's grant). An expense line can't name a party
 * (journalParty.ts), so a payment on approval is tied to its grantee by
 * the Grant record alone.
 *
 * Everything an owner reads (what's left, paid, reduced, Part XIV) counts
 * posted entries only: a grant whose commitment isn't posted is counted
 * nowhere, so nothing reaches the form without the approver. The refusals
 * at save count drafts too, so two drafts can't overpay together.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Money } from 'pesa';
import { ModelNameEnum } from 'models/types';
import { formatOwnerAmount } from 'regional/forms/us990';
import { storedCalendarDate } from 'utils/dates';
import { accountRows, AccountRow, isUnder } from './valuations';
import { GrantError } from './errors';

export const GRANTS_PAYABLE = '2500';
export const GRANTS_EXPENSE = '5500';
export const MISCELLANEOUS_INCOME = '4920';

/**
 * Form 990-PF (2025) instructions, Part XIV, "Foundation Status of
 * Recipient … Use the following codes" (read on irs.gov 2026-12-12); the
 * labels are Product/UX's, shortened from the instructions'.
 */
export const RECIPIENT_STATUSES = [
  'PC',
  'PF',
  'POF',
  'EOF',
  'GOV',
  'SO I',
  'SO II',
  'SO III FI',
  'SO III NFI',
  'SO-DP',
  'TPS',
  'NC',
  'I',
] as const;
export type RecipientStatus = typeof RECIPIENT_STATUSES[number];

export const RELATIONSHIPS = [
  'None',
  'Blood',
  'Marriage',
  'Adoption',
  'Employment',
] as const;

/**
 * Words that are no purpose on their own: the instructions' "'grant' or
 * 'contribution' … are unacceptable" and "greater detail than merely
 * classifying them as charitable, educational, religious, or scientific"
 * (Product/UX words-105-2a Q1, with "gift").
 */
export const VAGUE_PURPOSES = [
  'grant',
  'contribution',
  'gift',
  'charitable',
  'educational',
  'religious',
  'scientific',
];

/** Case, spaces and trailing punctuation aside ("Educational." too). */
export function isVaguePurpose(purpose: string): boolean {
  const p = purpose
    .trim()
    .toLowerCase()
    .replace(/[\s.,;:!?]+$/u, '')
    .replace(/\s+/gu, ' ');
  return VAGUE_PURPOSES.includes(p);
}

export type GrantEntryKind = 'commitment' | 'payment' | 'reduction';

export interface EntryLine {
  account: string;
  debit: Money;
  credit: Money;
  party: string;
}

interface EntryHead {
  name: string;
  date: string;
  submitted: boolean;
  cancelled: boolean;
}

const calendarDay = (v: unknown): string =>
  v instanceof Date
    ? storedCalendarDate(v) ?? ''
    : String(v ?? '').slice(0, 10);

/** An amount in an owner's sentence: 30,000.00. */
export const amountWords = (m: Money): string => formatOwnerAmount(m.round(2));

async function entryHead(fyo: Fyo, name: string): Promise<EntryHead | null> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'submitted', 'cancelled'],
    filters: { name },
  })) as Record<string, unknown>[];
  if (!row) return null;
  return {
    name,
    date: calendarDay(row.date),
    submitted: !!row.submitted,
    cancelled: !!row.cancelled,
  };
}

async function storedLines(fyo: Fyo, name: string): Promise<EntryLine[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['account', 'debit', 'credit', 'party'],
    filters: { parent: name },
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    account: String(r.account ?? ''),
    debit: fyo.pesa(String(r.debit ?? 0)),
    credit: fyo.pesa(String(r.credit ?? 0)),
    party: String(r.party ?? ''),
  }));
}

/** A journal entry's lines as they stand on the document (before saving). */
export function docLines(je: Doc): EntryLine[] {
  const fyo = je.fyo;
  return ((je.accounts as Doc[] | undefined) ?? []).map((r) => ({
    account: String(r.account ?? ''),
    debit: fyo.pesa(String((r.debit as Money | undefined) ?? 0)),
    credit: fyo.pesa(String((r.credit as Money | undefined) ?? 0)),
    party: String(r.party ?? ''),
  }));
}

/**
 * What an entry books for the grant, by its kind, or null when its lines
 * aren't that kind's shape. `committed`: the grant has a commitment, so a
 * payment is on 2500 (else on 5500, paid on approval).
 */
export function bookedAmount(
  fyo: Fyo,
  rows: AccountRow[],
  lines: EntryLine[],
  kind: GrantEntryKind,
  grantee: string,
  committed: boolean
): Money | null {
  const sum = (pick: (l: EntryLine) => boolean, side: 'debit' | 'credit') =>
    lines
      .filter(pick)
      .reduce(
        (s, l) =>
          s.add(
            side === 'debit' ? l.debit.sub(l.credit) : l.credit.sub(l.debit)
          ),
        fyo.pesa(0)
      );
  const on = (code: string) => (l: EntryLine) => isUnder(rows, l.account, code);
  const payable = (l: EntryLine) =>
    isUnder(rows, l.account, GRANTS_PAYABLE) && l.party === grantee;
  // core-verify r114 S3-2: each side carries the whole amount.
  const bank = (l: EntryLine) => {
    const type = rows.find((r) => r.name === l.account)?.accountType;
    return type === 'Bank' || type === 'Cash';
  };
  const fromBank = sum(bank, 'credit');
  if (kind === 'commitment') {
    const amount = sum(payable, 'credit');
    return amount.gt(0) && sum(on(GRANTS_EXPENSE), 'debit').eq(amount)
      ? amount
      : null;
  }
  if (kind === 'payment') {
    if (!committed) {
      const amount = sum(on(GRANTS_EXPENSE), 'debit');
      return amount.gt(0) &&
        fromBank.eq(amount) &&
        !lines.some(on(GRANTS_PAYABLE))
        ? amount
        : null;
    }
    const amount = sum(payable, 'debit');
    return amount.gt(0) && fromBank.eq(amount) ? amount : null;
  }
  const amount = sum(payable, 'debit');
  const back = sum(
    (l) =>
      isUnder(rows, l.account, GRANTS_EXPENSE) ||
      isUnder(rows, l.account, MISCELLANEOUS_INCOME),
    'credit'
  );
  return amount.gt(0) && back.eq(amount) ? amount : null;
}

/** Product/UX words-105-2a S4 G3: the rule, with the account the kind needs. */
function mismatchWords(
  entry: string,
  kind: GrantEntryKind,
  grantee: string,
  committed: boolean,
  amount: Money
): string {
  if (kind === 'payment' && !committed)
    return `${entry} doesn't book this grant: a payment on approval for it must be on Grants (5500), paid from a bank or cash account for the same amount. Nothing was saved.`;
  return `${entry} doesn't book this grant: a ${kind} for it must name ${grantee} on Grants payable (2500)${
    kind === 'commitment'
      ? ` for ${amountWords(amount)}`
      : kind === 'payment'
      ? ', paid from a bank or cash account for the same amount'
      : ', with the same amount back on Grants (5500), or on 4920 for an earlier year'
  }. Nothing was saved.`;
}

export interface GrantFields {
  name?: string;
  grantee: string;
  amount: Money;
  approvedOn: string;
  entries: GrantEntryRow[];
}

/**
 * A grant's row: an entry it books, or (105-2b, Product/UX words-105-2b
 * gap 2) a reduction recorded with no entry, on a grant paid on approval,
 * where nothing was booked as payable: its own `amount` and `date`.
 */
export interface GrantEntryRow {
  kind: GrantEntryKind;
  journalEntry: string | null;
  amount?: Money | null;
  date?: string | null;
}

const recordedRow = (e: GrantEntryRow) => !e.journalEntry;

/**
 * The entries' refusals (at save, and again when one of them is posted,
 * with its lines then): the shape of each, one commitment, and payments
 * and reductions within the amount, drafts counted. `override` gives an
 * entry's lines as they stand on its document.
 */
export async function assertGrantEntries(
  fyo: Fyo,
  g: GrantFields,
  override?: { name: string; lines: EntryLine[]; date?: string }
): Promise<void> {
  const rows = await accountRows(fyo);
  // core-verify r114 S2-1: an entry books one grant, once.
  const seen = new Map<string, GrantEntryKind>();
  for (const e of g.entries) {
    if (!e.journalEntry) continue;
    const twice = seen.get(e.journalEntry);
    if (twice)
      throw new GrantError(
        'GRANT_ENTRY_TAKEN',
        `${e.journalEntry} is already this grant's ${twice}: an entry books one grant, once. Nothing was saved.`,
        'entries'
      );
    seen.set(e.journalEntry, e.kind);
    const [other] = (await fyo.db.getAllRaw(ModelNameEnum.GrantEntry, {
      fields: ['parent', 'kind'],
      filters: { journalEntry: e.journalEntry },
    })) as { parent: string; kind: string }[];
    if (other && other.parent !== g.name)
      throw new GrantError(
        'GRANT_ENTRY_TAKEN',
        `${e.journalEntry} is already the ${other.kind} of grant ${other.parent}: an entry books one grant, once. Nothing was saved.`,
        'entries'
      );
  }
  const live: {
    kind: GrantEntryKind;
    name: string;
    date: string;
    waiting: boolean;
    submitted: boolean;
    lines: EntryLine[];
    recorded?: Money;
  }[] = [];
  for (const e of g.entries) {
    if (!e.journalEntry) {
      live.push({
        kind: e.kind,
        name: '',
        date: e.date ?? '',
        waiting: false,
        submitted: true,
        lines: [],
        recorded: e.amount ?? fyo.pesa(0),
      });
      continue;
    }
    const head = await entryHead(fyo, e.journalEntry);
    if (head?.cancelled) continue;
    live.push({
      kind: e.kind,
      name: e.journalEntry,
      date:
        override?.name === e.journalEntry && override.date
          ? override.date
          : head?.date ?? '',
      // A draft waiting for approval (not the entry being posted now).
      waiting: override?.name !== e.journalEntry && !head?.submitted,
      submitted: !!head?.submitted,
      lines:
        override?.name === e.journalEntry
          ? override.lines
          : await storedLines(fyo, e.journalEntry),
    });
  }
  const commitments = live.filter((e) => e.kind === 'commitment');
  if (commitments.length > 1)
    throw new GrantError(
      'GRANT_COMMITMENT_TWICE',
      `${g.name ?? 'This grant'} already has its commitment (${
        commitments[0].name
      }). Nothing was saved.`,
      'entries'
    );
  const committed = commitments.length === 1;
  // core-verify r114 S3-1: an unconditional grant is a liability the day
  // the board approves it, and that's the day Part XIV 3b reads.
  if (committed && commitments[0].date !== g.approvedOn)
    throw new GrantError(
      'GRANT_COMMITMENT_DATE',
      `${commitments[0].name} is dated ${commitments[0].date}: a grant's commitment is dated the day the board approved it, ${g.approvedOn}. Nothing was saved.`,
      'entries'
    );
  // 105-2b gap 2: a reduction recorded with no entry is for a grant paid
  // on approval only (a booked payable is reduced by an entry), dated on or
  // after the board's day, for more than 0.
  for (const e of live.filter((x) => x.recorded)) {
    if (
      e.kind !== 'reduction' ||
      committed ||
      !e.recorded!.gt(0) ||
      e.date < g.approvedOn
    )
      throw new GrantError(
        'GRANT_RECORDED_REDUCTION',
        committed
          ? `${
              g.name ? `Grant ${g.name}` : 'This grant'
            } is booked as payable (${
              commitments[0].name
            }), so a reduction of it is an entry: draft it with draft_grant_reduction. Nothing was saved.`
          : `A reduction recorded without an entry is for a grant paid on approval, for more than 0, dated on or after the board's approval (${g.approvedOn}). Nothing was saved.`,
        'entries'
      );
  }
  // 105-2b (Product/UX Q2): a payment or reduction on a payable grant posts
  // only once the commitment has: before it, there's nothing payable.
  const posting = override
    ? live.find((x) => x.name === override.name)
    : undefined;
  if (
    posting &&
    posting.kind !== 'commitment' &&
    committed &&
    !commitments[0].submitted
  )
    throw new GrantError(
      'GRANT_COMMITMENT_NOT_POSTED',
      `${posting.name} can't be posted yet: grant ${
        g.name ?? ''
      }'s commitment (${
        commitments[0].name
      }) isn't posted, so there's nothing payable to ${
        posting.kind === 'payment' ? 'pay from' : 'reduce'
      }. Post the commitment first. Nothing was posted.`,
      'entries'
    );
  let used = fyo.pesa(0);
  let waiting = fyo.pesa(0);
  for (const e of live) {
    const amount =
      e.recorded ??
      bookedAmount(fyo, rows, e.lines, e.kind, g.grantee, committed);
    if (!amount || (e.kind === 'commitment' && !amount.eq(g.amount)))
      throw new GrantError(
        'GRANT_ENTRY_MISMATCH',
        mismatchWords(e.name, e.kind, g.grantee, committed, g.amount),
        'entries'
      );
    if (e.kind === 'commitment') continue;
    const left = g.amount.sub(used);
    if (amount.gt(left)) {
      const over = amountWords(amount.sub(left));
      const l = amountWords(left);
      // Product/UX asbuilt-105-2a Q3: drafts count, and say so when any wait.
      const leftWords = waiting.gt(0)
        ? `what's left on the grant: ${l}, after ${amountWords(
            waiting
          )} waiting for approval.`
        : `what's left on the grant (${l} left).`;
      throw e.kind === 'payment'
        ? new GrantError(
            'GRANT_OVERPAID',
            `This payment is ${over} more than ${leftWords} Nothing was saved. Pay up to ${l}, or, if the board approved more, record the extra as a grant of its own.`,
            'entries'
          )
        : new GrantError(
            'GRANT_REDUCTION_OVER',
            `This reduction is ${over} more than ${leftWords} Nothing was saved. Reduce by up to ${l}.`,
            'entries'
          );
    }
    used = used.add(amount);
    if (e.waiting) waiting = waiting.add(amount);
  }
}

export interface GrantMove {
  /** null: a reduction recorded with no entry (105-2b gap 2). */
  entry: string | null;
  date: string;
  amount: Money;
}

export interface GrantState {
  name: string;
  grantee: string;
  recipientStatus: RecipientStatus;
  relationship: string;
  purpose: string;
  approvedOn: string;
  amount: Money;
  /** The commitment entry, if any (posted or not). */
  commitment: string | null;
  /** A commitment that isn't posted yet: the grant counts nowhere. */
  awaiting: boolean;
  payments: GrantMove[];
  reductions: GrantMove[];
  paid: Money;
  reduced: Money;
  /** The amount less posted payments and reductions; never stored. */
  left: Money;
  /** Draft payments and reductions waiting for approval (not in `left`). */
  waiting: Money;
}

/**
 * Every grant as of `asOf` (posted entries dated on or before it; all
 * posted entries when omitted), in approval order.
 */
export async function grantStates(
  fyo: Fyo,
  asOf?: string
): Promise<GrantState[]> {
  const grants = (await fyo.db.getAllRaw(ModelNameEnum.Grant, {
    fields: [
      'name',
      'grantee',
      'recipientStatus',
      'relationship',
      'purpose',
      'approvedOn',
      'amount',
    ],
  })) as Record<string, unknown>[];
  const rows = await accountRows(fyo);
  const out: GrantState[] = [];
  for (const g of grants) {
    const name = String(g.name);
    const grantee = String(g.grantee ?? '');
    const all = await grantRows(fyo, name);
    const entries = all.filter((e) => e.journalEntry) as {
      kind: GrantEntryKind;
      journalEntry: string;
    }[];
    const heads = new Map<string, EntryHead>();
    for (const e of entries) {
      const h = await entryHead(fyo, e.journalEntry);
      if (h && !h.cancelled) heads.set(e.journalEntry, h);
    }
    const commitment =
      entries.find((e) => e.kind === 'commitment' && heads.has(e.journalEntry))
        ?.journalEntry ?? null;
    const posted = (e: { journalEntry: string }) => {
      const h = heads.get(e.journalEntry);
      return !!h && h.submitted && (!asOf || h.date <= asOf);
    };
    const moves = async (
      kind: GrantEntryKind,
      which: (e: { journalEntry: string }) => boolean = posted
    ) => {
      const out: GrantMove[] = [];
      for (const e of entries.filter((x) => x.kind === kind && which(x))) {
        const amount = bookedAmount(
          fyo,
          rows,
          await storedLines(fyo, e.journalEntry),
          kind,
          grantee,
          !!commitment
        );
        if (amount)
          out.push({
            entry: e.journalEntry,
            date: heads.get(e.journalEntry)!.date,
            amount,
          });
      }
      return out.sort((a, b) => a.date.localeCompare(b.date));
    };
    const payments = await moves('payment');
    const reductions = [
      ...(await moves('reduction')),
      ...all
        .filter((e) => recordedRow(e) && (!asOf || (e.date ?? '') <= asOf))
        .map((e) => ({
          entry: null,
          date: e.date ?? '',
          amount: e.amount ?? fyo.pesa(0),
        })),
    ].sort((a, b) => a.date.localeCompare(b.date));
    // Product/UX asbuilt-105-2a S4: drafts waiting for approval.
    const draft = (e: { journalEntry: string }) => {
      const h = heads.get(e.journalEntry);
      return !!h && !h.submitted;
    };
    const waitingMoves = [
      ...(await moves('payment', draft)),
      ...(await moves('reduction', draft)),
    ];
    const total = (m: GrantMove[]) =>
      m.reduce((s, x) => s.add(x.amount), fyo.pesa(0));
    const amount = fyo.pesa(String(g.amount ?? 0));
    const paid = total(payments);
    const reduced = total(reductions);
    out.push({
      name,
      grantee,
      recipientStatus: String(g.recipientStatus) as RecipientStatus,
      relationship: String(g.relationship ?? 'None'),
      purpose: String(g.purpose ?? ''),
      approvedOn: calendarDay(g.approvedOn),
      amount,
      commitment,
      awaiting: !!commitment && !posted({ journalEntry: commitment }),
      payments,
      reductions,
      paid,
      reduced,
      left: amount.sub(paid).sub(reduced),
      waiting: total(waitingMoves),
    });
  }
  return out.sort(
    (a, b) =>
      a.approvedOn.localeCompare(b.approvedOn) ||
      Number(a.name) - Number(b.name)
  );
}

/** Product/UX words-105-2a G4: a grant's history line. */
export function grantHistoryWords(
  s: GrantState,
  opts: { rejected?: boolean } = {}
): string {
  // Product/UX words-105-2b gap 1: a rejected commitment says the way out.
  if (s.awaiting && opts.rejected)
    return `Approved by the board ${s.approvedOn} · ${amountWords(
      s.amount
    )} · its commitment entry was rejected, so it isn't counted. Ask your agent to discard it, which removes the grant, and to draft the grant again if the board's decision stands`;
  if (s.awaiting)
    return `Approved by the board ${s.approvedOn} · ${amountWords(
      s.amount
    )} · not counted yet: its commitment entry isn't posted`;
  return [
    `Approved ${s.approvedOn}`,
    amountWords(s.amount),
    `paid ${amountWords(s.paid)}`,
    `${amountWords(s.left)} left`,
    ...s.reductions.map((r) => `reduced ${amountWords(r.amount)} on ${r.date}`),
    ...(s.waiting.gt(0)
      ? [`${amountWords(s.waiting)} waiting for approval`]
      : []),
  ].join(' · ');
}

export interface PartXIVRow {
  grant: string;
  recipient: string;
  relationship: string;
  recipientStatus: RecipientStatus;
  purpose: string;
  amount: Money;
}

/**
 * Form 990-PF Part XIV line 3 for a year (instructions, read 2026-12-12):
 * 3a, "actually paid during the year", each grant's posted payments dated
 * in it; 3b, "approved during the year but not paid by the end of the
 * year", each grant approved in it whose commitment is posted by its end,
 * with what's left then. "Don't report contributions and grants approved
 * or set aside in a prior tax year but still unpaid": an older grant isn't
 * in 3b again.
 */
export async function grantsPartXIV(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<{ paid: PartXIVRow[]; approvedNotPaid: PartXIVRow[] }> {
  const states = await grantStates(fyo, toDate);
  const row = (s: GrantState, amount: Money): PartXIVRow => ({
    grant: s.name,
    recipient: s.grantee,
    relationship: s.relationship,
    recipientStatus: s.recipientStatus,
    purpose: s.purpose,
    amount,
  });
  const paid: PartXIVRow[] = [];
  const approvedNotPaid: PartXIVRow[] = [];
  for (const s of states) {
    const inYear = s.payments
      .filter((p) => p.date >= fromDate)
      .reduce((t, p) => t.add(p.amount), fyo.pesa(0));
    if (inYear.gt(0)) paid.push(row(s, inYear));
    if (
      s.approvedOn >= fromDate &&
      s.approvedOn <= toDate &&
      s.commitment &&
      !s.awaiting &&
      s.left.gt(0)
    )
      approvedNotPaid.push(row(s, s.left));
  }
  return { paid, approvedNotPaid };
}

/** Product/UX words-105-2a: line 3b says what it leaves out. */
export const partXIV3bWords = (year: number | string) =>
  `Part XIV line 3b lists only grants approved in ${year}: an older grant still unpaid isn't listed again (Form 990-PF instructions).`;

/**
 * When a grant's entry is posted, its grant's refusals again with the
 * entry's lines as they stand then (an entry edited after it was linked).
 * Called from JournalEntry.beforeSubmit; nothing for any other entry.
 */
export async function assertGrantEntryPostable(je: Doc): Promise<void> {
  const fyo = je.fyo;
  if (!je.name) return;
  const links = (await fyo.db.getAllRaw(ModelNameEnum.GrantEntry, {
    fields: ['parent'],
    filters: { journalEntry: je.name },
  })) as { parent: string }[];
  for (const parent of new Set(links.map((l) => l.parent))) {
    const [g] = (await fyo.db.getAllRaw(ModelNameEnum.Grant, {
      fields: ['name', 'grantee', 'amount', 'approvedOn'],
      filters: { name: parent },
    })) as Record<string, unknown>[];
    if (!g) continue;
    const entries = await grantRows(fyo, parent);
    await assertGrantEntries(
      fyo,
      {
        name: parent,
        grantee: String(g.grantee ?? ''),
        amount: fyo.pesa(String(g.amount ?? 0)),
        approvedOn: calendarDay(g.approvedOn),
        entries,
      },
      { name: je.name, lines: docLines(je), date: calendarDay(je.date) }
    );
  }
}

/**
 * core-verify r114 S2-2: a grant's commitment isn't cancelled while posted
 * payments or reductions on it stand; they would fall out of what was
 * paid and of Part XIV without a word. Called from
 * JournalEntry.beforeCancel; nothing for any other entry.
 */
export async function assertGrantCommitmentCancel(je: Doc): Promise<void> {
  const fyo = je.fyo;
  if (!je.name) return;
  const links = (await fyo.db.getAllRaw(ModelNameEnum.GrantEntry, {
    fields: ['parent'],
    filters: { journalEntry: je.name, kind: 'commitment' },
  })) as { parent: string }[];
  for (const { parent } of links) {
    const standing = await postedOn(fyo, parent, je.name);
    if (standing.length)
      throw new GrantError(
        'GRANT_COMMITMENT_IN_USE',
        `${
          je.name
        } can't be cancelled: it is grant ${parent}'s commitment, and ${standing.join(
          ', '
        )} ${standing.length > 1 ? 'are' : 'is'} posted against it. Cancel ${
          standing.length > 1 ? 'those' : 'that'
        } first. Nothing was cancelled.`,
        'entries'
      );
  }
}

/** A grant's rows, in order, from the database. */
export async function grantRows(
  fyo: Fyo,
  grant: string
): Promise<GrantEntryRow[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.GrantEntry, {
    fields: ['kind', 'journalEntry', 'amount', 'date', 'idx'],
    filters: { parent: grant },
    orderBy: 'idx',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    kind: r.kind as GrantEntryKind,
    journalEntry: r.journalEntry ? String(r.journalEntry) : null,
    amount: r.amount == null ? null : fyo.pesa(String(r.amount)),
    date: r.date ? calendarDay(r.date) : null,
  }));
}

/** The grant's entries posted and standing, other than `except`. */
async function postedOn(
  fyo: Fyo,
  grant: string,
  except?: string
): Promise<string[]> {
  const out: string[] = [];
  for (const r of await grantRows(fyo, grant)) {
    if (!r.journalEntry || r.journalEntry === except) continue;
    const h = await entryHead(fyo, r.journalEntry);
    if (h?.submitted && !h.cancelled) out.push(r.journalEntry);
  }
  return out;
}

const listed = (names: string[]) =>
  `${names.join(', ')} ${names.length > 1 ? 'are' : 'is'}`;

/**
 * core-verify r115 S3-1: a grant isn't deleted while entries posted on it
 * stand; its payments would fall out of Part XIV 3a without a word.
 * Called from Grant.beforeDelete.
 */
export async function assertGrantDelete(fyo: Fyo, grant: string) {
  const standing = await postedOn(fyo, grant);
  if (standing.length)
    throw new GrantError(
      'GRANT_IN_USE',
      `Grant ${grant} can't be removed: ${listed(
        standing
      )} posted on it. Nothing was removed.`,
      'entries'
    );
}

/**
 * 105-2b (Product/UX words-105-2b gap 1; core-verify r115 S4-1): before a
 * draft entry linked to a grant is discarded, its row leaves the grant. A
 * draft commitment takes its grant with it, since a grant whose commitment
 * never posted never counted; while any other entry is linked to the
 * grant, it is refused in words instead (the database would refuse it
 * without any). Called by discard_draft in its transaction.
 */
export async function releaseGrantDraft(
  fyo: Fyo,
  entry: string
): Promise<{ grant: string; kind: GrantEntryKind; removed: boolean } | null> {
  const [link] = (await fyo.db.getAllRaw(ModelNameEnum.GrantEntry, {
    fields: ['parent', 'kind'],
    filters: { journalEntry: entry },
  })) as { parent: string; kind: GrantEntryKind }[];
  if (!link) return null;
  const grant = link.parent;
  const doc = await fyo.doc.getDoc(ModelNameEnum.Grant, grant, {
    skipDocumentCache: true,
  });
  if (link.kind === 'commitment') {
    const others = (await grantRows(fyo, grant))
      .filter((r) => r.journalEntry !== entry)
      .map((r) => r.journalEntry ?? 'a reduction recorded without an entry');
    if (others.length)
      throw new GrantError(
        'GRANT_COMMITMENT_IN_USE',
        `${entry} can't be discarded: it is grant ${grant}'s commitment, and ${listed(
          others
        )} linked to it. Discard or cancel those first. Nothing was deleted.`,
        'entries'
      );
    await doc.delete();
    return { grant, kind: link.kind, removed: true };
  }
  const rows = (doc.entries ?? []) as Doc[];
  const at = rows.findIndex((r) => r.journalEntry === entry);
  await doc.remove('entries', rows[at].idx as number);
  await doc.sync();
  return { grant, kind: link.kind, removed: false };
}
