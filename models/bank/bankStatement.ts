/**
 * Pacioli (Spike 03 / WP1.5): bank statements, matching and reconciliation.
 *
 * Records: `BankStatement` (one import) and `BankStatementLine` (one bank
 * movement; amount signed: + money in, − money out, in company currency).
 *
 * De-duplication: a line's `hash` is sha256 of the canonical JSON of
 * `{ account, date, amount, description, reference, occurrence }`, where
 * `amount` is rounded to the currency's minor unit, `description` has its
 * whitespace collapsed, and `occurrence` numbers identical lines within one
 * import (1, 2, …) so that two genuine identical movements on a day are both
 * kept. Re-importing a statement, or an overlapping one, creates only the
 * lines whose hash is new; if none is new, nothing is created. An import
 * that failed part-way is finished by running it again: the statement is
 * named by its lines, so the retry reuses it and writes the missing lines.
 *
 * Matching (MATCH_WINDOW_DAYS = 3): a line matches a submitted, uncancelled
 * Payment (or JournalEntry) on the same bank account, with the same signed
 * amount (what the document posted to the bank account: debit − credit), dated at most 3 calendar days before or after the
 * line (banks book card and transfer movements up to a few days late). One
 * line clears at most one document and one document is cleared by at most
 * one line.
 *
 * `suggestMatches` keeps to that window. `reconcileBankLine` also accepts a
 * document dated any time before the line (a cheque cleared weeks after it
 * was written, also before the first imported statement); the caller and a
 * reason are required.
 *
 * A Payment or JournalEntry that a line clears cannot be cancelled
 * (BANK_DOCUMENT_RECONCILED, models/bank/errors.ts): `unreconcileBankLine`
 * first, which keeps what it undid in an AuditRecord.
 *
 * Reconciliation never writes to the submitted document (lead decision,
 * Spike 03: `Payment.clearanceDate` is in the approved posting content, so a
 * write would make the payment differ from its approval). The bank line is
 * the reconciliation record: its date is the day the bank cleared the
 * document, with the link, `reconciledBy`, the reason and `reconciledAt`.
 *
 * An unmatched line can become a *draft* Payment or JournalEntry; it posts
 * only through the normal submit, i.e. through the posting gate (approval).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { canonicalJSON } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { createHash } from 'crypto';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDateToDate, toCalendarDate } from 'utils/dates';
import { BankCsvMapping, ParsedBankLine, parseBankCsv } from './csv';
import { BankError } from './errors';

export const MATCH_WINDOW_DAYS = 3;

/**
 * Calendar day of a stored date value: `YYYY-MM-DD` and the stored
 * `YYYY-MM-DDT00:00:00.000Z` form are that day in every TZ (WP1.3 of
 * Spike 02); any other instant is read in local time.
 */
function calendarDay(value: unknown): string {
  if (typeof value === 'string') {
    const stored = storedCalendarDateToDate(value);
    if (stored) {
      return toCalendarDate(stored) ?? value;
    }
  }

  return toCalendarDate(value as string | Date) ?? String(value);
}

export type BankLineStatus = 'Unreconciled' | 'Drafted' | 'Reconciled';

export interface BankLine {
  name: string;
  statement: string;
  account: string;
  date: string;
  amount: Money;
  description: string;
  reference: string;
  status: BankLineStatus;
  payment: string | null;
  journalEntry: string | null;
}

export interface MatchCandidate {
  schemaName: 'Payment' | 'JournalEntry';
  name: string;
  date: string;
  amount: Money;
  party: string | null;
  reference: string | null;
  /** Calendar days between the line and the document. */
  dayDistance: number;
  referenceMatches: boolean;
}

export { BankError };

/* ------------------------------------------------------------------ */
/* Import                                                              */
/* ------------------------------------------------------------------ */

export interface ImportInput {
  account: string;
  content: string;
  mapping: BankCsvMapping;
  source?: string;
  openingBalance?: string | number;
  closingBalance?: string | number;
}

export interface ImportResult {
  statement: string | null;
  created: string[];
  duplicates: string[];
  lines: number;
}

export async function importBankStatementCsv(
  fyo: Fyo,
  input: ImportInput
): Promise<ImportResult> {
  return await importBankLines(fyo, {
    ...input,
    lines: parseBankCsv(input.content, input.mapping),
  });
}

export async function importBankLines(
  fyo: Fyo,
  input: Omit<ImportInput, 'content' | 'mapping'> & { lines: ParsedBankLine[] }
): Promise<ImportResult> {
  await assertBankAccount(fyo, input.account);
  if (!input.lines.length) {
    throw new BankError('BANK_EMPTY_STATEMENT', 'The statement has no lines.');
  }

  const occurrences = new Map<string, number>();
  const prepared = input.lines.map((line) => {
    const amount = roundToCurrency(fyo, fyo.pesa(line.amount));
    const description = (line.description ?? '').trim().replace(/\s+/g, ' ');
    const reference = (line.reference ?? '').trim();
    const key = canonicalJSON({
      account: input.account,
      date: line.date,
      amount: amountString(fyo, amount),
      description,
      reference,
    });
    const occurrence = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, occurrence);
    const hash = lineHash(fyo, {
      account: input.account,
      date: line.date,
      amount,
      description,
      reference,
      occurrence,
    });
    return { ...line, amount, description, reference, occurrence, hash };
  });

  const created: string[] = [];
  const duplicates: string[] = [];
  const fresh: typeof prepared = [];
  for (const line of prepared) {
    const name = lineName(line.hash);
    if (await fyo.db.exists(ModelNameEnum.BankStatementLine, name)) {
      duplicates.push(name);
    } else {
      fresh.push(line);
    }
  }

  const dates = prepared.map((l) => l.date).sort();
  const statementName = `BST-${sha256(
    canonicalJSON({
      account: input.account,
      lines: prepared.map((l) => l.hash),
    })
  ).slice(0, 12)}`;
  const hasBalances =
    input.openingBalance !== undefined || input.closingBalance !== undefined;
  const balances = {
    openingBalance: fyo.pesa(input.openingBalance ?? 0),
    closingBalance: fyo.pesa(input.closingBalance ?? 0),
    hasBalances,
  };

  // The statement is named by its lines. If it exists, this is a retry
  // after a partial import (some lines missing) or a re-import (none
  // missing). Either way balances that disagree with the stored ones are
  // refused, never dropped without a word.
  const exists = await fyo.db.exists(
    ModelNameEnum.BankStatement,
    statementName
  );
  if (exists) {
    await assertSameBalances(fyo, statementName, balances);
  }

  if (!fresh.length) {
    return { statement: null, created, duplicates, lines: prepared.length };
  }

  if (!exists) {
    const statement = fyo.doc.getNewDoc(ModelNameEnum.BankStatement, {
      name: statementName,
      account: input.account,
      fromDate: dates[0],
      toDate: dates[dates.length - 1],
      ...balances,
      source: input.source ?? null,
      lineCount: 0,
    });
    await statement.sync();
  }

  for (const line of fresh) {
    const doc = fyo.doc.getNewDoc(ModelNameEnum.BankStatementLine, {
      name: lineName(line.hash),
      statement: statementName,
      account: input.account,
      date: line.date,
      amount: line.amount,
      description: line.description,
      reference: line.reference,
      occurrence: line.occurrence,
      hash: line.hash,
      status: 'Unreconciled',
    });
    await doc.sync();
    created.push(doc.name!);
  }

  const lineCount = (
    await fyo.db.getAllRaw(ModelNameEnum.BankStatementLine, {
      fields: ['name'],
      filters: { statement: statementName },
    })
  ).length;
  await fyo.db.update(ModelNameEnum.BankStatement, {
    name: statementName,
    lineCount,
  });

  return {
    statement: statementName,
    created,
    duplicates,
    lines: prepared.length,
  };
}

/**
 * Refuses balances that disagree with a stored statement's: different
 * figures, or balances given for a statement stored without any. A
 * re-import that gives no balances states nothing to compare and passes.
 */
async function assertSameBalances(
  fyo: Fyo,
  statementName: string,
  balances: {
    openingBalance: Money;
    closingBalance: Money;
    hasBalances: boolean;
  }
) {
  if (!balances.hasBalances) {
    return;
  }

  const [stored] = (await fyo.db.getAllRaw(ModelNameEnum.BankStatement, {
    fields: ['hasBalances', 'openingBalance', 'closingBalance'],
    filters: { name: statementName },
  })) as Record<string, unknown>[];
  const same =
    !!stored.hasBalances &&
    fyo.pesa(stored.openingBalance as string).eq(balances.openingBalance) &&
    fyo.pesa(stored.closingBalance as string).eq(balances.closingBalance);
  if (!same) {
    throw new BankError(
      'BANK_STATEMENT_CONFLICT',
      `Statement ${statementName} (the same lines) was imported earlier ` +
        `with other balances (opening ` +
        `${amountString(
          fyo,
          fyo.pesa((stored.openingBalance ?? 0) as string)
        )}, ` +
        `closing ` +
        `${amountString(
          fyo,
          fyo.pesa((stored.closingBalance ?? 0) as string)
        )}` +
        `${stored.hasBalances ? '' : ', none recorded'}); nothing was imported.`
    );
  }
}

export function lineHash(
  fyo: Fyo,
  line: {
    account: string;
    date: string;
    amount: Money;
    description: string;
    reference: string;
    occurrence: number;
  }
): string {
  return sha256(
    canonicalJSON({
      account: line.account,
      date: line.date,
      amount: amountString(fyo, line.amount),
      description: line.description,
      reference: line.reference,
      occurrence: line.occurrence,
    })
  );
}

function lineName(hash: string) {
  return `BSL-${hash.slice(0, 20)}`;
}

function sha256(text: string) {
  return createHash('sha256').update(text).digest('hex');
}

function currencyDecimals(fyo: Fyo): number | undefined {
  const currency = fyo.singles.SystemSettings?.currency;
  return getCurrencyMinorUnit(currency)?.decimals;
}

function roundToCurrency(fyo: Fyo, amount: Money): Money {
  const decimals = currencyDecimals(fyo);
  return decimals === undefined
    ? amount
    : roundHalfAwayFromZero(amount, decimals);
}

function amountString(fyo: Fyo, amount: Money): string {
  return amount.round(currencyDecimals(fyo) ?? 2);
}

async function assertBankAccount(fyo: Fyo, account: string) {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountType', 'isGroup'],
    filters: { name: account },
  })) as { accountType?: string; isGroup?: unknown }[];
  if (!row) {
    throw new BankError(
      'BANK_ACCOUNT_NOT_FOUND',
      `Account ${account} does not exist.`
    );
  }

  if (row.isGroup || !['Bank', 'Cash'].includes(row.accountType ?? '')) {
    throw new BankError(
      'BANK_ACCOUNT_INVALID',
      `Account ${account} is not a Bank or Cash ledger account.`
    );
  }
}

/* ------------------------------------------------------------------ */
/* Lines                                                               */
/* ------------------------------------------------------------------ */

const LINE_FIELDS = [
  'name',
  'statement',
  'account',
  'date',
  'amount',
  'description',
  'reference',
  'status',
  'payment',
  'journalEntry',
];

function toLine(fyo: Fyo, raw: Record<string, unknown>): BankLine {
  return {
    name: raw.name as string,
    statement: raw.statement as string,
    account: raw.account as string,
    date: calendarDay(raw.date),
    amount: fyo.pesa((raw.amount ?? 0) as string),
    description: (raw.description as string) ?? '',
    reference: (raw.reference as string) ?? '',
    status: (raw.status as BankLineStatus) ?? 'Unreconciled',
    payment: (raw.payment as string) || null,
    journalEntry: (raw.journalEntry as string) || null,
  };
}

export async function getBankLine(fyo: Fyo, name: string): Promise<BankLine> {
  const [raw] = (await fyo.db.getAllRaw(ModelNameEnum.BankStatementLine, {
    fields: LINE_FIELDS,
    filters: { name },
  })) as Record<string, unknown>[];
  if (!raw) {
    throw new BankError(
      'BANK_LINE_NOT_FOUND',
      `Bank line ${name} does not exist.`
    );
  }

  return toLine(fyo, raw);
}

/** Lines not reconciled yet (Unreconciled and Drafted), oldest first. */
export async function listUnreconciledBankLines(
  fyo: Fyo,
  filters: { account?: string; statement?: string } = {}
): Promise<BankLine[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.BankStatementLine, {
    fields: LINE_FIELDS,
    filters: {
      ...filters,
      status: ['in', ['Unreconciled', 'Drafted']],
    },
    orderBy: ['date', 'name'],
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows.map((r) => toLine(fyo, r));
}

/* ------------------------------------------------------------------ */
/* Matching                                                            */
/* ------------------------------------------------------------------ */

function dayDistance(a: string, b: string) {
  const ms = Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`);
  return Math.abs(Math.round(ms / 86_400_000));
}

function shiftDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Documents already cleared by a reconciled line. */
async function clearedTargets(fyo: Fyo) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.BankStatementLine, {
    fields: ['name', 'payment', 'journalEntry'],
    filters: { status: 'Reconciled' },
  })) as { name: string; payment?: string; journalEntry?: string }[];
  const map = new Map<string, string>();
  for (const r of rows) {
    if (r.payment) {
      map.set(`Payment:${r.payment}`, r.name);
    }
    if (r.journalEntry) {
      map.set(`JournalEntry:${r.journalEntry}`, r.name);
    }
  }
  return map;
}

/** Bank movements of submitted, uncancelled Payments and JournalEntries. */
async function bankDocuments(
  fyo: Fyo,
  account: string,
  fromDate: string,
  toDate: string
): Promise<Omit<MatchCandidate, 'dayDistance' | 'referenceMatches'>[]> {
  const docs: Omit<MatchCandidate, 'dayDistance' | 'referenceMatches'>[] = [];

  // A payment's bank movement is what it posted to the bank account (debit −
  // credit), not what its paymentType says: upstream's paymentType formula
  // can store Receive on a payment that credits the bank (a party with role
  // Both and no reference), and a write-off changes the bank amount.
  const payRows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'debit', 'credit'],
    filters: { account, referenceType: ModelNameEnum.Payment, reverted: false },
  })) as { referenceName: string; debit: string; credit: string }[];
  const byPayment = new Map<string, Money>();
  for (const r of payRows) {
    byPayment.set(
      r.referenceName,
      (byPayment.get(r.referenceName) ?? fyo.pesa(0))
        .add(r.debit ?? 0)
        .sub(r.credit ?? 0)
    );
  }
  for (const [name, amount] of byPayment) {
    const [r] = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
      fields: [
        'name',
        'date',
        'party',
        'referenceId',
        'submitted',
        'cancelled',
      ],
      filters: { name },
    })) as Record<string, unknown>[];
    if (!r?.submitted || r.cancelled || amount.isZero()) {
      continue;
    }

    const date = calendarDay(r.date);
    if (date < fromDate || date > toDate) {
      continue;
    }

    docs.push({
      schemaName: 'Payment',
      name,
      date,
      amount,
      party: (r.party as string) || null,
      reference: (r.referenceId as string) || null,
    });
  }

  const jeRows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'debit', 'credit'],
    filters: { account },
  })) as { parent: string; debit: string; credit: string }[];
  const byJe = new Map<string, Money>();
  for (const r of jeRows) {
    byJe.set(
      r.parent,
      (byJe.get(r.parent) ?? fyo.pesa(0)).add(r.debit ?? 0).sub(r.credit ?? 0)
    );
  }
  for (const [name, amount] of byJe) {
    const [je] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['name', 'date', 'referenceNumber', 'submitted', 'cancelled'],
      filters: { name },
    })) as Record<string, unknown>[];
    if (!je?.submitted || je.cancelled || amount.isZero()) {
      continue;
    }

    const date = calendarDay(je.date);
    if (date < fromDate || date > toDate) {
      continue;
    }

    docs.push({
      schemaName: 'JournalEntry',
      name,
      date,
      amount,
      party: null,
      reference: (je.referenceNumber as string) || null,
    });
  }

  return docs;
}

/**
 * Documents that a line may be reconciled to: same bank account, same signed
 * amount, within MATCH_WINDOW_DAYS, not cleared by another line. Ordered by
 * reference match, then date distance, then name.
 */
export async function suggestMatches(
  fyo: Fyo,
  lineName: string,
  windowDays = MATCH_WINDOW_DAYS
): Promise<MatchCandidate[]> {
  const line = await getBankLine(fyo, lineName);
  const cleared = await clearedTargets(fyo);
  const docs = await bankDocuments(
    fyo,
    line.account,
    shiftDays(line.date, -windowDays),
    shiftDays(line.date, windowDays)
  );

  return docs
    .filter((d) => d.amount.eq(line.amount))
    .filter((d) => {
      const by = cleared.get(`${d.schemaName}:${d.name}`);
      return !by || by === line.name;
    })
    .map((d) => ({
      ...d,
      dayDistance: dayDistance(d.date, line.date),
      referenceMatches:
        !!line.reference && !!d.reference && line.reference === d.reference,
    }))
    .sort(
      (a, b) =>
        Number(b.referenceMatches) - Number(a.referenceMatches) ||
        a.dayDistance - b.dayDistance ||
        a.name.localeCompare(b.name)
    );
}

/* ------------------------------------------------------------------ */
/* Reconcile                                                           */
/* ------------------------------------------------------------------ */

export interface ReconcileInput {
  /** Exactly one of payment / journalEntry. */
  payment?: string;
  journalEntry?: string;
  /** Who reconciles (agent id, user). Required. */
  by: string;
  reason: string;
}

export interface ReconcileResult {
  line: string;
  schemaName: 'Payment' | 'JournalEntry';
  name: string;
  /** The line's date: the day the bank cleared the document. */
  clearedOn: string;
  changed: boolean;
}

/**
 * Reconciles a line to an existing posted Payment or JournalEntry.
 * Idempotent: reconciling a line again to the same document changes nothing.
 */
export async function reconcileBankLine(
  fyo: Fyo,
  lineName: string,
  input: ReconcileInput
): Promise<ReconcileResult> {
  if (!!input.payment === !!input.journalEntry) {
    throw new BankError(
      'BANK_TARGET_REQUIRED',
      'Give exactly one of payment or journalEntry.'
    );
  }

  if (!input.by?.trim() || !input.reason?.trim()) {
    throw new BankError(
      'BANK_CALLER_REQUIRED',
      'Reconciliation needs who reconciles (by) and a reason.'
    );
  }

  const schemaName = input.payment ? 'Payment' : 'JournalEntry';
  const target = (input.payment ?? input.journalEntry)!;
  const line = await getBankLine(fyo, lineName);
  const current = line.payment ?? line.journalEntry;

  if (line.status === 'Reconciled') {
    if (current === target && (schemaName === 'Payment') === !!line.payment) {
      return {
        line: line.name,
        schemaName,
        name: target,
        clearedOn: line.date,
        changed: false,
      };
    }

    throw new BankError(
      'BANK_LINE_ALREADY_RECONCILED',
      `Bank line ${line.name} is already reconciled to ${current ?? '?'}.`
    );
  }

  const clearedBy = (await clearedTargets(fyo)).get(`${schemaName}:${target}`);
  if (clearedBy && clearedBy !== line.name) {
    throw new BankError(
      'BANK_DOCUMENT_ALREADY_RECONCILED',
      `${schemaName} ${target} is already cleared by bank line ${clearedBy}.`
    );
  }

  // Any date up to MATCH_WINDOW_DAYS after the line: a cheque can clear
  // weeks after it was written, also one written before the first imported
  // statement. suggestMatches keeps to ±MATCH_WINDOW_DAYS.
  const cleared = await clearedTargets(fyo);
  const match = (
    await bankDocuments(
      fyo,
      line.account,
      '0000-01-01',
      shiftDays(line.date, MATCH_WINDOW_DAYS)
    )
  ).find(
    (d) =>
      d.schemaName === schemaName &&
      d.name === target &&
      d.amount.eq(line.amount) &&
      (!cleared.get(`${d.schemaName}:${d.name}`) ||
        cleared.get(`${d.schemaName}:${d.name}`) === line.name)
  );
  if (!match) {
    throw new BankError(
      'BANK_NO_MATCH',
      `${schemaName} ${target} does not match bank line ${line.name}: it must ` +
        `be submitted and not cancelled, on account ${line.account}, for ` +
        `${line.amount.round(2)}, dated no later than ${MATCH_WINDOW_DAYS} ` +
        `days after ${line.date}, and not cleared by another line.`
    );
  }

  const doc = await fyo.doc.getDoc(ModelNameEnum.BankStatementLine, line.name, {
    skipDocumentCache: true,
  });
  await doc.setAndSync({
    status: 'Reconciled',
    payment: schemaName === 'Payment' ? target : null,
    journalEntry: schemaName === 'JournalEntry' ? target : null,
    reconciledBy: input.by.trim(),
    reconcileReason: input.reason.trim(),
    reconciledAt: new Date(),
  });

  return {
    line: line.name,
    schemaName,
    name: target,
    clearedOn: line.date,
    changed: true,
  };
}

export interface UnreconcileInput {
  /** Who unreconciles (agent id, user). Required. */
  by: string;
  reason: string;
}

export interface UnreconcileResult {
  line: string;
  /** The document the line was reconciled to; null if it was not. */
  schemaName: 'Payment' | 'JournalEntry' | null;
  name: string | null;
  changed: boolean;
  /** The AuditRecord that keeps the undone reconciliation. */
  auditRecord: string | null;
}

/**
 * Undoes a reconciliation: the line is Unreconciled again with no link (the
 * document is not written to), and an AuditRecord
 * (`BankLineUnreconciled`) keeps what was undone (document, who reconciled
 * it, why, when) and who undid it and why. Needed before the document can be
 * cancelled (BANK_DOCUMENT_RECONCILED). Idempotent: a line that is not
 * reconciled is left as it is.
 */
export async function unreconcileBankLine(
  fyo: Fyo,
  lineName: string,
  input: UnreconcileInput
): Promise<UnreconcileResult> {
  if (!input.by?.trim() || !input.reason?.trim()) {
    throw new BankError(
      'BANK_CALLER_REQUIRED',
      'Unreconciling needs who unreconciles (by) and a reason.'
    );
  }

  const line = await getBankLine(fyo, lineName);
  if (line.status !== 'Reconciled') {
    return {
      line: line.name,
      schemaName: null,
      name: null,
      changed: false,
      auditRecord: null,
    };
  }

  const schemaName = line.payment ? 'Payment' : 'JournalEntry';
  const target = (line.payment ?? line.journalEntry)!;
  const doc = await fyo.doc.getDoc(ModelNameEnum.BankStatementLine, line.name, {
    skipDocumentCache: true,
  });
  const at = new Date();
  const run = `bankUnreconcile@${at.toISOString()}`;
  const record = fyo.doc.getNewDoc(ModelNameEnum.AuditRecord, {
    name: `${run}#${line.name}`,
    run,
    source: 'bank',
    kind: 'BankLineUnreconciled',
    referenceType: schemaName,
    referenceName: target,
    targetType: ModelNameEnum.BankStatementLine,
    targetName: line.name,
    before: JSON.stringify({
      status: 'Reconciled',
      [schemaName === 'Payment' ? 'payment' : 'journalEntry']: target,
      reconciledBy: doc.reconciledBy ?? null,
      reconcileReason: doc.reconcileReason ?? null,
      reconciledAt: doc.reconciledAt
        ? new Date(doc.reconciledAt as Date).toISOString()
        : null,
      clearedOn: line.date,
    }),
    after: JSON.stringify({ status: 'Unreconciled' }),
    note: `Unreconciled by ${input.by.trim()}: ${input.reason.trim()}`,
  });

  await doc.setAndSync({
    status: 'Unreconciled',
    payment: null,
    journalEntry: null,
    reconciledBy: null,
    reconcileReason: null,
    reconciledAt: null,
  });
  await record.sync();

  return {
    line: line.name,
    schemaName,
    name: target,
    changed: true,
    auditRecord: record.name!,
  };
}

/* ------------------------------------------------------------------ */
/* Drafts from unmatched lines                                         */
/* ------------------------------------------------------------------ */

export type DraftInput =
  | {
      type: 'Payment';
      party: string;
      /** Party side (Receivable/Payable); default: the party's default. */
      account?: string;
      paymentMethod?: string;
    }
  | {
      type: 'JournalEntry';
      /** The other side of the bank movement (expense, income, …). */
      account: string;
      entryType?: string;
    };

export interface DraftResult {
  line: string;
  schemaName: 'Payment' | 'JournalEntry';
  name: string;
  created: boolean;
}

/**
 * Turns an unmatched line into a draft Payment or JournalEntry. The draft
 * posts only through submit (the posting gate). Idempotent: a line already
 * drafted returns its draft.
 */
export async function createDraftFromBankLine(
  fyo: Fyo,
  lineName: string,
  input: DraftInput
): Promise<DraftResult> {
  const line = await getBankLine(fyo, lineName);
  if (line.status === 'Reconciled') {
    throw new BankError(
      'BANK_LINE_ALREADY_RECONCILED',
      `Bank line ${line.name} is already reconciled.`
    );
  }

  if (line.status === 'Drafted') {
    const schemaName = line.payment ? 'Payment' : 'JournalEntry';
    const name = (line.payment ?? line.journalEntry)!;
    const [draft] = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'cancelled'],
      filters: { name },
    })) as { cancelled?: unknown }[];
    if (draft && !draft.cancelled) {
      return { line: line.name, schemaName, name, created: false };
    }
  }

  const draft =
    input.type === 'Payment'
      ? await draftPayment(fyo, line, input)
      : await draftJournalEntry(fyo, line, input);

  const doc = await fyo.doc.getDoc(ModelNameEnum.BankStatementLine, line.name, {
    skipDocumentCache: true,
  });
  await doc.setAndSync({
    status: 'Drafted',
    payment: input.type === 'Payment' ? draft.name : null,
    journalEntry: input.type === 'JournalEntry' ? draft.name : null,
  });

  return {
    line: line.name,
    schemaName: input.type,
    name: draft.name!,
    created: true,
  };
}

async function draftPayment(
  fyo: Fyo,
  line: BankLine,
  input: Extract<DraftInput, { type: 'Payment' }>
): Promise<Doc> {
  const receive = line.amount.isPositive();
  const doc = fyo.doc.getNewDoc(ModelNameEnum.Payment);
  await doc.set('paymentType', receive ? 'Receive' : 'Pay');
  await doc.set('party', input.party);
  await doc.set('date', line.date);
  if (input.paymentMethod) {
    await doc.set('paymentMethod', input.paymentMethod);
  }

  if (receive) {
    await doc.set('paymentAccount', line.account);
    if (input.account) {
      await doc.set('account', input.account);
    }
  } else {
    await doc.set('account', line.account);
    if (input.account) {
      await doc.set('paymentAccount', input.account);
    }
  }

  await doc.set('amount', line.amount.abs());
  await doc.set('referenceId', line.reference || line.name);
  await doc.set('referenceDate', line.date);
  await doc.set('clearanceDate', line.date);
  await doc.sync();
  return doc;
}

async function draftJournalEntry(
  fyo: Fyo,
  line: BankLine,
  input: Extract<DraftInput, { type: 'JournalEntry' }>
): Promise<Doc> {
  const amount = line.amount.abs();
  const zero = fyo.pesa(0);
  const moneyIn = line.amount.isPositive();
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: input.entryType ?? 'Bank Entry',
    date: line.date,
    referenceNumber: line.reference || line.name,
    referenceDate: line.date,
    userRemark: line.description || `Bank line ${line.name}`,
    accounts: [
      {
        account: line.account,
        debit: moneyIn ? amount : zero,
        credit: moneyIn ? zero : amount,
      },
      {
        account: input.account,
        debit: moneyIn ? zero : amount,
        credit: moneyIn ? amount : zero,
      },
    ],
  });
  await doc.sync();
  return doc;
}

/* ------------------------------------------------------------------ */
/* Reconciliation summary                                              */
/* ------------------------------------------------------------------ */

export interface BankReconciliation {
  account: string;
  date: string;
  ledgerBalance: Money;
  statementBalance: Money | null;
  /** Bank lines up to `date` not reconciled: on the statement, not yet in the books. */
  unreconciledLines: { name: string; date: string; amount: Money }[];
  /**
   * Posted bank movements from the first imported line up to `date` that no
   * line up to `date` clears.
   */
  unclearedDocuments: BankDocumentAmount[];
  /**
   * Books and bank before the first imported line. The first statement's
   * opening balance is the bank's side; `ledgerBefore` the books' (the
   * live ledger rows of the documents dated before the first line; a
   * cancelled document has none, whenever it was cancelled). Documents
   * dated before the first line that a line has since cleared (a cheque
   * written before the statement, cleared on it) are taken out:
   *
   *   amount = ledgerBefore − statementOpening − clearedSince
   *
   * Non-zero means something before the first line is in the books and not
   * yet in the bank (an outstanding cheque), the other way round, or a books
   * error; `candidates` are the uncleared documents dated in the
   * OPENING_LOOKBACK_DAYS before the first line, the likely items. It is not
   * added into `difference`, which therefore stays non-zero until the item
   * is reconciled or corrected. Null when
   * the first statement has no balances: then the books and the bank are
   * taken to agree before the first line.
   */
  openingDifference: {
    date: string;
    ledgerBefore: Money;
    statementOpening: Money;
    clearedSince: Money;
    amount: Money;
    candidates: BankDocumentAmount[];
  } | null;
  /**
   * ledgerBalance − (statementBalance − Σ unreconciled lines + Σ uncleared
   * documents). 0 means books and bank agree. When the statements add up,
   * it equals `openingDifference.amount`: a disagreement before the first
   * line (an outstanding cheque not yet reconciled, or a books error) is
   * not reconciled away; `openingDifference` explains it (verifier r2 R5).
   */
  difference: Money | null;
}

export interface BankDocumentAmount {
  schemaName: string;
  name: string;
  date: string;
  amount: Money;
}

export const OPENING_LOOKBACK_DAYS = 90;

/**
 * The bank account's ledger balance at the statement's last date, and the
 * reconciling items that explain its difference from the statement's
 * closing balance: unreconciled lines and uncleared documents.
 * `openingDifference` explains a difference that comes from before the first
 * imported line. `difference` is 0 only when books and bank agree.
 */
export async function getBankReconciliation(
  fyo: Fyo,
  statementName: string
): Promise<BankReconciliation> {
  const statement = await fyo.doc.getDoc(
    ModelNameEnum.BankStatement,
    statementName
  );
  const account = statement.account as string;
  const date = calendarDay(statement.toDate);

  // Live rows only, as the trial balance counts them. A cancel marks the
  // document's rows and their reversals reverted, and dates the reversals
  // on the day of the cancel: summing all rows up to `date` would keep a
  // document cancelled after `date` without its reversal.
  const ledgerRows = (await fyo.db.getAllRaw(
    ModelNameEnum.AccountingLedgerEntry,
    {
      fields: ['date', 'debit', 'credit', 'referenceType', 'referenceName'],
      filters: { account, reverted: false },
    }
  )) as Record<string, unknown>[];

  let ledgerBalance = fyo.pesa(0);
  const byDocument = new Map<
    string,
    { schemaName: string; name: string; date: string; amount: Money }
  >();
  for (const r of ledgerRows) {
    const rowDate = calendarDay(r.date);
    if (rowDate > date) {
      continue;
    }

    const net = fyo
      .pesa((r.debit ?? 0) as string)
      .sub((r.credit ?? 0) as string);
    ledgerBalance = ledgerBalance.add(net);
    const key = `${String(r.referenceType)}:${String(r.referenceName)}`;
    const entry = byDocument.get(key) ?? {
      schemaName: r.referenceType as string,
      name: r.referenceName as string,
      date: rowDate,
      amount: fyo.pesa(0),
    };
    entry.amount = entry.amount.add(net);
    entry.date = entry.date < rowDate ? entry.date : rowDate;
    byDocument.set(key, entry);
  }

  const lines = (
    await fyo.db.getAllRaw(ModelNameEnum.BankStatementLine, {
      fields: LINE_FIELDS,
      filters: { account },
    })
  )
    .map((r) => toLine(fyo, r as Record<string, unknown>))
    .filter((l) => l.date <= date);

  const clearedKeys = new Set(
    lines
      .filter((l) => l.status === 'Reconciled')
      .map((l) =>
        l.payment ? `Payment:${l.payment}` : `JournalEntry:${l.journalEntry!}`
      )
  );

  const firstLine = [...lines].sort(
    (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
  )[0];
  const firstDate = firstLine?.date ?? date;
  const byDate = (a: BankDocumentAmount, b: BankDocumentAmount) =>
    a.date.localeCompare(b.date) || a.name.localeCompare(b.name);
  const sum = (items: { amount: Money }[]) =>
    items.reduce((a, i) => a.add(i.amount), fyo.pesa(0));

  const unreconciledLines = lines
    .filter((l) => l.status !== 'Reconciled')
    .map((l) => ({ name: l.name, date: l.date, amount: l.amount }))
    .sort(
      (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
    );
  // A document is before or after the first line by its earliest live row.
  // A cancelled document has no live rows, so it is neither uncleared nor
  // an opening candidate.
  const documents = [...byDocument.entries()];
  const unclearedDocuments = documents
    .filter(
      ([key, d]) =>
        !clearedKeys.has(key) && !d.amount.isZero() && d.date >= firstDate
    )
    .map(([, d]) => d)
    .sort(byDate);

  const openingDifference = await getOpeningDifference(
    fyo,
    firstLine,
    documents,
    clearedKeys,
    sum,
    byDate
  );

  const statementBalance = statement.hasBalances
    ? (statement.closingBalance as Money)
    : null;
  const difference = statementBalance
    ? ledgerBalance.sub(
        statementBalance
          .sub(sum(unreconciledLines))
          .add(sum(unclearedDocuments))
      )
    : null;

  return {
    account,
    date,
    ledgerBalance,
    statementBalance,
    unreconciledLines,
    unclearedDocuments,
    openingDifference,
    difference,
  };
}

async function getOpeningDifference(
  fyo: Fyo,
  firstLine: BankLine | undefined,
  documents: [string, BankDocumentAmount][],
  clearedKeys: Set<string>,
  sum: (items: { amount: Money }[]) => Money,
  byDate: (a: BankDocumentAmount, b: BankDocumentAmount) => number
): Promise<BankReconciliation['openingDifference']> {
  if (!firstLine) {
    return null;
  }

  const first = await fyo.doc.getDoc(
    ModelNameEnum.BankStatement,
    firstLine.statement
  );
  if (!first.hasBalances) {
    return null;
  }

  const boundary = firstLine.date;
  const before = documents.filter(([, d]) => d.date < boundary);
  const ledgerBefore = sum(before.map(([, d]) => d));
  const clearedSince = sum(
    before.filter(([key]) => clearedKeys.has(key)).map(([, d]) => d)
  );
  const statementOpening = first.openingBalance as Money;
  const lookback = shiftDays(boundary, -OPENING_LOOKBACK_DAYS);
  const candidates = before
    .filter(
      ([key, d]) =>
        !clearedKeys.has(key) && !d.amount.isZero() && d.date >= lookback
    )
    .map(([, d]) => d)
    .sort(byDate);

  return {
    date: boundary,
    ledgerBefore,
    statementOpening,
    clearedSince,
    amount: ledgerBefore.sub(statementOpening).sub(clearedSince),
    candidates,
  };
}
