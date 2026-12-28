/**
 * Issue 309: Pacioli's side of the comparison, read from the live ledger.
 */
import type { Fyo } from 'fyo';
import { createHash } from 'crypto';
import { ModelNameEnum } from 'models/types';
import { OPENING_ENTRY_TYPE } from 'reports/statements/ledger';
import { Units, ZERO, formatUnits, parseUnits } from '../decimal';
import { JOURNAL_ENTRY } from '../helpers';
import { codeOfAccountName, loadForeignAccounts } from '../imports/accounts';
import { findImportSource } from '../imports/records';
import { AGENT_TOOL_CALL, rowToRecord } from '../store';
import { TT200_OPENING_SOURCE } from '../tools/tt200Opening';
import type { Balance, Move } from './compareOpening';

export interface OpeningBooks {
  /** Its opening entries of that day. */
  entries: { name: string; isPosted: boolean }[];
  balances: Balance[];
  moves: Move[];
  /** An import changed codes, and what it did isn't kept any more. */
  movesLost: boolean;
  /** Postings before the opening day: they count in `balances`. */
  before: { rows: number; first: string } | null;
  /** Its accounts in another currency that have a balance, in that one. */
  foreign: ForeignBalance[];
}
export interface ForeignBalance {
  code: string;
  currency: string;
  /** Debit positive. */
  foreign: Units;
}

interface AccountRow {
  name: string;
  accountNumber: string | null;
  parentAccount: string | null;
}
/**
 * Those with a number first. An older account can have the same code in its
 * name (issue 419): the old program has one account for both, so they are
 * added up, under the name of the one that has the number.
 */
export const accountsOf = async (fyo: Fyo) => {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber', 'parentAccount'],
  })) as unknown as AccountRow[];
  const numbered = (a: AccountRow) => !!a.accountNumber?.trim();
  return [...rows.filter(numbered), ...rows.filter((a) => !numbered(a))];
};
/** As the imports find an account; one without a number is its name. */
const codeOf = (a: AccountRow) =>
  a.accountNumber?.trim() || codeOfAccountName(a.name);

/** The company's codes, each with the code above it. */
export async function chartOf(fyo: Fyo): Promise<Map<string, string | null>> {
  const accounts = await accountsOf(fyo);
  const codes = new Map(accounts.map((a) => [a.name, codeOf(a)]));
  const chart = new Map<string, string | null>();
  for (const a of accounts) {
    const code = codeOf(a);
    if (code && !chart.has(code))
      chart.set(code, codes.get(a.parentAccount ?? '') ?? null);
  }
  return chart;
}

export const dayOf = (date: unknown) => String(date).slice(0, 10);

/** Amounts by account's name, in the chart: each with all below it. */
export function treeOf(accounts: AccountRow[], own: Map<string, Units>) {
  const byName = new Map(accounts.map((a) => [a.name, a]));
  // The chart's roots have neither a number nor rows: they aren't accounts.
  const labelOf = (a: AccountRow) =>
    codeOf(a) ?? (own.has(a.name) ? a.name : null);
  const up = (a: AccountRow): AccountRow | null => {
    const seen = new Set([a.name]);
    for (
      let p = byName.get(a.parentAccount ?? '');
      p && !seen.has(p.name);
      p = byName.get(p.parentAccount ?? '')
    ) {
      if (labelOf(p)) return p;
      seen.add(p.name);
    }
    return null;
  };
  const balances = new Map<string, Balance>();
  for (const a of accounts) {
    const code = labelOf(a);
    if (!code || balances.has(code)) continue;
    const parent = up(a);
    balances.set(code, {
      code,
      name: a.name,
      parent: parent && labelOf(parent),
      net: ZERO,
    });
  }
  for (const [name, n] of own) {
    const met = new Set<string>();
    for (
      let a: AccountRow | null = byName.get(name) ?? null;
      a && !met.has(a.name);
      a = up(a)
    ) {
      met.add(a.name);
      balances.get(labelOf(a)!)!.net += n;
    }
  }
  const label = (name: string) => {
    const a = byName.get(name);
    return a ? labelOf(a) : null;
  };
  return { balances: [...balances.values()], label };
}

/**
 * The balances with which the books open on `day`: all that is dated before
 * it, and that day's opening entries. Its other postings are movements.
 */
export async function openingBooks(
  fyo: Fyo,
  day: string
): Promise<OpeningBooks> {
  const entries = (
    (await fyo.db.getAllRaw(JOURNAL_ENTRY, {
      fields: ['name', 'date', 'submitted', 'cancelled'],
      filters: { entryType: OPENING_ENTRY_TYPE },
    })) as Record<string, unknown>[]
  )
    .filter((e) => !e.cancelled && dayOf(e.date) === day)
    .map((e) => ({ name: String(e.name), isPosted: Boolean(e.submitted) }));
  const opens = new Set(entries.map((e) => e.name));

  const own = new Map<string, Units>();
  const inForeign = new Map<string, Units>();
  const before = { rows: 0, first: day };
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'account',
      'date',
      'debit',
      'credit',
      'foreignDebit',
      'foreignCredit',
      'referenceType',
      'referenceName',
    ],
    filters: { reverted: false },
  })) as Record<string, string>[]) {
    const date = dayOf(r.date);
    const isOpening =
      date === day &&
      r.referenceType === ModelNameEnum.JournalEntry &&
      opens.has(r.referenceName);
    if (date >= day && !isOpening) continue;
    if (!isOpening) {
      before.rows++;
      if (date < before.first) before.first = date;
    }
    const n = (parseUnits(r.debit) ?? ZERO) - (parseUnits(r.credit) ?? ZERO);
    own.set(r.account, (own.get(r.account) ?? ZERO) + n);
    const f =
      (parseUnits(r.foreignDebit ?? '0') ?? ZERO) -
      (parseUnits(r.foreignCredit ?? '0') ?? ZERO);
    inForeign.set(r.account, (inForeign.get(r.account) ?? ZERO) + f);
  }

  const { balances, label } = treeOf(await accountsOf(fyo), own);
  const foreign: ForeignBalance[] = [];
  for (const [name, currency] of await loadForeignAccounts(fyo)) {
    const n = inForeign.get(name) ?? ZERO;
    if (n !== ZERO || (own.get(name) ?? ZERO) !== ZERO)
      foreign.push({ code: label(name)!, currency, foreign: n });
  }
  return {
    entries,
    foreign,
    balances,
    ...(await movesOf(fyo, opens)),
    before: before.rows ? before : null,
  };
}

const CODE_CHANGERS = [
  'create_draft_opening_from_tt200',
  'create_draft_opening_from_tt132',
];
interface Tt200Answer {
  moves?: { from: string; to: string; amount: string; side: string }[];
  mapped?: { from: string; to: string }[];
}
interface Tt132Answer {
  tt132?: {
    lines?: {
      tt132: string;
      tt133: string;
      side: string;
      amount: string;
      accumulatedDepreciation?: string;
      depreciationAccount?: string;
    }[];
  };
}

/** What the imports of these entries put under another code, as they said. */
export async function movesOf(fyo: Fyo, entries: Set<string>) {
  const signed = (amount: string, side: string) =>
    (side === 'debit' ? 1n : -1n) * (parseUnits(amount) ?? ZERO);
  const moves: Move[] = [];
  let movesLost = false;
  for (const name of entries) {
    const calls = (
      (await fyo.db.getAllRaw(AGENT_TOOL_CALL, {
        fields: ['name', 'tool', 'response', 'status'],
        filters: { referenceType: JOURNAL_ENTRY, referenceName: name },
      })) as Record<string, unknown>[]
    ).map(rowToRecord);
    const call = calls.find((c) => CODE_CHANGERS.includes(c.tool));
    if (!call) {
      const source = await findImportSource(fyo, JOURNAL_ENTRY, name);
      if (source === TT200_OPENING_SOURCE) movesLost = true;
      continue;
    }
    const { moves: parts = [], mapped = [] } = (call.response ??
      {}) as Tt200Answer;
    for (const m of parts)
      moves.push({ from: m.from, to: m.to, amount: signed(m.amount, m.side) });
    for (const m of mapped) moves.push({ ...m, amount: null });
    for (const l of ((call.response ?? {}) as Tt132Answer).tt132?.lines ?? []) {
      // The old 211 is less depreciation; the new books keep both.
      if (l.depreciationAccount && l.accumulatedDepreciation)
        moves.push({
          from: l.tt132,
          to: l.depreciationAccount,
          amount: signed(l.accumulatedDepreciation, 'credit'),
        });
      if (l.tt132 !== l.tt133)
        moves.push({
          from: l.tt132,
          to: l.tt133,
          amount:
            signed(l.amount, l.side) +
            signed(l.accumulatedDepreciation ?? '0', 'debit'),
        });
    }
  }
  return { moves, movesLost };
}

/** What a comparison read, so that a later change shows. */
export interface Stamp {
  /** The last day whose rows it read, that day included. */
  toDate: string;
  rows: number;
  last: number;
  reverted: number;
  debit: string;
  accounts: string;
}
export type Moved = 'posted' | 'cancelled' | 'accounts' | 'other';

export async function stampOf(fyo: Fyo, toDate: string): Promise<Stamp> {
  const { whole, part, ...counts } = await fyo.db.getLedgerStamp(toDate);
  const debit =
    parseUnits(whole)! + BigInt(part) * (parseUnits('0.00000000001') ?? ZERO);
  // One without a number is shown by its name, so a new name counts too.
  const accounts = await accountsOf(fyo);
  const unnumbered = accounts.filter((a) => !codeOf(a)).map((a) => a.name);
  const chart = [
    ...(await chartOf(fyo)),
    ...unnumbered.map((name) => [name, null] as const),
  ].sort(([a], [b]) => (a < b ? -1 : 1));
  return {
    toDate,
    ...counts,
    debit: formatUnits(debit),
    accounts: createHash('sha256').update(JSON.stringify(chart)).digest('hex'),
  };
}

/** What has changed since: nothing in it, and the result still holds. */
export function movedSince(was: Stamp, now: Stamp): Moved[] {
  const out: Moved[] = [];
  if (now.reverted !== was.reverted) out.push('cancelled');
  if (now.rows !== was.rows) out.push('posted');
  if (now.accounts !== was.accounts) out.push('accounts');
  const isSame = now.last === was.last && now.debit === was.debit;
  return out.length || isSame ? out : ['other'];
}
