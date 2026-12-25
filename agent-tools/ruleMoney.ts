/**
 * Issue 375: the approval rules on payments go by the money, not by the
 * document. "Payment made" covers every journal entry that credits an account
 * typed Bank or Cash, and counts all those credits; "Payment received" every
 * one that debits such an account, with all those debits. Gross, by the rows
 * that post, in the company's currency, whoever gets the money: a supplier, an
 * employee, wages, tax, an expense, or another account of the company's own.
 * A rule whose door an agent can build itself is no rule, so nothing here asks
 * what an account is for.
 *
 * Left out, and only that: the shortage or surplus that Pacioli books when a
 * till session is closed, by its amount, known by the session's record (the
 * session names the entry as its closing entry and the entry names the
 * session). Cash taken out at the close counts like any other.
 *
 * An entry that takes more from an account in another currency than the
 * account holds can't be counted: its rate is the agent's alone. So can't a
 * row whose amount can't be read. Both count as above every limit.
 *
 * Limits, said on the rules page: an account that isn't typed Bank or Cash
 * pays without these rules. Foreign amounts count at no less than the books'
 * rate, less 5 percent (issue 378, ruleForeign.ts).
 */
import { keptInRequest } from 'models/requestReads';
import type { Fyo } from 'fyo';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import { expectedCashOfSessions } from 'models/inventory/Point of Sale/tillSessionCore';
import { ModelNameEnum } from 'models/types';
import type { RuleKind } from './approvalRuleShape';
import { documentContentOf } from './approvals';
import type { Units } from './decimal';
import { formatUnits, parseUnits, ZERO } from './decimal';
import type { PostingLine } from './postingPreview';
import type { ForeignMoves } from './ruleForeign';
import { foreignMoves } from './ruleForeign';
import type { Counted, HeldBeyond } from './viewTypes';

type Raw = Record<string, unknown>;

/** What an entry moves on the bank and cash accounts; null: can't be read. */
export interface Moved {
  out: Units | null;
  in: Units | null;
  /** It takes more from a foreign account than that holds: `out` is null. */
  beyond?: HeldBeyond;
  /** Issue 378: of an entry with foreign lines, to set against a rate. */
  foreign?: ForeignMoves;
  /** Issue 378: why a rule counts another amount than what posts. */
  why?: Partial<
    Record<'out' | 'in', Pick<Counted, 'why' | 'booksRate' | 'currency'>>
  >;
}

export const NOTHING_MOVED: Moved = { out: ZERO, in: ZERO };

/** The accounts typed Bank or Cash, now. */
export async function bankAccounts(fyo: Fyo): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: ['in', ['Bank', 'Cash']] },
  })) as { name: string }[];
  return new Set(rows.map((r) => r.name));
}

/** A till's own shortage or surplus in its closing entry, on its cash account. */
export interface TillOwn {
  account: string;
  /** A shortage: credited to the cash account. */
  out: Units;
  /** A surplus: debited to it. */
  in: Units;
}

/**
 * The credits and debits on bank and cash accounts in these rows, gross:
 * rows as they post, or as the ledger holds them (`reverts` rows left out
 * by the caller). The same account on both sides counts on both.
 */
export function moneyMoved(
  rows: readonly { account: unknown; debit?: unknown; credit?: unknown }[],
  banks: ReadonlySet<string>,
  tillOwn: TillOwn | null = null
): Moved {
  let out: Units | null = ZERO;
  let inn: Units | null = ZERO;
  for (const r of rows) {
    const account = String(r.account ?? '');
    if (!banks.has(account)) continue;
    const credit = parseUnits(String(r.credit ?? '0'));
    const debit = parseUnits(String(r.debit ?? '0'));
    out = out === null || credit === null ? null : out + credit;
    inn = inn === null || debit === null ? null : inn + debit;
  }
  if (tillOwn && banks.has(tillOwn.account)) {
    // Only what the close booked for itself, never below nothing.
    if (out !== null) out = out > tillOwn.out ? out - tillOwn.out : ZERO;
    if (inn !== null) inn = inn > tillOwn.in ? inn - tillOwn.in : ZERO;
  }
  return { out, in: inn };
}

/** Which way a payment kind looks, or null for every other kind. */
export function paymentWay(k: RuleKind): 'out' | 'in' | 'both' | null {
  if (k.schemaName !== ModelNameEnum.Payment || k.action !== 'submit')
    return null;
  return k.paymentType === 'pay'
    ? 'out'
    : k.paymentType === 'receive'
    ? 'in'
    : 'both';
}

/** Whether a payment kind covers an entry that moves this. */
export function movesFor(k: RuleKind, moved: Moved): boolean {
  const way = paymentWay(k);
  if (!way) return false;
  // Issue 378: foreign money at so low a rate that nothing posts moves too.
  const { foreign } = moved;
  const some = (u: Units | null, side: 'credit' | 'debit') =>
    u === null ||
    u > ZERO ||
    !!foreign?.lines.some(
      (l) => l.side === side && foreign.banks.has(l.account)
    );
  const [out, inn] = [some(moved.out, 'credit'), some(moved.in, 'debit')];
  return way === 'out' ? out : way === 'in' ? inn : out || inn;
}

/** What a payment kind counts of an entry: null is above every limit. */
export function movedFor(k: RuleKind, moved: Moved): Units | null {
  const way = paymentWay(k);
  if (way === 'out') return moved.out;
  if (way === 'in') return moved.in;
  if (moved.out === null || moved.in === null) return null;
  return moved.out > moved.in ? moved.out : moved.in;
}

export const unitsText = (u: Units | null) =>
  u === null ? null : formatUnits(u);

/**
 * The closing entries among these journal entries, with what their session
 * booked for itself. Known by the session's record, never by the entry's
 * type, text or accounts: the session names the entry, and the entry names
 * the session.
 */
export async function tillOwnOf(
  fyo: Fyo,
  entries: readonly string[]
): Promise<Map<string, TillOwn>> {
  const out = new Map<string, TillOwn>();
  if (!entries.length) return out;
  const sessions = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: [
      'name',
      'cashAccount',
      'closingTotal',
      'closingEntry',
      'openingTotal',
    ],
    filters: { closingEntry: ['in', [...new Set(entries)]] },
  })) as Raw[];
  if (!sessions.length) return out;
  const named = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name', 'tillSession'],
        filters: { name: ['in', sessions.map((s) => String(s.closingEntry))] },
      })) as Raw[]
    ).map((e) => [String(e.name), String(e.tillSession ?? '')])
  );
  // Only the till writes closingEntry, and its entry names the session, so
  // no test can break this today (rf1's verifier); it stays so that an entry
  // which doesn't name the session is never taken for its closing entry.
  const mine = sessions.filter(
    (s) => named.get(String(s.closingEntry)) === String(s.name)
  );
  const expectedOf = await expectedCashOfSessions(
    fyo,
    mine.map((s) => ({ name: String(s.name), openingTotal: s.openingTotal }))
  );
  for (const s of mine) {
    const entry = String(s.closingEntry);
    const expected = expectedOf.get(String(s.name));
    const counted = parseUnits(String(s.closingTotal ?? ''));
    const exp = expected ? parseUnits(expected.store) : null;
    if (counted === null || exp === null) continue;
    const difference = counted - exp;
    out.set(entry, {
      account: String(s.cashAccount),
      out: difference < ZERO ? -difference : ZERO,
      in: difference > ZERO ? difference : ZERO,
    });
  }
  return out;
}

/**
 * Foreign money that the entry takes from each bank or cash account in
 * another currency, net within the entry; null: a row can't be read.
 */
export function foreignTaken(
  fyo: Fyo,
  rows: readonly Raw[],
  banks: ReadonlySet<string>
): Map<string, Units> | null {
  const own = companyCurrency(fyo);
  const taken = new Map<string, Units>();
  for (const r of rows) {
    const account = String(r.account ?? '');
    const currency = r.currency ? String(r.currency) : '';
    if (!banks.has(account) || !currency || currency === own) continue;
    const credit = parseUnits(String(r.foreignCredit ?? '0'));
    const debit = parseUnits(String(r.foreignDebit ?? '0'));
    if (credit === null || debit === null) return null;
    taken.set(account, (taken.get(account) ?? ZERO) + credit - debit);
  }
  return taken;
}

/** What came before in the same request: foreign amounts taken, by account. */
export type Taken = Map<string, Units>;

/**
 * The first foreign account this entry takes more from than it holds, with
 * what was taken before it in the same request (`earlier`, which this adds
 * to); a placeholder when a row can't be read. The balance is the ledger's,
 * without the entry's own rows: read in the posting's transaction, so the
 * second of two entries sees the first one's rows.
 */
export async function heldBeyond(
  fyo: Fyo,
  d: { schemaName: string; name: string },
  taken: Map<string, Units> | null,
  earlier: Taken,
  /** Read once per request (lead's reading 1, S4 6): account → ledger. */
  ledgers: Map<string, Ledger> = new Map()
): Promise<HeldBeyond | null> {
  if (taken === null)
    return { account: '', currency: '', holds: null, takes: '?' };
  let first: HeldBeyond | null = null;
  for (const [account, amount] of taken) {
    if (amount <= ZERO) continue;
    let ledger = ledgers.get(account);
    if (!ledger) ledgers.set(account, (ledger = await ledgerOf(fyo, account)));
    const own = ledger.byDocument.get(`${d.schemaName}\u0000${d.name}`);
    const held =
      ledger.total === null || own === null
        ? null
        : ledger.total - (own ?? ZERO);
    const { currency } = ledger;
    const before = earlier.get(account) ?? ZERO;
    earlier.set(account, before + amount);
    const left = held === null ? null : held - before;
    if (!first && (left === null || amount > left))
      first = {
        account,
        currency,
        holds: left === null ? null : formatUnits(left),
        takes: formatUnits(amount),
      };
  }
  return first;
}

/**
 * Issue 378: the same for an entry that was asked for or posted before the
 * judged one. A posted one is set against what the account held when it
 * posted, by when its ledger rows were written.
 */
export async function tookMoreThanHeld(
  fyo: Fyo,
  d: { schemaName: string; name: string },
  content: Raw,
  banks: ReadonlySet<string>,
  posted: boolean
): Promise<boolean> {
  const lines = Array.isArray(content.accounts)
    ? (content.accounts as Raw[])
    : [];
  const taken = foreignTaken(fyo, lines, banks);
  if (!posted || !taken)
    return (await heldBeyond(fyo, d, taken, new Map())) !== null;
  for (const [account, amount] of taken) {
    if (amount <= ZERO) continue;
    const { since } = await ledgerOf(fyo, account);
    const held = since.get(`${d.schemaName}\u0000${d.name}`);
    if (held === undefined || held === null || amount > held) return true;
  }
  return false;
}

/** An account's foreign balance, and each document's part of it. */
export interface Ledger {
  currency: string;
  total: Units | null;
  byDocument: Map<string, Units | null>;
  /** What it held as each document posted; null: can't be read. */
  since: Map<string, Units | null>;
}

/** Issue 378: read once in a request, while neither table is written. */
function ledgerOf(fyo: Fyo, account: string): Promise<Ledger> {
  return keptInRequest(
    fyo,
    `ruleMoneyLedger:${account}`,
    () => readLedgerOf(fyo, account),
    [ModelNameEnum.AccountingLedgerEntry, ModelNameEnum.Account]
  );
}

async function readLedgerOf(fyo: Fyo, account: string): Promise<Ledger> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'currency',
      'foreignDebit',
      'foreignCredit',
      'referenceType',
      'referenceName',
      'created',
    ],
    filters: { account },
    orderBy: 'created',
    order: 'asc',
  })) as Raw[];
  // The account's own currency, also before it has rows (rf1's verifier S4).
  const [acc] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['currency'],
    filters: { name: account },
  })) as Raw[];
  let currency = acc?.currency ? String(acc.currency) : '';
  let total: Units | null = ZERO;
  const byDocument = new Map<string, Units | null>();
  const since = new Map<string, Units | null>();
  for (const r of rows) {
    if (!currency && r.currency) currency = String(r.currency);
    const dr = parseUnits(String(r.foreignDebit ?? '0'));
    const cr = parseUnits(String(r.foreignCredit ?? '0'));
    const net = dr === null || cr === null ? null : dr - cr;
    const key = `${String(r.referenceType)}\u0000${String(r.referenceName)}`;
    if (!since.has(key)) since.set(key, total);
    total = total === null || net === null ? null : total + net;
    const was = byDocument.has(key) ? byDocument.get(key)! : ZERO;
    byDocument.set(key, was === null || net === null ? null : was + net);
  }
  return { currency, total, byDocument, since };
}

/** Read once for every document of a request. */
export interface MoneyContext {
  banks: ReadonlySet<string>;
  tillOwn: Map<string, TillOwn>;
  /** Foreign amounts taken by the documents before, in this request. */
  earlier: Taken;
  /** Foreign ledgers read so far, in this request. */
  ledgers: Map<string, Ledger>;
}

export async function moneyContext(
  fyo: Fyo,
  documents: readonly { schemaName: string; name: string }[]
): Promise<MoneyContext> {
  return {
    banks: await bankAccounts(fyo),
    tillOwn: await tillOwnOf(
      fyo,
      documents
        .filter((d) => d.schemaName === ModelNameEnum.JournalEntry)
        .map((d) => d.name)
    ),
    earlier: new Map(),
    // Kept for one judge call only, in which nothing is written.
    ledgers: new Map(),
  };
}

/**
 * What a document moves on bank and cash accounts: by the rows it posts,
 * and for a journal entry the foreign amounts of its own signed lines.
 */
export async function movedOf(
  fyo: Fyo,
  d: {
    schemaName: string;
    name: string;
    content: Record<string, unknown>;
    posting: () => Promise<PostingLine[]> | PostingLine[];
  },
  ctx: MoneyContext
): Promise<Moved> {
  const posting = await d.posting();
  const posted = moneyMoved(
    posting,
    ctx.banks,
    ctx.tillOwn.get(d.name) ?? null
  );
  if (d.schemaName !== ModelNameEnum.JournalEntry) return posted;
  const content = documentContentOf(d.content);
  const foreign = foreignMoves(fyo, content, posting, ctx.banks);
  const moved: Moved = foreign ? { ...posted, foreign } : posted;
  const { accounts } = content;
  const lines = Array.isArray(accounts) ? (accounts as Raw[]) : [];
  const beyond = await heldBeyond(
    fyo,
    d,
    foreignTaken(fyo, lines, ctx.banks),
    ctx.earlier,
    ctx.ledgers
  );
  return beyond ? { ...moved, out: null, beyond } : moved;
}

/**
 * What a kind covers, in the page's words (English), for an agent reading the
 * rules: it says what the page says. `banks`: the accounts that count.
 */
export function kindCovers(k: RuleKind, banks: readonly string[]): string {
  const list = banks.length ? ` (${[...banks].sort().join(', ')})` : '';
  const way = paymentWay(k);
  if (way === 'out')
    return `Payment made: payments out, and every journal entry that takes money from a bank or cash account${list}, whoever gets it, also another account of the company's own.`;
  if (way === 'in')
    return `Payment received: payments in, and every journal entry that puts money into a bank or cash account${list}.`;
  if (way === 'both')
    return `Payments in and out, and every journal entry that moves money on a bank or cash account${list}.`;
  if (k.isReturn)
    return k.schemaName === ModelNameEnum.SalesInvoice
      ? 'Credit note to a customer.'
      : 'Debit note from a supplier.';
  if (k.action === 'submit' && k.schemaName === ModelNameEnum.SalesInvoice)
    return 'Sales invoice, and its credit notes.';
  if (k.action === 'submit' && k.schemaName === ModelNameEnum.PurchaseInvoice)
    return 'Purchase invoice, and its debit notes.';
  if (k.action === 'submit' && k.schemaName === ModelNameEnum.JournalEntry)
    return 'Journal entry: every one, set-offs among them; an entry that moves money on a bank or cash account is a payment as well.';
  return `${k.schemaName === 'any' ? 'Any document' : k.schemaName}, ${
    k.action
  }.`;
}

/** Issue 375: what the owner is told once, after this version. */
export const NEWLY_COVERED_WORDS =
  "Since Pacioli 0.4.56, the rules on payments also count journal entries that move money on a bank or cash account. Wages, taxes, transfers between the company's own accounts, card payouts and revaluations booked as entries now need the rule's approvers.";
